#include <stdio.h>
#include "sdkconfig.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "driver/rtc_io.h"
#include "driver/usb_serial_jtag.h"
#include "esp_sleep.h"
#include "esp_timer.h"
#include "esp_log.h"
#include "esp_attr.h"
#include "pins.h"
#include "hal_power.h"
#include "hal_video.h"
#include "hal_audio.h"
#include "hal_input.h"
#include "hal_mcp.h"
#include "hal_batt.h"

static const char *TAG = "power";

#define RELEASE_MS   200          /* every button up this long before the chip sleeps */
#define RELEASE_MAX  10000        /* a button stuck down: sleep anyway after this */

#if CONFIG_HOCUS_BATTERY && CONFIG_HOCUS_SLEEP_CHARGE_POLL_S > 0
#define POLL_US ((uint64_t)CONFIG_HOCUS_SLEEP_CHARGE_POLL_S * 1000000)
#else
#define POLL_US 0
#endif
#if CONFIG_HOCUS_BATTERY
#define CUTOFF_MV CONFIG_HOCUS_BATT_CUTOFF_MV
#else
#define CUTOFF_MV 0
#endif
#define LOW_MV       (CUTOFF_MV + 100)
/* A charger's step at a look. Measured on an ES3C28P at 71%: looks 15 s
   apart drifting down 4 to 8 mV, then +54 mV with a charger. The step
   shrinks as the cell fills and the charge current falls, so this is lower
   than the awake test's HAL_BATT_STEP_MV, where the load moves about. */
#define LOOK_STEP_MV 25
#define SLOW_POLL_US (60ULL * 1000000)

/* Kept through deep sleep. Asleep on the battery, the chip wakes every
   POLL_US to look for a charger: the board has no pin that says one is
   there, so it reads the cell and compares with the last look, and a jump
   of LOOK_STEP_MV or more is a charger. rtc_mv is the last look, taken
   each time under the same light load (screen dark, nothing running). */
static RTC_DATA_ATTR int rtc_poll, rtc_pad, rtc_mv;
static int charge_wake;
static void arm_and_sleep(void)
{
#if PIN_MCP_INT >= 0
    if (rtc_pad) {
        /* The INT line is push-pull; the pull-up only keeps an unwired pin
           from floating into a wake. */
        rtc_gpio_init(PIN_MCP_INT);
        rtc_gpio_set_direction(PIN_MCP_INT, RTC_GPIO_MODE_INPUT_ONLY);
        rtc_gpio_pulldown_dis(PIN_MCP_INT);
        rtc_gpio_pullup_en(PIN_MCP_INT);
        esp_sleep_pd_config(ESP_PD_DOMAIN_RTC_PERIPH, ESP_PD_OPTION_ON);
        esp_sleep_enable_ext1_wakeup_io(1ULL << PIN_MCP_INT, ESP_EXT1_WAKEUP_ANY_LOW);
    }
#endif
    /* Nearly empty, every look is a boot the cell can barely afford: one a
       minute then. */
    if (rtc_poll) esp_sleep_enable_timer_wakeup(rtc_mv > 0 && rtc_mv < LOW_MV && POLL_US < SLOW_POLL_US ? SLOW_POLL_US : POLL_US);
    /* Keep the backlight dark and the amplifier off while asleep. */
    if (PIN_LCD_BL >= 0) gpio_hold_en(PIN_LCD_BL);
    if (PIN_AMP_EN >= 0) gpio_hold_en(PIN_AMP_EN);
    gpio_deep_sleep_hold_en();
    fflush(stdout);
    vTaskDelay(pdMS_TO_TICKS(50));       /* let the USB port take the last lines */
    esp_deep_sleep_start();
}

