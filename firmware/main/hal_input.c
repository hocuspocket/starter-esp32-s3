#include <string.h>
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "console.h"
#include "pins.h"
#include "hal_input.h"
#include "hal_kbd.h"
#include "hal_sd.h"
#include "hal_audio.h"
#include "hal_mcp.h"
#if CONFIG_HOCUS_TAPE
#include "freertos/queue.h"
static QueueHandle_t tape_queue;
int hal_input_tape_byte(char *ch) { return xQueueReceive(tape_queue, ch, 0) == pdTRUE; }
#endif

#if HOCUS_GPIO_BUTTONS
/* A pin of -1 is a button the board has not wired (D on the DevKitC). */
static const int BTN_PINS[BTN_COUNT] = {
    PIN_BTN_UP, PIN_BTN_DOWN, PIN_BTN_LEFT, PIN_BTN_RIGHT,
    PIN_BTN_A, PIN_BTN_B, PIN_BTN_C, PIN_BTN_START, PIN_BTN_SELECT, PIN_BTN_D,
};
#endif
#define FORGET_US (4 * 1000 * 1000)   /* BOOT held this long forgets the bonded keyboards */
static uint16_t raw_prev, stable;
static int64_t boot_since;
static int boot_fired;

/* ===== THE PAD OVER THE SERIAL PORT =====
   For a console on a USB cable: tools/serial-pad.py on the computer turns
   its keyboard into the pad and sends the held buttons as a line, a tilde
   and four hex digits ("~0010" is A, bits 0 to 9 the ten buttons as in
   con.held, bit 12 home, bit 13 mute, bit 14 the frame over serial). A line
   of three digits, from a serial pad older than the D button, is ignored, so
   it presses nothing rather than the wrong button. It repeats the line while anything is held, and a
   mask not refreshed for 400 ms is dropped, so a bridge that dies cannot
   leave a button down. A line starting with '!' is a file command for the
   SD card (hal_sd.c, tools/sd-sync.py). */
#define SERIAL_HOLD_US 400000
static volatile uint16_t serial_mask, serial_latch;
static volatile int64_t serial_at;
static volatile uint8_t serial_home, serial_mute, serial_shot;

static void serial_pad_task(void *arg)
{
#if CONFIG_HOCUS_TAPE
    int tape_line = 0;
#endif
    char line[8];
    static char cmd[160];
    int n = -1, c = -1;                          /* -1: waiting for a tilde, or for a '!' */
    for (;;) {
        char ch;
        if (usb_serial_jtag_read_bytes(&ch, 1, pdMS_TO_TICKS(100)) != 1) continue;
#if CONFIG_HOCUS_TAPE
        if (tape_line || (ch == '@' && c < 0 && n < 0)) {
            tape_line = ch != '\n' && ch != '\r';
            xQueueSend(tape_queue, &ch, portMAX_DELAY);
            continue;
        }
#endif
        if (c >= 0) {
            if (ch == '\n' || ch == '\r') {
                cmd[c] = 0; c = -1;
                /* "!mic" asks what the microphone hears: is the speaker sounding? */
                if (strncmp(cmd, "mic", 3) == 0) { printf("SD: mic %d\n", hal_audio_listen(500)); fflush(stdout); }
                else hal_sd_command(cmd);
            }
            else if (c < (int)sizeof cmd - 1) cmd[c++] = ch;
            continue;
        }
        if (ch == '!') { c = 0; n = -1; continue; }
        if (ch == '~') { n = 0; continue; }
        if (n < 0) continue;
        if (ch == '\n' || ch == '\r') {
            if (n == 4) {
                unsigned v = 0;
                for (int i = 0; i < 4; i++) {
                    char c = line[i];
                    v = v * 16 + (unsigned)(c >= '0' && c <= '9' ? c - '0' : (c >= 'a' && c <= 'f' ? c - 'a' + 10 : (c >= 'A' && c <= 'F' ? c - 'A' + 10 : 0)));
                }
                uint16_t down = (uint16_t)(v & ~serial_mask);
                serial_mask = (uint16_t)v;
                serial_latch |= down;
                serial_at = esp_timer_get_time();
                if (down & (1u << 12)) serial_home = 1;
                if (down & (1u << 13)) serial_mute = 1;
                if (down & (1u << 14)) serial_shot = 1;
            }
            n = -1;
        } else if (n < 4) line[n++] = ch;
        else n = -1;
    }
}

static uint16_t serial_pad_buttons(void)
{
    if (serial_mask && esp_timer_get_time() - serial_at > SERIAL_HOLD_US) serial_mask = 0;
    uint16_t m = serial_mask | serial_latch;
    serial_latch = 0;
    return m & ((1u << BTN_COUNT) - 1);
}

