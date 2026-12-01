/* The battery indicator, drawn as hal_video's overlay so its red and white
   are true whatever the cartridge's palette holds.

   batt_ui_frame every frame in play: on the battery, a red battery with one
   bar flashes in the top right corner under 10%; plugged in, a white one
   with three bars flashes over 90%; otherwise nothing.
   batt_ui_standby every frame in standby: the screen black, a white battery
   in the middle with a bar for each third of charge and the percentage
   under it. batt_ui_clear takes either away. Called from the loop's task. */
#ifndef HOCUS_BATT_UI_H
#define HOCUS_BATT_UI_H
#include <stdint.h>

void batt_ui_frame(uint32_t frame);
void batt_ui_standby(void);
void batt_ui_empty(void);     /* the same place, a red empty battery and EMPTY: before the cut-off's sleep */
void batt_ui_clear(void);

#endif
