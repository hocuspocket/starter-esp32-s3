/* Hocus Pocket: the console API in C.

   This is runtime/console-shim.js again, for the device. Pure C99 with no
   ESP-IDF in it, so the same file builds for the host (firmware/host) and the
   golden frames can be checked on a laptop. The screen is 320 by 240, 8-bit
   indexed, with a 256-entry palette kept as RGB565. Positions in cartridges
   are 24.8 fixed point: one pixel is 256 units. */
#ifndef HOCUS_CONSOLE_H
#define HOCUS_CONSOLE_H
#include <stdint.h>
#include <stddef.h>

#define CON_W 320
#define CON_H 240
#define CON_PIXELS (CON_W * CON_H)
#define CON_ONE 256             /* 24.8: one pixel */
#define CON_PRESS_TICKS 8       /* a press stays takeable this many ticks */

/* Buttons, as bits of the held mask and as indices into the press buffer.
   The four face buttons sit in a diamond, D on top, C left, B right, A at the
   bottom; D came last (2026-11-08), after Select, so a replay tape recorded
   with nine buttons still means what it meant: D is bit 9, its take bit 25. */
enum {
    BTN_UP = 0, BTN_DOWN, BTN_LEFT, BTN_RIGHT, BTN_A, BTN_B, BTN_C, BTN_START, BTN_SELECT, BTN_D,
    BTN_COUNT
};
#define BTN_BIT(b) (1u << (b))

/* A sprite: w by h indices, index 0 transparent, drawn so that its pixel
   (ax, ay) lands on the given screen point. Same shape as the shim's. */
typedef struct {
    int16_t w, h, ax, ay;
    const uint8_t *data;
} con_sprite_t;

/* A surface for layer blits: a large indexed image, no transparency. */
typedef struct {
    int16_t w, h;
    const uint8_t *data;
} con_surface_t;

typedef struct {
    uint8_t *fb;                 /* CON_PIXELS indices; the draw target */
    uint16_t pal[256];           /* RGB565 after the fade, host byte order */
    uint8_t base[256 * 3];       /* the palette as loaded, RGB, before the fade */
    int fade;                    /* 0..256, 256 is full brightness */
    uint8_t pal_dirty;           /* set when pal changed since the last present */
    int cx0, cy0, cx1, cy1;      /* clip, half open */
    uint32_t tick;               /* the only clock a cartridge has; the shell counts it, from 0 at launch */
    uint32_t rng;                /* xorshift32 state */
    uint16_t held;               /* button bits, sampled once per tick */
    uint16_t held_prev;
    uint8_t press[BTN_COUNT];    /* ticks left on each pending press */
    uint8_t glyph_of[256];       /* char code -> font row index, 255 for none */
    uint8_t save[256];           /* the cartridge's save blob, read at launch */
    uint8_t save_dirty;          /* set by con_save_commit, cleared by the shell after writing */
} con_t;

void con_init(con_t *c, uint8_t *fb);

/* Memory for a cartridge's large surfaces (a scrolling layer, prerendered
   backgrounds). The shell supplies it: PSRAM on the device, malloc on the
   host. Internal RAM is for the framebuffer and the tables the tick reads;
   the budget in docs/CONSOLE-SPEC.md is 64 KB static, 1 MB here.
   Never freed: a cartridge takes what it needs at init and keeps it. */
void *con_alloc_big(size_t bytes);

/* ---- palette ---- */
void con_pal_defaults(con_t *c);                     /* the shim's: 16 UI colours, then a 3-3-2 cube; loaded at every launch */
void con_pal_set(con_t *c, int idx, int r, int g, int b);
void con_pal_load(con_t *c, const uint8_t *rgb768);  /* 256 entries of r, g, b */
void con_pal_fade(con_t *c, int k);                   /* 0 black .. 256 as loaded */
uint16_t con_rgb565(int r, int g, int b);

/* ---- fills and lines ---- */
void con_clip(con_t *c, int x, int y, int w, int h);
void con_clip_off(con_t *c);
void con_clear(con_t *c, int idx);
void con_rect(con_t *c, int x, int y, int w, int h, int idx);
void con_frame(con_t *c, int x, int y, int w, int h, int idx);
void con_hline(con_t *c, int x, int y, int w, int idx);
void con_vline(con_t *c, int x, int y, int h, int idx);
void con_pixel(con_t *c, int x, int y, int idx);

/* ---- sprites, layers, text ---- */
void con_blit(con_t *c, const con_sprite_t *s, int x, int y, int flip_x, const uint8_t *remap);
void con_layer(con_t *c, const con_surface_t *s, int sx, int sy, int dx, int dy, int w, int h);
int  con_text_w(con_t *c, const char *s, int sc);
void con_text(con_t *c, const char *s, int x, int y, int idx, int sc);
void con_text_c(con_t *c, const char *s, int cx, int y, int idx, int sc);
void con_text_r(con_t *c, const char *s, int rx, int y, int idx, int sc);

/* ---- input: the shell samples once per tick, the cartridge reads ---- */
void con_input_sample(con_t *c, uint16_t held);
int  con_take(con_t *c, int btn);   /* consumes a pending press */
int  con_peek(con_t *c, int btn);
/* A replay's tick: the tape's held bits and its take bits, applied the way
   the shim's replay input applies them (every pending press ages a tick,
   then a take bit arms its button for CON_PRESS_TICKS). */
void con_input_feed(con_t *c, uint16_t held, uint16_t take);

/* ---- dev: the emulator's ?dev and its named arguments ---- */
/* Off on the device. A host harness turns it on with the query the page
   would have had, e.g. "start=stage&stage=2", so a replay drops into the
   same place the emulator's did. con_arg returns the value or NULL (always
   NULL with dev off); the string is good until the next call. */
void con_dev_set(const char *query);    /* NULL turns dev off */
int  con_dev(void);
const char *con_arg(const char *name);

/* ---- save: 256 bytes per cartridge; the shell loads them before init and
   writes them out after a tick that committed ---- */
void con_save_commit(con_t *c);

/* ---- randomness: xorshift32, the shim's exactly ---- */
void     con_seed(con_t *c, uint32_t s);
uint32_t con_next(con_t *c);
int      con_range(con_t *c, int n);          /* 0..n-1, multiply-shift, no modulo bias */
int      con_between(con_t *c, int a, int b); /* a..b-1 */

/* ---- 24.8 helpers ---- */
/* The product wraps to 32 bits before the shift, as Math.imul does in the
   shim, so an overflowing cartridge diverges the same way on both sides. */
static inline int32_t fx_mul(int32_t a, int32_t b) { return (int32_t)((uint32_t)a * (uint32_t)b) >> 8; }
static inline int32_t fx_div(int32_t a, int32_t b) { return b == 0 ? 0 : (int32_t)(((int64_t)a * 256) / b); }
static inline int32_t fx_floor(int32_t a) { return a >> 8; }
static inline int32_t fx_abs(int32_t a) { return a < 0 ? -a : a; }
static inline int32_t fx_clamp(int32_t a, int32_t lo, int32_t hi) { return a < lo ? lo : (a > hi ? hi : a); }
int32_t fx_sin(int a8);   /* byte angle 0..255 -> -256..256 */
int32_t fx_cos(int a8);
int32_t fx_dist(int32_t dx, int32_t dy);  /* the octagonal estimate the shim uses */

#endif
