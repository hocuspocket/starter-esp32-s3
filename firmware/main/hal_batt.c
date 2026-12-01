/* The battery. See hal_batt.h.

   The board has a voltage and nothing else: the TP4054's charge pin and the
   USB supply are not on a GPIO. So "plugged in" is worked out. A computer on
   the USB port is seen directly (the USB serial unit is connected); a
   charger that is only power is seen as the step it puts on the cell, up by
   tens of millivolts the moment charging starts and down again when it
   stops. "Full" is the charger holding the cell at its 4.2 V end point. */
#include "hal_batt.h"
#include "pins.h"
#include "sdkconfig.h"

#if CONFIG_HOCUS_BATTERY && PIN_BATT_ADC >= 0
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_timer.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_adc/adc_cali.h"
#include "esp_adc/adc_cali_scheme.h"
#include "driver/usb_serial_jtag.h"

#define SAMPLE_MS    500
#define RING         20          /* ten seconds of samples */
#define STEP_MV      HAL_BATT_STEP_MV         /* a charger arriving or leaving moves the cell this much at once */
#define CHARGE_LIFT  100         /* what charging adds to the cell's voltage, taken off for the percentage */
#define LIFT_FROM_MV 3900        /* the lift is all there under this and fades out by FULL_MV */
/* The charger's end point, less the ADC's error: measured on an ES3C28P,
   a cell charged all day reads 4167 to 4170 mV against the TP4054's 4.2 V. */
#define FULL_MV      4120
#define FULL_US      (60LL * 1000000)
#define NO_CELL_MV   4300        /* above any cell: the supply with no battery, or a misread */

static adc_oneshot_unit_handle_t unit;
static adc_cali_handle_t cali;
static adc_channel_t chan;
static int ring[RING], ring_n, ring_i;
static volatile int mv_now, pct_now, plugged_now, full_now, ok;
static int by_step;
static int64_t quiet_until, full_since, empty_since;
static volatile int empty_now;
#define EMPTY_US     (5LL * 1000000)   /* under the cut-off this long: not one bad reading */

/* A cell's resting voltage to its charge, a typical LiPo curve. */
static const short CURVE[][2] = {
    {3300, 0}, {3500, 5}, {3600, 10}, {3680, 20}, {3740, 30}, {3780, 40},
    {3820, 50}, {3870, 60}, {3930, 70}, {4000, 80}, {4080, 90}, {4150, 100},
};

static int to_pct(int mv)
{
    int n = (int)(sizeof CURVE / sizeof CURVE[0]);
    if (mv <= CURVE[0][0]) return 0;
    for (int i = 1; i < n; i++)
        if (mv < CURVE[i][0])
            return CURVE[i - 1][1] + (mv - CURVE[i - 1][0]) * (CURVE[i][1] - CURVE[i - 1][1]) / (CURVE[i][0] - CURVE[i - 1][0]);
    return 100;
}

static int read_mv(void)
{
    int sum = 0, n = 0;
    for (int i = 0; i < 16; i++) {
        int raw, mv;
        if (adc_oneshot_read(unit, chan, &raw) != ESP_OK) continue;
        if (adc_cali_raw_to_voltage(cali, raw, &mv) != ESP_OK) continue;
        sum += mv; n++;
    }
    return n ? sum / n * BATT_DIVIDER : -1;
}

/* The mean of k samples, ending back samples ago. */
static int mean(int back, int k)
{
    int s = 0;
    for (int j = 0; j < k; j++) s += ring[(ring_i - 1 - back - j + 2 * RING) % RING];
    return s / k;
}

