#include <stdio.h>
#include <string.h>
#include "testcart.h"

/* Palette: 0 black, 1 white, 2 red, 3 green, 4 blue, 5 mint (the console's
   colour), 6 yellow, 7 grey, 8 dark grey, 9 cyan, 10 magenta, 11 orange,
   12 dark mint, 16..31 a grey ramp. A cartridge loads its own over this. */
enum { C_BLACK, C_WHITE, C_RED, C_GREEN, C_BLUE, C_MINT, C_YELLOW, C_GREY, C_DARK, C_CYAN, C_MAGENTA, C_ORANGE, C_DMINT };

static const uint8_t PAL[13][3] = {
    {0, 0, 0}, {255, 255, 255}, {230, 40, 40}, {40, 200, 60}, {40, 80, 240}, {20, 210, 140},
    {250, 220, 40}, {160, 160, 160}, {60, 60, 60}, {40, 220, 230}, {230, 50, 200}, {250, 140, 30}, {10, 90, 60},
};

/* A 16 by 12 top hat with a wand leaning out of it, the thing that bounces.
   The wand is on one side so a flipped blit shows. 0 clear, then palette indices. */
static const uint8_t HAT[16 * 12] = {
    0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,
    0,0,0,0,1,1,1,1,1,1,1,1,0,0,9,0,
    0,0,0,0,1,5,5,5,5,5,5,1,0,1,0,0,
    0,0,0,0,1,5,5,5,5,5,5,1,1,0,0,0,
    0,0,0,0,1,5,5,5,5,5,5,1,0,0,0,0,
    0,0,0,0,1,5,5,5,5,5,5,1,0,0,0,0,
    0,0,0,0,1,9,9,9,9,9,9,1,0,0,0,0,
    0,0,0,0,1,5,5,5,5,5,5,1,0,0,0,0,
    0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,
    0,0,8,8,8,8,8,8,8,8,8,8,8,8,0,0,
    0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,
    0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,
};
static const con_sprite_t HAT_SPR = { 16, 12, 8, 6, HAT };

#define STARS 48
typedef struct { int32_t x, y, vx; uint8_t col; } star_t;

/* A scrolling layer: 640 by 240 of 16 px tiles, drawn as a band, or over
   the whole screen while C is held, which is the display link's worst case:
   every strip changes every frame. */
#define LAYER_W 640
#define LAYER_H 240
static uint8_t *LAYER;                        /* 153.6 KB, from con_alloc_big: PSRAM on the device */
static con_surface_t LAYER_SURF = { LAYER_W, LAYER_H, NULL };

static struct {
    int32_t x, y, vx, vy; /* 24.8 */
    int face;
    star_t stars[STARS];
    int bg;               /* background index, A cycles it */
    int full;             /* C held: the layer covers the screen */
    uint32_t boots;       /* from the save blob: how many times the board has booted */
    uint32_t presses[BTN_COUNT];
} T;

/* The save blob: "HPT1", then the boot count, then the press counts. */
static void save_load(con_t *c)
{
    const uint8_t *s = c->save;
    if (s[0] != 'H' || s[1] != 'P' || s[2] != 'T' || s[3] != '1') { T.boots = 0; return; }
    T.boots = (uint32_t)s[4] | ((uint32_t)s[5] << 8) | ((uint32_t)s[6] << 16) | ((uint32_t)s[7] << 24);
    for (int b = 0; b < BTN_COUNT; b++)
        T.presses[b] = (uint32_t)s[8 + b * 2] | ((uint32_t)s[9 + b * 2] << 8);
}

static void save_store(con_t *c)
{
    uint8_t *s = c->save;
    s[0] = 'H'; s[1] = 'P'; s[2] = 'T'; s[3] = '1';
    s[4] = (uint8_t)T.boots; s[5] = (uint8_t)(T.boots >> 8); s[6] = (uint8_t)(T.boots >> 16); s[7] = (uint8_t)(T.boots >> 24);
    for (int b = 0; b < BTN_COUNT; b++) { s[8 + b * 2] = (uint8_t)T.presses[b]; s[9 + b * 2] = (uint8_t)(T.presses[b] >> 8); }
    con_save_commit(c);
}