void hal_power_boot(void)
{
    esp_sleep_wakeup_cause_t cause = esp_sleep_get_wakeup_cause();
    if (cause == ESP_SLEEP_WAKEUP_TIMER && rtc_poll) {
        /* A look for a charger. The pins are still held, so the screen stays
           dark; if there is none, straight back to sleep. */
        int mv = hal_batt_read_now();
        int plugged = usb_serial_jtag_is_connected() ||
                      (mv > 0 && rtc_mv > 0 && mv - rtc_mv >= LOOK_STEP_MV);
        if (!plugged) {
            if (mv > 0) rtc_mv = mv;
            arm_and_sleep();
        }
        printf("power: a charger while asleep (%d mV, was %d): standby\n", mv, rtc_mv);
        charge_wake = 1;
        hal_batt_assume_plugged();
    } else if (CUTOFF_MV && !usb_serial_jtag_is_connected()) {
        /* Too flat to start: the screen, the PSRAM or the SD card could hang
           part way. Back to sleep with the screen dark, looking for a
           charger as usual. Read before the screen and the radio load it,
           so a cell that passes here can still be cut off once running,
           which is when the red battery says why. */
        int mv = hal_batt_read_now();
        if (mv > 0 && mv < CUTOFF_MV) {
            if (PIN_LCD_BL >= 0) { gpio_hold_dis(PIN_LCD_BL); gpio_reset_pin(PIN_LCD_BL); gpio_set_direction(PIN_LCD_BL, GPIO_MODE_OUTPUT); gpio_set_level(PIN_LCD_BL, 0); }
            if (PIN_AMP_EN >= 0) { gpio_hold_dis(PIN_AMP_EN); gpio_reset_pin(PIN_AMP_EN); gpio_set_direction(PIN_AMP_EN, GPIO_MODE_OUTPUT); gpio_set_level(PIN_AMP_EN, 1); }
            printf("power: battery too low to start (%d mV, cut-off %d): back to sleep\n", mv, CUTOFF_MV);
            rtc_poll = POLL_US > 0;
            rtc_mv = mv;
            arm_and_sleep();
        }
    }
    rtc_poll = 0;
    /* The backlight and the amplifier's enable were held off through sleep;
       a held pin ignores gpio_set_level until it is let go. */
    gpio_deep_sleep_hold_dis();
    if (PIN_LCD_BL >= 0) gpio_hold_dis(PIN_LCD_BL);
    if (PIN_AMP_EN >= 0) gpio_hold_dis(PIN_AMP_EN);
    if (cause == ESP_SLEEP_WAKEUP_EXT1 || cause == ESP_SLEEP_WAKEUP_TIMER) {
#if PIN_MCP_INT >= 0
        rtc_gpio_deinit(PIN_MCP_INT);
#endif
        if (cause == ESP_SLEEP_WAKEUP_EXT1) printf("power: woke from deep sleep by a button\n");
    }
}

int hal_power_charge_wake(void) { return charge_wake; }
void hal_power_sleep(const char *why)
{
    printf("power: going to sleep (%s)\n", why);
    fflush(stdout);
    hal_video_sleep();
    hal_audio_off();

    /* Sleep only once every button is up: the expander's INT is low while
       one is down, which would wake the chip at once, and the press that
       asked for sleep should not be the one that ends it. The MCP23017's
       task keeps reading meanwhile, which also clears its interrupt. */
    int64_t start = esp_timer_get_time(), up_since = 0;
    for (;;) {
        int64_t now = esp_timer_get_time();
        if (hal_input_read()) up_since = 0;
        else if (!up_since) up_since = now;
        if (up_since && now - up_since >= RELEASE_MS * 1000) break;
        if (now - start >= RELEASE_MAX * 1000) { ESP_LOGW(TAG, "a button is still down; sleeping anyway"); break; }
        vTaskDelay(pdMS_TO_TICKS(20));
    }

    rtc_pad = PIN_MCP_INT >= 0 && hal_mcp_present();
    if (rtc_pad) printf("power: any pad button wakes it (MCP23017 INT on GPIO %d), or RST\n", PIN_MCP_INT);
    else printf("power: no MCP23017 to wake it: press RST\n");
    /* On the battery, look for a charger every POLL_US. The first look is
       now, with the screen dark, so a charger put in before the first wake
       is seen too. */
    rtc_poll = POLL_US && hal_batt_present() && !hal_batt_plugged();
    rtc_mv = rtc_poll ? hal_batt_read_now() : 0;
    if (rtc_poll) printf("power: looking for a charger every %d s (%d mV now)\n", (int)(POLL_US / 1000000), rtc_mv);
    arm_and_sleep();
}
