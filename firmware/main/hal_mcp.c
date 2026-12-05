/* The MCP23017 button pad. The expander sits on the board's I2C bus with the
   codec; every pin is an input with its pull-up on, and a button pulls its
   pin to ground. A task on core 0 reads both ports every few milliseconds,
   so the console loop on core 1 never waits on I2C; it only reads the last
   mask. A failed read drops the mask at once, so a pad pulled out cannot
   leave a button down, and the task looks for the expander again once a
   second, so it can be plugged in after boot. */
#include "sdkconfig.h"
#include "hal_mcp.h"

#if CONFIG_HOCUS_MCP23017_PAD
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "console.h"
#include "pins.h"
#include "hal_i2c.h"

static const char *TAG = "input";

/* 100 kHz is plenty for ten buttons a hundred times a second (a read is
   about 0.4 ms, on core 0). With 5 ms the IDF driver times out transactions
   the expander answers, so every one gets 20. */
#define MCP_HZ        100000
#define MCP_TIMEOUT   20         /* ms a transaction may take */
#define PROBE_TIMEOUT 20
#define REG_IODIRA    0x00       /* IODIRA, IODIRB, IPOLA, IPOLB follow in sequential mode */
#define REG_GPINTENA  0x04       /* GPINTENA/B, DEFVALA/B, INTCONA/B, IOCON follow */
#define REG_DEFVALA   0x06       /* DEFVALA, DEFVALB: read only by the interrupt logic */
#define REG_GPPUA     0x0C       /* GPPUA, GPPUB */
#define REG_GPIOA     0x12       /* GPIOA, GPIOB */

/* The expander bit of each console button, in BTN_ order. */
static const int8_t MCP_PINS[BTN_COUNT] = {
    MCP_PIN_UP, MCP_PIN_DOWN, MCP_PIN_LEFT, MCP_PIN_RIGHT,
    MCP_PIN_A, MCP_PIN_B, MCP_PIN_C, MCP_PIN_START, MCP_PIN_SELECT, MCP_PIN_D,
};

static i2c_master_bus_handle_t bus;
static i2c_master_dev_handle_t dev;
static volatile uint16_t mcp_mask;
static volatile int mcp_present;

/* Every pin an input, no inversion, every pull-up on. Then the interrupt,
   for waking from deep sleep (hal_power.c): every wired button compared
   against high (INTCON set, DEFVAL 0xFF), so INT is low while any of them
   is down, and MIRROR set in IOCON so ITA and ITB both carry all sixteen
   pins and either can be the wire. INT is push-pull and active low, the
   defaults. IOCON keeps BANK and SEQOP clear: the registers stay paired
   and the reads stay sequential. */
static int mcp_setup(void)
{
    const uint8_t dir[] = { REG_IODIRA, 0xFF, 0xFF, 0x00, 0x00 };
    const uint8_t pu[] = { REG_GPPUA, 0xFF, 0xFF };
    uint16_t wired = 0;
    for (int b = 0; b < BTN_COUNT; b++) if (MCP_PINS[b] >= 0) wired |= (uint16_t)(1u << MCP_PINS[b]);
    const uint8_t irq[] = {
        REG_GPINTENA,
        (uint8_t)wired, (uint8_t)(wired >> 8),    /* GPINTENA, GPINTENB */
        0xFF, 0xFF,                               /* DEFVALA, DEFVALB */
        (uint8_t)wired, (uint8_t)(wired >> 8),    /* INTCONA, INTCONB */
        0x40,                                     /* IOCON: MIRROR */
    };
    return i2c_master_transmit(dev, dir, sizeof dir, MCP_TIMEOUT) == ESP_OK
        && i2c_master_transmit(dev, pu, sizeof pu, MCP_TIMEOUT) == ESP_OK
        && i2c_master_transmit(dev, irq, sizeof irq, MCP_TIMEOUT) == ESP_OK;
}

/* Whether what answers at the address is an MCP23017: a pattern written to
   DEFVALA and DEFVALB reads back. Those two only matter once interrupts are
   set up, which mcp_setup does next, so a real MCP23017 is left as it was.
   A chip with no registers, such as a PCF8575 (often at 0x20 too), takes
   the bytes as pin levels instead, and its pins read back as something else.
   Treating that as a pad turned its low pins into buttons held down.
   1: an MCP23017. 0: something else. -1: the bus failed, so ask again later. */
static int mcp_identified(void)
{
    const uint8_t pattern[] = { REG_DEFVALA, 0xA5, 0x5A };
    const uint8_t reg = REG_DEFVALA;
    uint8_t back[2] = { 0, 0 };
    if (i2c_master_transmit(dev, pattern, sizeof pattern, MCP_TIMEOUT) != ESP_OK) return -1;
    if (i2c_master_transmit_receive(dev, &reg, 1, back, 2, MCP_TIMEOUT) != ESP_OK) return -1;
    return back[0] == 0xA5 && back[1] == 0x5A;
}