void testcart_init(con_t *c)
{
    memset(&T, 0, sizeof(T));
    for (int i = 0; i < 13; i++) con_pal_set(c, i, PAL[i][0], PAL[i][1], PAL[i][2]);
    for (int i = 0; i < 16; i++) con_pal_set(c, 16 + i, i * 17, i * 17, i * 17);
    save_load(c);
    T.boots++;
    save_store(c);
    con_seed(c, 0xA1F4);
    if (!LAYER) LAYER = con_alloc_big(LAYER_W * LAYER_H);
    LAYER_SURF.data = LAYER;
    /* The layer: a grid of 16 px tiles, two greys, with a lighter tile here
       and there from the RNG and a mint line every fourth column, so the
       scroll can be seen to move and to wrap. */
    for (int y = 0; y < LAYER_H; y++) {
        for (int x = 0; x < LAYER_W; x++) {
            int tx = x >> 4, ty = y >> 4, edge = (x & 15) == 0 || (y & 15) == 0;
            uint8_t v = (uint8_t)(edge ? 16 + 4 : ((tx + ty) & 1 ? 16 + 1 : 16 + 2));
            if ((tx & 3) == 0 && (x & 15) == 8) v = C_DMINT;
            LAYER[y * LAYER_W + x] = v;
        }
    }
    for (int i = 0; i < 40; i++) {
        int tx = con_range(c, LAYER_W >> 4), ty = con_range(c, LAYER_H >> 4);
        for (int y = 1; y < 16; y++) for (int x = 1; x < 16; x++) LAYER[(ty * 16 + y) * LAYER_W + tx * 16 + x] = 16 + 3;
    }
    T.x = 160 * CON_ONE; T.y = 150 * CON_ONE;
    T.vx = 3 * CON_ONE + 90; T.vy = 2 * CON_ONE + 30;
    T.face = 0;
    for (int i = 0; i < STARS; i++) {
        T.stars[i].x = con_range(c, CON_W) * CON_ONE;
        T.stars[i].y = (44 + con_range(c, 150)) * CON_ONE;
        T.stars[i].vx = -(CON_ONE >> 2) - con_range(c, CON_ONE);
        T.stars[i].col = (uint8_t)(16 + 6 + con_range(c, 10));
    }
}

void testcart_update(con_t *c)
{
    int pressed = 0;
    for (int b = 0; b < BTN_COUNT; b++) if (con_take(c, b)) { T.presses[b]++; pressed = 1; }
    if (pressed) save_store(c);
    T.bg = (int)((T.presses[BTN_A] - T.presses[BTN_B]) & 7);
    T.full = (c->held & BTN_BIT(BTN_C)) != 0;
    /* Held directions steer the hat; nothing held and it bounces on its own. */
    uint16_t h = c->held;
    if (h & BTN_BIT(BTN_LEFT)) T.vx -= 40;
    if (h & BTN_BIT(BTN_RIGHT)) T.vx += 40;
    if (h & BTN_BIT(BTN_UP)) T.vy -= 40;
    if (h & BTN_BIT(BTN_DOWN)) T.vy += 40;
    T.vx = fx_clamp(T.vx, -6 * CON_ONE, 6 * CON_ONE);
    T.vy = fx_clamp(T.vy, -6 * CON_ONE, 6 * CON_ONE);
    T.x += T.vx; T.y += T.vy;
    if (T.x < 8 * CON_ONE) { T.x = 8 * CON_ONE; T.vx = -T.vx; }
    if (T.x > (CON_W - 8) * CON_ONE) { T.x = (CON_W - 8) * CON_ONE; T.vx = -T.vx; }
    if (T.y < 50 * CON_ONE) { T.y = 50 * CON_ONE; T.vy = -T.vy; }
    if (T.y > 188 * CON_ONE) { T.y = 188 * CON_ONE; T.vy = -T.vy; }
    T.face = T.vx < 0;
    for (int i = 0; i < STARS; i++) {
        star_t *s = &T.stars[i];
        s->x += s->vx;
        if (s->x < 0) { s->x = (CON_W - 1) * CON_ONE; s->y = (44 + con_range(c, 150)) * CON_ONE; }
    }
}

