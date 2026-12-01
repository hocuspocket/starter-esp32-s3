/* One 256 byte save blob per cartridge in NVS (docs/CONSOLE-SPEC.md, Saves).
   The shell reads it into con->save before a cartridge's init and writes it
   back when the cartridge commits. */
#ifndef HOCUS_HAL_SAVE_H
#define HOCUS_HAL_SAVE_H
#include <stdint.h>

void hal_save_init(void);
int  hal_save_read(const char *id, uint8_t *blob256);   /* 1 if a blob was there */
int  hal_save_write(const char *id, const uint8_t *blob256);

#endif