static void update(int mv)
{
    int64_t now = esp_timer_get_time();
    ring[ring_i] = mv;
    ring_i = (ring_i + 1) % RING;
    if (ring_n < RING) ring_n++;
    int avg = mean(0, ring_n < 8 ? ring_n : 8);
    if (ring_n >= 16 && now >= quiet_until) {
        int d = mean(0, 4) - mean(12, 4);
        if (d >= STEP_MV) by_step = 1;
        else if (d <= -STEP_MV) by_step = 0;
    }
    if (avg >= NO_CELL_MV) by_step = 1;
    int plugged = by_step || usb_serial_jtag_is_connected();
    if (plugged && avg >= FULL_MV) { if (!full_since) full_since = now; }
    else full_since = 0;
    int full = full_since && now - full_since >= FULL_US;
    /* Charging lifts the cell by about CHARGE_LIFT while the current is
       high; near the end the current tails off and so does the lift, and
       a charger that has finished adds nothing at all. */
    int lift = 0;
    if (plugged) {
        lift = avg <= LIFT_FROM_MV ? CHARGE_LIFT
             : avg >= FULL_MV ? 0
             : CHARGE_LIFT * (FULL_MV - avg) / (FULL_MV - LIFT_FROM_MV);
    }
    int pct = to_pct(avg - lift);
    if (plugged && !full && pct > 99) pct = 99;
    if (full) pct = 100;
    if (!plugged && avg < CONFIG_HOCUS_BATT_CUTOFF_MV) { if (!empty_since) empty_since = now; }
    else empty_since = 0;
    empty_now = empty_since && now - empty_since >= EMPTY_US;
    mv_now = avg; pct_now = pct; plugged_now = plugged; full_now = full;
}

static void batt_task(void *arg)
{
    (void)arg;
    for (;;) {
        int mv = read_mv();
        if (mv >= 0) update(mv);
        vTaskDelay(pdMS_TO_TICKS(SAMPLE_MS));
    }
}

/* The ADC, once: hal_power_boot reads the cell before hal_batt_init. */
static int adc_setup(void)
{
    static int done, good;
    if (done) return good;
    done = 1;
    adc_unit_t u;
    if (adc_oneshot_io_to_channel(PIN_BATT_ADC, &u, &chan) != ESP_OK) { printf("battery: GPIO %d is no ADC pin\n", PIN_BATT_ADC); return 0; }
    adc_oneshot_unit_init_cfg_t ucfg = { .unit_id = u };
    if (adc_oneshot_new_unit(&ucfg, &unit) != ESP_OK) { printf("battery: no ADC unit\n"); return 0; }
    adc_oneshot_chan_cfg_t ccfg = { .atten = ADC_ATTEN_DB_12, .bitwidth = ADC_BITWIDTH_DEFAULT };
    if (adc_oneshot_config_channel(unit, chan, &ccfg) != ESP_OK) { printf("battery: ADC channel refused\n"); return 0; }
    adc_cali_curve_fitting_config_t cc = { .unit_id = u, .chan = chan, .atten = ADC_ATTEN_DB_12, .bitwidth = ADC_BITWIDTH_DEFAULT };
    if (adc_cali_create_scheme_curve_fitting(&cc, &cali) != ESP_OK) { printf("battery: no ADC calibration\n"); return 0; }
    good = 1;
    return 1;
}

int hal_batt_read_now(void) { return adc_setup() ? read_mv() : -1; }

void hal_batt_init(void)
{
    if (!adc_setup()) return;
    int mv = read_mv();
    if (mv < 0) { printf("battery: GPIO %d does not read\n", PIN_BATT_ADC); return; }
    update(mv);
    ok = 1;
    printf("battery: GPIO %d, %d mV, %d%%, %s\n", PIN_BATT_ADC, mv_now, pct_now,
           plugged_now ? "on USB power" : "on the battery");
    xTaskCreatePinnedToCore(batt_task, "batt", 3072, NULL, 1, NULL, 0);
}

void hal_batt_assume_plugged(void) { by_step = 1; }
/* Plus the step test's window, so its older half is after the change too. */
void hal_batt_quiet(int ms) { quiet_until = esp_timer_get_time() + ((int64_t)ms + RING * SAMPLE_MS) * 1000; }
int hal_batt_present(void) { return ok; }
int hal_batt_mv(void) { return mv_now; }
int hal_batt_pct(void) { return pct_now; }
int hal_batt_plugged(void) { return plugged_now; }
int hal_batt_full(void) { return full_now; }
int hal_batt_empty(void) { return empty_now; }

#else
int hal_batt_empty(void) { return 0; }
void hal_batt_init(void) {}
int hal_batt_read_now(void) { return -1; }
void hal_batt_assume_plugged(void) {}
void hal_batt_quiet(int ms) { (void)ms; }
int hal_batt_present(void) { return 0; }
int hal_batt_mv(void) { return 0; }
int hal_batt_pct(void) { return 100; }
int hal_batt_plugged(void) { return 0; }
int hal_batt_full(void) { return 0; }
#endif
