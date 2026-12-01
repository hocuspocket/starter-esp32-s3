/* The console API in C. See console.h. Every function mirrors the shim in
   runtime/console-shim.js; where the two differ the emulator is wrong. */
#include <string.h>
#include "console.h"
#include "tables.h"

static void repack(con_t *c, int i)
{
    const uint8_t *p = c->base + i * 3;
    int f = c->fade;
    int r = (p[0] * f) >> 8, g = (p[1] * f) >> 8, b = (p[2] * f) >> 8;
    c->pal[i] = con_rgb565(r, g, b);
    c->pal_dirty = 1;
}

static void repack_all(con_t *c)
{
    for (int i = 0; i < 256; i++) repack(c, i);
}

void con_init(con_t *c, uint8_t *fb)
{
    memset(c, 0, sizeof(*c));
    c->fb = fb;
    c->fade = 256;
    con_clip_off(c);
    con_seed(c, 0);
    memset(c->glyph_of, 255, sizeof(c->glyph_of));
    for (int i = 0; i < FONT_GLYPHS; i++) c->glyph_of[FONT_CHARS[i]] = (uint8_t)i;
    con_pal_defaults(c);
    memset(fb, 0, CON_PIXELS);
}

/* The shim's palDefaults: the shell's sixteen UI colours at 0..15 and a
   3-3-2 cube at 16..255, so an index a cartridge never sets is the same
   colour on both sides. */
static const uint8_t UI_PAL[16][3] = {
    {0, 0, 0}, {5, 10, 7}, {140, 255, 209}, {25, 201, 127}, {255, 216, 102},
    {110, 131, 120}, {237, 243, 238}, {20, 28, 26}, {12, 18, 16}, {36, 48, 42},
    {22, 36, 30}, {8, 16, 9}, {62, 79, 71}, {46, 59, 53}, {180, 190, 184}, {255, 255, 255},
};

void con_pal_defaults(con_t *c)
{
    for (int i = 0; i < 16; i++) { c->base[i * 3] = UI_PAL[i][0]; c->base[i * 3 + 1] = UI_PAL[i][1]; c->base[i * 3 + 2] = UI_PAL[i][2]; }
    for (int i = 16; i < 256; i++) {
        c->base[i * 3] = (uint8_t)(((i >> 5) & 7) * 36);
        c->base[i * 3 + 1] = (uint8_t)(((i >> 2) & 7) * 36);
        c->base[i * 3 + 2] = (uint8_t)((i & 3) * 85);
    }
    c->fade = 256;
    repack_all(c);
}

/* ===== PALETTE ===== */
uint16_t con_rgb565(int r, int g, int b)
{
    return (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | ((b & 0xF8) >> 3));
}

void con_pal_set(con_t *c, int idx, int r, int g, int b)
{
    int i = idx & 255;
    c->base[i * 3] = (uint8_t)r;
    c->base[i * 3 + 1] = (uint8_t)g;
    c->base[i * 3 + 2] = (uint8_t)b;
    repack(c, i);
}

void con_pal_load(con_t *c, const uint8_t *rgb768)
{
    if (!rgb768) return;
    memcpy(c->base, rgb768, 768);
    repack_all(c);
}

void con_pal_fade(con_t *c, int k)
{
    if (k < 0) k = 0;
    if (k > 256) k = 256;
    if (k == c->fade) return;
    c->fade = k;
    repack_all(c);
}

/* ===== CLIP, FILLS AND LINES ===== */
void con_clip(con_t *c, int x, int y, int w, int h)
{
    int x0 = x, y0 = y, x1 = x + w, y1 = y + h;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > CON_W) x1 = CON_W;
    if (y1 > CON_H) y1 = CON_H;
    if (x1 < x0) x1 = x0;
    if (y1 < y0) y1 = y0;
    c->cx0 = x0; c->cy0 = y0; c->cx1 = x1; c->cy1 = y1;
}

void con_clip_off(con_t *c)
{
    c->cx0 = 0; c->cy0 = 0; c->cx1 = CON_W; c->cy1 = CON_H;
}

void con_rect(con_t *c, int x, int y, int w, int h, int idx)
{
    int x0 = x, y0 = y, x1 = x + w, y1 = y + h;
    if (x0 < c->cx0) x0 = c->cx0;
    if (y0 < c->cy0) y0 = c->cy0;
    if (x1 > c->cx1) x1 = c->cx1;
    if (y1 > c->cy1) y1 = c->cy1;
    if (x1 <= x0 || y1 <= y0) return;
    uint8_t v = (uint8_t)idx;
    int ww = x1 - x0;
    uint8_t *row = c->fb + y0 * CON_W + x0;
    if (ww == 1) { for (int yy = y0; yy < y1; yy++, row += CON_W) *row = v; return; }   /* vertical lines */
    for (int yy = y0; yy < y1; yy++, row += CON_W) memset(row, v, (size_t)ww);
}

