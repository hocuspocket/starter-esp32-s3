/* The pad: ten buttons on GPIO where the board has them (pull-ups, active
   low, a button must read the same on two consecutive reads to change), the
   BOOT key as Start where it has not, and the Bluetooth keyboard's keys on
   either. Read once per frame by the loop. */
#ifndef HOCUS_HAL_INPUT_H
#define HOCUS_HAL_INPUT_H
#include <stdint.h>

void hal_input_serial_init(void);   /* the USB serial port's driver; before the first print */
void hal_input_init(void);
uint16_t hal_input_read(void);   /* BTN_BIT mask from console.h */
/* What sits outside the ten buttons, from the keyboard or from the serial
   pad (tools/serial-pad.py): each is true once per press. */
int hal_input_take_home(void);
int hal_input_take_mute(void);
int hal_input_take_shot(void);

#ifdef ESP_PLATFORM
#include "sdkconfig.h"
#endif
#if CONFIG_HOCUS_TAPE
int hal_input_tape_byte(char *ch);
#endif

#endif
