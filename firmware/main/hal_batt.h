/* The battery (menuconfig HOCUS_BATTERY): its voltage on PIN_BATT_ADC through
   the board's divider, read by a task on core 0 twice a second and
   smoothed over four seconds. Without the option or the pin there is no
   battery: hal_batt_present is 0. */
#ifndef HOCUS_HAL_BATT_H
#define HOCUS_HAL_BATT_H

void hal_batt_init(void);
int hal_batt_present(void);   /* a battery is being read */
int hal_batt_mv(void);        /* smoothed cell voltage in mV */
int hal_batt_pct(void);       /* 0 to 100; 100 only once full */
int hal_batt_plugged(void);   /* on external power, as far as can be told */
int hal_batt_full(void);      /* plugged in and the charger has reached its end point */
int hal_batt_empty(void);     /* on the battery and under HOCUS_BATT_CUTOFF_MV for five seconds */
/* Ignore voltage steps for ms: the caller has just changed the load (the
   backlight, the speaker), which would look like a charger coming or going. */
void hal_batt_quiet(int ms);
/* For hal_power, around deep sleep: one reading of the cell now (-1 with
   none), and a charger seen while asleep so the step test starts plugged. */
int hal_batt_read_now(void);
void hal_batt_assume_plugged(void);
/* A charger arriving or leaving moves the cell at least this much at once. */
#define HAL_BATT_STEP_MV 40

#endif