void con_clear(con_t *c, int idx)
{
    if (c->cx0 == 0 && c->cy0 == 0 && c->cx1 == CON_W && c->cy1 == CON_H) memset(c->fb, idx & 255, CON_PIXELS);
    else con_rect(c, c->cx0, c->cy0, c->cx1 - c->cx0, c->cy1 - c->cy0, idx);
}

void con_hline(con_t *c, int x, int y, int w, int idx) { con_rect(c, x, y, w, 1, idx); }
void con_vline(con_t *c, int x, int y, int h, int idx) { con_rect(c, x, y, 1, h, idx); }

void con_frame(con_t *c, int x, int y, int w, int h, int idx)
{
    if (w <= 0 || h <= 0) return;
    con_rect(c, x, y, w, 1, idx);
    con_rect(c, x, y + h - 1, w, 1, idx);
    con_rect(c, x, y + 1, 1, h - 2, idx);
    con_rect(c, x + w - 1, y + 1, 1, h - 2, idx);
}

void con_pixel(con_t *c, int x, int y, int idx)
{
    if (x < c->cx0 || y < c->cy0 || x >= c->cx1 || y >= c->cy1) return;
    c->fb[y * CON_W + x] = (uint8_t)idx;
}

/* ===== SPRITES AND LAYERS ===== */
void con_blit(con_t *c, const con_sprite_t *s, int x, int y, int flip_x, const uint8_t *remap)
{
    if (!s || !s->data || s->w <= 0 || s->h <= 0) return;
    int sw = s->w, sh = s->h, ax = s->ax;
    if (flip_x) ax = sw - 1 - ax;
    int dx = x - ax, dy = y - s->ay;
    int i0 = 0, j0 = 0, i1 = sw, j1 = sh;
    if (dx + i0 < c->cx0) i0 = c->cx0 - dx;
    if (dy + j0 < c->cy0) j0 = c->cy0 - dy;
    if (dx + i1 > c->cx1) i1 = c->cx1 - dx;
    if (dy + j1 > c->cy1) j1 = c->cy1 - dy;
    if (i1 <= i0 || j1 <= j0) return;
    int last = sw - 1;
    for (int j = j0; j < j1; j++) {
        const uint8_t *src = s->data + j * sw;
        uint8_t *dst = c->fb + (dy + j) * CON_W + dx;
        if (flip_x) {
            for (int i = i0; i < i1; i++) {
                uint8_t v = src[last - i];
                if (v) dst[i] = remap ? remap[v] : v;
            }
        } else if (remap) {
            for (int i = i0; i < i1; i++) {
                uint8_t v = src[i];
                if (v) dst[i] = remap[v];
            }
        } else {
            for (int i = i0; i < i1; i++) {
                uint8_t v = src[i];
                if (v) dst[i] = v;
            }
        }
    }
}

void con_layer(con_t *c, const con_surface_t *s, int sx, int sy, int dx, int dy, int w, int h)
{
    if (!s || !s->data) return;
    int swid = s->w, shei = s->h;
    if (sx < 0) { w += sx; dx -= sx; sx = 0; }
    if (sy < 0) { h += sy; dy -= sy; sy = 0; }
    if (sx + w > swid) w = swid - sx;
    if (sy + h > shei) h = shei - sy;
    if (dx < c->cx0) { int cut = c->cx0 - dx; w -= cut; sx += cut; dx = c->cx0; }
    if (dy < c->cy0) { int cut = c->cy0 - dy; h -= cut; sy += cut; dy = c->cy0; }
    if (dx + w > c->cx1) w = c->cx1 - dx;
    if (dy + h > c->cy1) h = c->cy1 - dy;
    if (w <= 0 || h <= 0) return;
    for (int j = 0; j < h; j++)
        memcpy(c->fb + (dy + j) * CON_W + dx, s->data + (sy + j) * swid + sx, (size_t)w);
}

/* ===== TEXT ===== */
/* Reads one glyph from a UTF-8 string: ASCII, or the pound sign C2 A3, which
   is the one non-ASCII glyph in the font. Lower case is folded to upper. */
static int next_glyph(const char **p)
{
    unsigned ch = (unsigned char)**p;
    if (ch == 0) return -1;
    (*p)++;
    if (ch == 0xC2 && (unsigned char)**p == 0xA3) { (*p)++; return 0xA3; }
    if (ch >= 'a' && ch <= 'z') ch -= 32;
    return (int)ch;
}

