/* Deep sleep (menuconfig HOCUS_SLEEP). hal_power_boot first thing in app_main:
   it lets go of the pins held through sleep and says what woke the chip.
   hal_power_sleep does not return: the screen goes dark, the amplifier off,
   it waits for every button to be up, then the chip sleeps until a pad
   button pulls PIN_MCP_INT low or RST is pressed, and boots afresh. On the
   battery it also wakes every HOCUS_SLEEP_CHARGE_POLL_S seconds to look for a
   charger, going straight back to sleep with the screen dark if there is
   none; if there is, the boot goes on and hal_power_charge_wake says so, so
   the console starts in its charging standby. */
#ifndef HOCUS_HAL_POWER_H
#define HOCUS_HAL_POWER_H

void hal_power_boot(void);
void hal_power_sleep(const char *why);
int hal_power_charge_wake(void);

#endif