static const char *BTN_NAMES[BTN_COUNT] = { "UP", "DN", "LT", "RT", "A", "B", "C", "ST", "SEL", "D" };

/* ===== THE CARTRIDGE ===== */
static void cart_draw(con_t *c) { testcart_draw(c, shell_stats()); }

static void cart_cover(con_t *c, int x, int y, int w, int h)
{
    con_rect(c, x, y, w, h, C_BLACK);
    for (int i = 0; i < 4; i++) con_rect(c, x + i * (w >> 2), y, w >> 2, 6, (uint8_t)(C_RED + i));
    con_text_c(c, "TEST", x + (w >> 1), y + 14, C_MINT, 1);
    con_blit(c, &HAT_SPR, x + (w >> 1) + (int)((fx_sin((int)(c->tick * 3)) * 10) >> 8), y + 30, 0, NULL);
}

static const char *const MANUAL[] = {
    "*THE CONSOLE TEST CARTRIDGE",
    "PROVES THE SCREEN, THE FONT, THE BLITTER, THE",
    "BUTTONS, THE RNG, THE SAVE AND THE TICK.",
    "",
    "*CONTROLS",
    "D-PAD      STEERS THE HAT",
    "A AND B    CHANGE THE BACKGROUND",
    "C          HOLD FOR A FULL SCREEN SCROLL",
    "START AND SELECT TOGETHER RETURN TO THE MENU",
    "",
    "*WHAT TO READ",
    "THE COLOUR BARS NAME THEIR COLOURS. THE GREY",
    "RAMP HAS SIXTEEN STEPS. TL TR BL BR SIT IN THE",
    "CORNERS THEY NAME. THE BOOT COUNT CLIMBS BY ONE",
    "EACH TIME THE CONSOLE IS RESET.",
};

const cart_t TESTCART = {
    "test", "CONSOLE TEST", "EVERY PART OF THE CONSOLE ON ONE SCREEN",
    "COLOUR BARS, A GREY RAMP, THE WORDMARK, A HAT THAT BOUNCES OR STEERS, STARS FROM THE RNG, A "
    "SCROLLING LAYER, THE TEN BUTTONS AND THE SHELL'S OWN NUMBERS. THE BOOT COUNT LIVES IN THE SAVE.",
    MANUAL, (int)(sizeof MANUAL / sizeof MANUAL[0]),
    testcart_init, testcart_update, cart_draw, cart_cover, NULL,
};