int hal_input_take_home(void) { int e = serial_home | hal_kbd_take_home(); serial_home = 0; return e; }
int hal_input_take_mute(void) { int e = serial_mute | hal_kbd_take_mute(); serial_mute = 0; return e; }
int hal_input_take_shot(void) { int e = serial_shot | hal_kbd_take_shot(); serial_shot = 0; return e; }

/* The USB serial port through its driver: input can be read, and output
   goes through a buffer the port empties by interrupt, so a long print (the
   frame over serial) is not dropped by a computer that reads in bursts.
   With nothing listening a full buffer costs one 50 ms wait and then the
   prints are dropped as before. Called first thing, before anything is
   printed. */
void hal_input_serial_init(void)
{
    usb_serial_jtag_driver_config_t cfg = USB_SERIAL_JTAG_DRIVER_CONFIG_DEFAULT();
    cfg.rx_buffer_size = 8192;                   /* a whole piece of a file from tools/sd-sync.py */
    cfg.tx_buffer_size = 8192;
    if (usb_serial_jtag_driver_install(&cfg) == ESP_OK) usb_serial_jtag_vfs_use_driver();
}

void hal_input_init(void)
{
#if CONFIG_HOCUS_TAPE
    tape_queue = xQueueCreate(256, sizeof(char));
    configASSERT(tape_queue);
#endif
    xTaskCreatePinnedToCore(serial_pad_task, "serialpad", 6144, NULL, 2, NULL, 0);
    uint64_t mask = 0;
#if HOCUS_GPIO_BUTTONS
    for (int b = 0; b < BTN_COUNT; b++) if (BTN_PINS[b] >= 0) mask |= 1ULL << BTN_PINS[b];
#endif
#if PIN_BTN_BOOT >= 0
    mask |= 1ULL << PIN_BTN_BOOT;
#endif
    if (mask) {
        gpio_config_t cfg = {
            .pin_bit_mask = mask,
            .mode = GPIO_MODE_INPUT,
            .pull_up_en = GPIO_PULLUP_ENABLE,
            .pull_down_en = GPIO_PULLDOWN_DISABLE,
            .intr_type = GPIO_INTR_DISABLE,
        };
        ESP_ERROR_CHECK(gpio_config(&cfg));
    }
#if HOCUS_GPIO_BUTTONS
    ESP_LOGI("input", "buttons up %d down %d left %d right %d a %d b %d c %d d %d start %d select %d, to ground (-1 not wired)",
             PIN_BTN_UP, PIN_BTN_DOWN, PIN_BTN_LEFT, PIN_BTN_RIGHT, PIN_BTN_A, PIN_BTN_B, PIN_BTN_C, PIN_BTN_D,
             PIN_BTN_START, PIN_BTN_SELECT);
#else
#if CONFIG_HOCUS_MCP23017_PAD
#define MCP_NOTE " or the MCP23017 button pad on I2C"
#else
#define MCP_NOTE ""
#endif
    ESP_LOGI("input", "no button pins on this board: the pad is the Bluetooth keyboard%s%s", MCP_NOTE,
             PIN_BTN_BOOT >= 0 ? ", and BOOT is Start (held four seconds: forget the keyboards)" : "");
#endif
    hal_mcp_init();
}

uint16_t hal_input_read(void)
{
    uint16_t raw = 0;
#if HOCUS_GPIO_BUTTONS
    for (int b = 0; b < BTN_COUNT; b++)
        if (BTN_PINS[b] >= 0 && gpio_get_level(BTN_PINS[b]) == 0) raw |= BTN_BIT(b);
#endif
#if PIN_BTN_BOOT >= 0
    {
        if (gpio_get_level(PIN_BTN_BOOT) == 0) {
            int64_t now = esp_timer_get_time();
            raw |= BTN_BIT(BTN_START);
            if (!boot_since) boot_since = now;
            else if (!boot_fired && now - boot_since >= FORGET_US) { boot_fired = 1; hal_kbd_forget(); }
        } else {
            boot_since = 0;
            boot_fired = 0;
        }
    }
#endif
    /* The expander's buttons are raw contacts too, so they share the debounce. */
    raw |= hal_mcp_buttons();
    /* Two ticks of agreement, 33 ms, rides out contact bounce. */
    uint16_t agreed = raw & raw_prev, released = ~raw & ~raw_prev;
    stable = (uint16_t)((stable | agreed) & ~released);
    raw_prev = raw;
    /* The keyboard's keys and the serial pad's arrive debounced. */
    return stable | hal_kbd_buttons() | serial_pad_buttons();
}
