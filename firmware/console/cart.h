/* A cartridge as the shell sees it: the C shape of ROM.register() in the
   emulator. Text is upper case ASCII (the font has no lower case); the
   manual is the HOW TO PLAY screen, one line per entry, 52 columns at most. */
#ifndef HOCUS_CART_H
#define HOCUS_CART_H
#include "console.h"

typedef struct {
    const char *id;               /* the save blob's key, e.g. "test" */
    const char *title;
    const char *tagline;
    const char *blurb;            /* wrapped to 48 columns, four lines shown */
    const char *const *manual;    /* HOW TO PLAY lines */
    int manual_n;
    void (*init)(con_t *c);       /* the save blob is in c->save when this runs */
    void (*update)(con_t *c);     /* once per tick */
    void (*draw)(con_t *c);       /* once per frame */
    void (*cover)(con_t *c, int x, int y, int w, int h);   /* the menu card's picture, 46 by 40 */
    /* Optional, for replays: packs the gameplay state into out (256 slots at
       most) and returns how many it used, the C shape of the digest a shim
       cartridge hands HOCUS.run. The harness hashes it with the generator's
       state, so a C port can be held to the emulator's golden tick by tick. */
    int (*digest)(con_t *c, int32_t *out);
} cart_t;

#endif