/* The driver logs an error for every probe nobody answers; looking for the
   expander once a second would fill the log with them. */
static esp_err_t quiet_probe(uint16_t addr)
{
    esp_log_level_set("i2c.master", ESP_LOG_NONE);
    esp_err_t e = i2c_master_probe(bus, addr, PROBE_TIMEOUT);
    esp_log_level_set("i2c.master", ESP_LOG_INFO);
    return e;
}

/* Once, when the expander is not where it is expected: every address that
   answers, so a board with its address pads set otherwise says where it is. */
static void scan(void)
{
    char list[128];
    int n = 0;
    list[0] = 0;
    for (uint16_t a = 0x08; a < 0x78; a++)
        if (quiet_probe(a) == ESP_OK && n < (int)sizeof list - 6) n += snprintf(list + n, sizeof list - n, " 0x%02x", a);
    ESP_LOGW(TAG, "I2C bus scan, these answer:%s", n ? list : " none");
}

static void mcp_task(void *arg)
{
    TickType_t poll = pdMS_TO_TICKS(4);
    if (poll == 0) poll = 1;                     /* at the default 100 Hz FreeRTOS tick: every 10 ms */
    int present = 0, warned = 0, scanned = 0;
    for (;;) {
        if (!present) {
            const int answers = quiet_probe(CONFIG_HOCUS_MCP23017_ADDR) == ESP_OK;
            const int which = answers ? mcp_identified() : -1;
            if (which == 0) {
                /* Something else lives there. Put its pins back high, as a PCF8575
                   starts, and leave it alone: no button pad until the next boot. */
                const uint8_t high[] = { 0xFF, 0xFF };
                i2c_master_transmit(dev, high, sizeof high, MCP_TIMEOUT);
                mcp_mask = 0;
                ESP_LOGW(TAG, "a device at 0x%02x answers but is not an MCP23017 (a PCF8575 looks like this): "
                         "no button pad. Play with a Bluetooth keyboard or tools/serial-pad.py", CONFIG_HOCUS_MCP23017_ADDR);
                vTaskDelete(NULL);
            }
            if (which == 1 && mcp_setup()) {
                present = 1;
                mcp_present = 1;
                warned = 0;
                ESP_LOGI(TAG, "MCP23017 at 0x%02x found: the button pad is on", CONFIG_HOCUS_MCP23017_ADDR);
            } else {
                if (!warned) {
                    ESP_LOGW(TAG, "MCP23017 at 0x%02x not answering, looking again once a second", CONFIG_HOCUS_MCP23017_ADDR);
                    if (!scanned) { scanned = 1; scan(); }
                }
                warned = 1;
                vTaskDelay(pdMS_TO_TICKS(1000));
                continue;
            }
        }
        const uint8_t reg = REG_GPIOA;
        uint8_t port[2];
        if (i2c_master_transmit_receive(dev, &reg, 1, port, 2, MCP_TIMEOUT) != ESP_OK) {
            mcp_mask = 0;
            present = 0;
            mcp_present = 0;
            ESP_LOGW(TAG, "MCP23017 stopped answering: the button pad is off");
            continue;
        }
        uint16_t low = (uint16_t)~(port[0] | (port[1] << 8));   /* a press reads low */
        uint16_t m = 0;
        for (int b = 0; b < BTN_COUNT; b++)
            if (MCP_PINS[b] >= 0 && (low & (1u << MCP_PINS[b]))) m |= BTN_BIT(b);
        mcp_mask = m;
        vTaskDelay(poll);
    }
}

void hal_mcp_init(void)
{
    bus = hal_i2c_bus();
    if (!bus) { ESP_LOGW(TAG, "no I2C bus: no MCP23017 button pad"); return; }
    i2c_device_config_t cfg = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = CONFIG_HOCUS_MCP23017_ADDR,
        .scl_speed_hz = MCP_HZ,
    };
    if (i2c_master_bus_add_device(bus, &cfg, &dev) != ESP_OK) {
        ESP_LOGW(TAG, "MCP23017: could not add the device to the I2C bus");
        return;
    }
    xTaskCreatePinnedToCore(mcp_task, "mcppad", 3072, NULL, 2, NULL, 0);
}

uint16_t hal_mcp_buttons(void) { return mcp_mask; }
int hal_mcp_present(void) { return mcp_present; }

#else
void hal_mcp_init(void) {}
uint16_t hal_mcp_buttons(void) { return 0; }
int hal_mcp_present(void) { return 0; }
#endif
