/* A Bluetooth LE keyboard as the pad: the console is the HID host. It scans
   for a keyboard in pairing mode (or one it has bonded with before), pairs,
   reads the keyboard's report map and turns its key reports into the ten
   buttons with the emulator's key map:

     arrows or W A S D   the D-pad
     Z or J              A
     X or K              B
     C or L              C
     V or ;              D
     Enter or Space      Start
     Backspace or Tab    Select
     Esc                 home
     M                   mute
     F12                 the frame over the serial port (tools/board-shot.py)

   The ESP32-S3 has no classic Bluetooth, so the keyboard must be a Bluetooth
   LE one (most made since about 2015 are). */
#ifndef HOCUS_HAL_KBD_H
#define HOCUS_HAL_KBD_H
#include <stdint.h>
#include "sdkconfig.h"

#if CONFIG_HOCUS_BLE_KEYBOARD
void hal_kbd_init(void);
/* BTN_BIT mask from console.h. A key pressed and released between two calls
   is still reported once. */
uint16_t hal_kbd_buttons(void);
int hal_kbd_take_home(void);     /* Esc went down since the last call */
int hal_kbd_take_mute(void);     /* M went down since the last call */
int hal_kbd_take_shot(void);     /* F12 went down since the last call */
/* One upper case line for the menu's corner: what the keyboard link is doing. */
const char *hal_kbd_note(void);
int hal_kbd_connected(void);
/* One log line on what the scan has heard, while no keyboard is connected. */
void hal_kbd_report(void);
/* Forget every bonded keyboard and look for a new one. */
void hal_kbd_forget(void);
#else
static inline void hal_kbd_init(void) {}
static inline uint16_t hal_kbd_buttons(void) { return 0; }
static inline int hal_kbd_take_home(void) { return 0; }
static inline int hal_kbd_take_mute(void) { return 0; }
static inline int hal_kbd_take_shot(void) { return 0; }
static inline const char *hal_kbd_note(void) { return 0; }
static inline int hal_kbd_connected(void) { return 0; }
static inline void hal_kbd_report(void) {}
static inline void hal_kbd_forget(void) {}
#endif

#endif
