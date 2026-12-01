/* The test cartridge: proves the screen, the font, the blitter, the input,
   the RNG and the tick with nothing but the console API, on the host and on
   the device. See testcart.c for what each region of the screen shows. */
#ifndef HOCUS_TESTCART_H
#define HOCUS_TESTCART_H
#include "console.h"
#include "cart.h"
#include "shell.h"

typedef shell_stats_t testcart_stats_t;

/* The save blob is read by the shell into c->save before this is called. */
void testcart_init(con_t *c);
void testcart_update(con_t *c);
void testcart_draw(con_t *c, const testcart_stats_t *st);

/* The cartridge as the shell loads it: slot 01 today. */
extern const cart_t TESTCART;

#endif