void testcart_draw(con_t *c, const testcart_stats_t *st)
{
    char buf[64];
    con_clip_off(c);
    con_clear(c, T.bg ? (uint8_t)(16 + T.bg * 2) : C_BLACK);

    /* The layer scrolls two pixels a tick and wraps at 640: a band under the
       ramp, or the whole screen while C is held. Two calls cover the wrap. */
    int scroll = (int)((c->tick * 2) % LAYER_W);
    int ly = T.full ? 0 : 44, lh = T.full ? CON_H : 32;
    con_layer(c, &LAYER_SURF, scroll, ly, 0, ly, CON_W, lh);
    if (scroll + CON_W > LAYER_W) con_layer(c, &LAYER_SURF, 0, ly, LAYER_W - scroll, ly, scroll + CON_W - LAYER_W, lh);

    /* Colour bars along the top: the panel's colour order is read off these. */
    static const uint8_t BARS[8] = { C_RED, C_GREEN, C_BLUE, C_WHITE, C_YELLOW, C_CYAN, C_MAGENTA, C_ORANGE };
    static const char *BAR_NAMES[8] = { "RED", "GRN", "BLU", "WHT", "YEL", "CYN", "MAG", "ORG" };
    for (int i = 0; i < 8; i++) {
        con_rect(c, i * 40, 0, 40, 24, BARS[i]);
        con_text_c(c, BAR_NAMES[i], i * 40 + 20, 26, C_GREY, 1);
    }
    /* A grey ramp under them: banding here means the panel is not in 16-bit colour. */
    for (int i = 0; i < 16; i++) con_rect(c, i * 20, 36, 20, 6, (uint8_t)(16 + i));

    /* Stars, one pixel each, from the seeded RNG. */
    for (int i = 0; i < STARS; i++) con_pixel(c, fx_floor(T.stars[i].x), fx_floor(T.stars[i].y), T.stars[i].col);

    /* The wordmark and the hat. */
    con_text_c(c, "HOCUS", 160, 80, C_MINT, 4);
    con_text_c(c, "POCKET", 160, 112, C_WHITE, 2);
    con_text_c(c, "CONSOLE TEST CARTRIDGE", 160, 128, C_GREY, 1);
    con_blit(c, &HAT_SPR, fx_floor(T.x), fx_floor(T.y), T.face, NULL);

    /* Corner marks: the letters say which way is up once the panel is wired. */
    con_rect(c, 0, 0, 8, 8, C_BLACK);   con_text(c, "TL", 10, 10, C_BLACK, 1);
    con_rect(c, 312, 0, 8, 8, C_BLACK); con_text_r(c, "TR", 310, 10, C_BLACK, 1);
    con_rect(c, 0, 232, 8, 8, C_BLUE);  con_text(c, "BL", 10, 224, C_BLUE, 1);
    con_rect(c, 312, 232, 8, 8, C_WHITE); con_text_r(c, "BR", 310, 224, C_WHITE, 1);
    con_frame(c, 0, 0, CON_W, CON_H, C_DARK);

    /* The ten buttons: lit while held, with the press count under each. */
    for (int b = 0; b < BTN_COUNT; b++) {
        int x = 16 + b * 32;
        int held = (c->held & BTN_BIT(b)) != 0;
        con_rect(c, x - 12, 196, 24, 12, held ? C_MINT : C_DARK);
        con_text_c(c, BTN_NAMES[b], x, 199, held ? C_BLACK : C_GREY, 1);
        snprintf(buf, sizeof buf, "%u", (unsigned)T.presses[b]);
        con_text_c(c, buf, x, 210, C_GREY, 1);
    }

    /* The shell's numbers. */
    snprintf(buf, sizeof buf, "TICK %u BOOT %u", (unsigned)c->tick, (unsigned)T.boots);
    con_text(c, buf, 10, 140, C_WHITE, 1);
    if (st) {
        snprintf(buf, sizeof buf, "%d FPS %d TPS", st->fps, st->tps);
        con_text_r(c, buf, 310, 140, C_WHITE, 1);
        snprintf(buf, sizeof buf, "DRAW %d.%dMS PUSH %d.%dMS %d/%d STRIPS FREE %dKB",
                 st->draw_us / 1000, (st->draw_us % 1000) / 100, st->push_us / 1000, (st->push_us % 1000) / 100,
                 st->strips, st->strips_of, st->free_kb);
        con_text_c(c, buf, 160, 152, C_GREY, 1);
    }
    con_text_c(c, "D-PAD STEERS THE HAT, A AND B CHANGE THE BACKGROUND", 160, 164, C_DMINT, 1);
    con_text_c(c, "HOLD C FOR A FULL SCREEN SCROLL", 160, 186, C_DMINT, 1);
    con_text_c(c, "\xc2\xa3 IS IN THE FONT: \xc2\xa3""1,234.56 EXACTLY", 160, 176, C_GREY, 1);
}