static int glyph_count(const char *s)
{
    int n = 0;
    while (next_glyph(&s) >= 0) n++;
    return n;
}

int con_text_w(con_t *c, const char *s, int sc)
{
    (void)c;
    if (sc < 1) sc = 1;
    int n = glyph_count(s);
    return n ? (n * 6 - 1) * sc : 0;
}

void con_text(con_t *c, const char *s, int x, int y, int idx, int sc)
{
    if (sc < 1) sc = 1;
    int i = 0, ch;
    while ((ch = next_glyph(&s)) >= 0) {
        int gi = c->glyph_of[ch & 255];
        int gx = x + i * 6 * sc;
        i++;
        if (gi == 255) continue;
        const uint8_t *rows = FONT_ROWS[gi];
        for (int r = 0; r < 7; r++) {
            int row = rows[r], run = -1;
            for (int col = 0; col <= 5; col++) {
                int on = col < 5 && (row & (0x10 >> col));
                if (on && run < 0) run = col;
                if (!on && run >= 0) { con_rect(c, gx + run * sc, y + r * sc, (col - run) * sc, sc, idx); run = -1; }
            }
        }
    }
}

void con_text_c(con_t *c, const char *s, int cx, int y, int idx, int sc) { con_text(c, s, cx - (con_text_w(c, s, sc) >> 1), y, idx, sc); }
void con_text_r(con_t *c, const char *s, int rx, int y, int idx, int sc) { con_text(c, s, rx - con_text_w(c, s, sc), y, idx, sc); }

/* ===== INPUT ===== */
void con_input_sample(con_t *c, uint16_t held)
{
    c->held_prev = c->held;
    c->held = held;
    for (int b = 0; b < BTN_COUNT; b++) {
        uint16_t bit = BTN_BIT(b);
        if ((held & bit) && !(c->held_prev & bit)) c->press[b] = CON_PRESS_TICKS;
        else if (c->press[b]) c->press[b]--;
    }
}

void con_input_feed(con_t *c, uint16_t held, uint16_t take)
{
    c->held_prev = c->held;
    c->held = held;
    for (int b = 0; b < BTN_COUNT; b++) {
        if (c->press[b]) c->press[b]--;
        if (take & BTN_BIT(b)) c->press[b] = CON_PRESS_TICKS;
    }
}

int con_take(con_t *c, int btn)
{
    if (btn < 0 || btn >= BTN_COUNT || !c->press[btn]) return 0;
    c->press[btn] = 0;
    return 1;
}

int con_peek(con_t *c, int btn)
{
    return btn >= 0 && btn < BTN_COUNT && c->press[btn] > 0;
}

/* ===== SAVE ===== */
void con_save_commit(con_t *c) { c->save_dirty = 1; }

/* ===== RANDOMNESS ===== */
void con_seed(con_t *c, uint32_t s)
{
    c->rng = s == 0 ? 0x9E3779B9u : s;
}

uint32_t con_next(con_t *c)
{
    uint32_t s = c->rng;
    s ^= s << 13;
    s ^= s >> 17;
    s ^= s << 5;
    c->rng = s;
    return s;
}

int con_range(con_t *c, int n)
{
    if (n <= 1) return 0;
    return (int)(((uint64_t)con_next(c) * (uint32_t)n) >> 32);
}

int con_between(con_t *c, int a, int b)
{
    return b <= a ? a : a + con_range(c, b - a);
}

/* ===== 24.8 ===== */
int32_t fx_sin(int a8) { return SIN_TABLE[a8 & 255]; }
int32_t fx_cos(int a8) { return SIN_TABLE[(a8 + 64) & 255]; }

int32_t fx_dist(int32_t dx, int32_t dy)
{
    int32_t a = dx < 0 ? -dx : dx, b = dy < 0 ? -dy : dy;
    return a > b ? a + (b >> 1) : b + (a >> 1);
}

/* ===== DEV ===== */
static const char *dev_query;

void con_dev_set(const char *query) { dev_query = query; }
int con_dev(void) { return dev_query != NULL; }

const char *con_arg(const char *name)
{
    static char val[48];
    if (!dev_query || !name || !*name) return NULL;
    size_t n = strlen(name);
    const char *p = dev_query;
    while (*p) {
        const char *end = strchr(p, '&');
        size_t len = end ? (size_t)(end - p) : strlen(p);
        if (len > n && p[n] == '=' && strncmp(p, name, n) == 0) {
            size_t vl = len - n - 1;
            if (vl >= sizeof val) vl = sizeof val - 1;
            memcpy(val, p + n + 1, vl);
            val[vl] = 0;
            return val;
        }
        if (!end) break;
        p = end + 1;
    }
    return NULL;
}
