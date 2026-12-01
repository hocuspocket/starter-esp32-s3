/* The battery indicator. See batt_ui.h. */
#include "batt_ui.h"
#include "hal_batt.h"
#include "hal_video.h"
#include "sdkconfig.h"

#if CONFIG_HOCUS_BATTERY
#include <string.h>
#include "esp_heap_caps.h"
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-variable"
#pragma GCC diagnostic ignored "-Wunused-const-variable"
#include "tables.h"
#pragma GCC diagnostic pop

#define RED    0xF800
#define WHITE  0xFFFF
#define BLACK  0x0000
#define CLEAR  HAL_OV_CLEAR

/* The battery at scale 1: a 22 by 12 body with a two pixel wall, a 2 by 6
   nub on the right, three 4 pixel bars inside. With a pixel of black round
   every coloured one, so it reads on any picture: 26 by 14. */
#define ICON_W 24
#define ICON_H 12
#define SMALL_W (ICON_W + 2)
#define SMALL_H (ICON_H + 2)
#define SMALL_X (320 - SMALL_W - 4)
#define SMALL_Y 4

/* The standby picture: the battery at scale 1, the percentage under it in
   the shell's font at scale 1. */
#define BIG_S    1
#define TEXT_S   1
#define BIG_W    32                         /* the wider of the battery and EMPTY */
#define BIG_GAP  4
#define BIG_H    (ICON_H * BIG_S + BIG_GAP + 7 * TEXT_S + 2)

static uint16_t small[SMALL_W * SMALL_H];
static uint16_t *big;                       /* in PSRAM, made on first use */
static int corner_on, corner_red, standby_key = -1;

static int icon_px(int x, int y, int bars)
{
    if (x >= 22) return x < 24 && y >= 3 && y <= 8;               /* the nub */
    if (x < 2 || x >= 20 || y < 2 || y >= 10) return 1;            /* the wall */
    if (y < 3 || y > 8) return 0;
    for (int b = 0; b < bars; b++) if (x >= 3 + 6 * b && x < 7 + 6 * b) return 1;
    return 0;
}

/* Puts the battery at scale s, colour c, with its top left at ox, oy. */
static void draw_icon(uint16_t *buf, int w, int ox, int oy, int s, int bars, uint16_t c)
{
    for (int y = 0; y < ICON_H * s; y++)
        for (int x = 0; x < ICON_W * s; x++)
            if (icon_px(x / s, y / s, bars)) buf[(oy + y) * w + ox + x] = c;
}

static const uint8_t PERCENT[7] = { 0x19, 0x19, 0x02, 0x04, 0x08, 0x13, 0x13 };

static void draw_text(uint16_t *buf, int w, int ox, int oy, int s, const char *t, uint16_t c)
{
    for (; *t; t++, ox += 6 * s) {
        const uint8_t *rows = PERCENT;
        if (*t != '%') {
            int g = -1;
            for (int i = 0; i < FONT_GLYPHS; i++) if (FONT_CHARS[i] == (uint8_t)*t) g = i;
            if (g < 0) continue;
            rows = FONT_ROWS[g];
        }
        for (int y = 0; y < 7 * s; y++)
            for (int x = 0; x < 5 * s; x++)
                if (rows[y / s] & (0x10 >> (x / s))) buf[(oy + y) * w + ox + x] = c;
    }
}

/* Black on every clear pixel that touches a coloured one. */
static void halo(uint16_t *buf, int w, int h)
{
    for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
            uint16_t *p = &buf[y * w + x];
            if (*p != CLEAR) continue;
            for (int dy = -1; dy <= 1 && *p == CLEAR; dy++)
                for (int dx = -1; dx <= 1; dx++) {
                    int xx = x + dx, yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                    uint16_t q = buf[yy * w + xx];
                    if (q != CLEAR && q != BLACK) { *p = BLACK; break; }
                }
        }
}

static int bars_of(int pct) { return pct <= 0 ? 0 : pct >= 67 ? 3 : pct >= 34 ? 2 : 1; }

void batt_ui_frame(uint32_t frame)
{
    if (!hal_batt_present()) return;
    int pct = hal_batt_pct(), plugged = hal_batt_plugged();
    /* Unplugged: red under 10%, gone again at 12. Plugged in: white over
       90%, gone again under 88. */
    int red = !plugged;
    int want = red ? (corner_on && corner_red ? pct < 12 : pct < 10)
                   : (corner_on && !corner_red ? pct >= 88 : pct > 90);
    if (want != corner_on || red != corner_red) {
        corner_on = want;
        corner_red = red;
        for (int i = 0; i < SMALL_W * SMALL_H; i++) small[i] = CLEAR;
        draw_icon(small, SMALL_W, 1, 1, 1, red ? 1 : 3, red ? RED : WHITE);
        halo(small, SMALL_W, SMALL_H);
        if (!want) hal_video_overlay(0, 0, 0, 0, NULL, 0);
    }
    if (!corner_on) return;
    /* Flashing: half a second on, half off. */
    if (frame % 30 == 0) {
        if ((frame / 30) & 1) hal_video_overlay(0, 0, 0, 0, NULL, 0);
        else hal_video_overlay(SMALL_X, SMALL_Y, SMALL_W, SMALL_H, small, 0);
    }
}

/* The battery in the middle of a black screen, text under it. */
static void draw_big(int bars, uint16_t c, const char *t)
{
    if (!big) big = heap_caps_malloc(BIG_W * BIG_H * 2, MALLOC_CAP_SPIRAM);
    if (!big) { hal_video_overlay(0, 0, 0, 0, NULL, 1); return; }
    for (int i = 0; i < BIG_W * BIG_H; i++) big[i] = CLEAR;
    draw_icon(big, BIG_W, (BIG_W - ICON_W * BIG_S) / 2, 1, BIG_S, bars, c);
    int tw = (int)strlen(t) * 6 * TEXT_S - TEXT_S;
    draw_text(big, BIG_W, (BIG_W - tw) / 2, 1 + ICON_H * BIG_S + BIG_GAP, TEXT_S, t, c);
    hal_video_overlay((320 - BIG_W) / 2, (240 - BIG_H) / 2, BIG_W, BIG_H, big, 1);
}

void batt_ui_standby(void)
{
    int pct = hal_batt_pct();
    if (pct == standby_key) return;
    standby_key = pct;
    char t[6];
    int n = 0;
    if (pct >= 100) t[n++] = '1';
    if (pct >= 10) t[n++] = (char)('0' + (pct / 10) % 10);
    t[n++] = (char)('0' + pct % 10);
    t[n++] = '%';
    t[n] = 0;
    draw_big(bars_of(pct), WHITE, t);
}

void batt_ui_empty(void)
{
    standby_key = -1;
    draw_big(0, RED, "EMPTY");
}

void batt_ui_clear(void)
{
    corner_on = 0;
    standby_key = -1;
    hal_video_overlay(0, 0, 0, 0, NULL, 0);
}

#else
void batt_ui_frame(uint32_t frame) { (void)frame; }
void batt_ui_standby(void) {}
void batt_ui_empty(void) {}
void batt_ui_clear(void) {}
#endif
