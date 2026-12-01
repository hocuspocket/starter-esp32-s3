/* The SD card: FAT at /sd, the music's stream source, and files put on the
   card over the serial port by tools/sd-sync.py. Nothing happens on a board
   with no SD pins in pins.h. */
#ifndef HOCUS_HAL_SD_H
#define HOCUS_HAL_SD_H

void hal_sd_init(void);                 /* mounts the card and gives the console its music */
int  hal_sd_ready(void);
/* One command from the serial port, the text after the '!'. A put reads its
   bytes from the port itself, so this is called from the task that owns it. */
void hal_sd_command(const char *line);

#endif
