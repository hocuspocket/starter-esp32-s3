/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from games/curtain-call/game.js.
   Change the JavaScript and run: npm run jsc -- curtain-call; then the host replay. */
#include <stdint.h>
#include <string.h>
#include "console.h"
#include "snd.h"
#include "cart.h"
#include "jsc_rt.h"
#include "assets.h"
#include "curtain_call.h"

#if defined(__GNUC__)
#pragma GCC diagnostic ignored "-Wunused-variable"
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wunused-but-set-variable"
#pragma GCC diagnostic ignored "-Wunused-const-variable"
#endif

static con_t *jc;                     /* the console, set on every entry from the shell */
static int32_t jcx, jcy, jcw, jch;     /* the menu card, while the cover draws */

struct ccg_S;
struct ccg_sparks;
struct ccg_stats_ret;
struct ccg_S {
    int32_t mode;
    int32_t t;
    int32_t px;
    int32_t bx;
    int32_t by;
    int32_t dx;
    int32_t dir;
    int32_t serve;
    int32_t score;
    int32_t lives;
    int32_t level;
    int32_t cleared;
    int32_t left;
    int32_t best;
    int32_t shows;
    int32_t total;
    int32_t lost;
    int32_t rounds;
};
struct ccg_sparks {
    int32_t alive;
    int32_t x;
    int32_t y;
    int32_t vx;
    int32_t vy;
    int32_t life;
    int32_t c;
};
struct ccg_stats_ret {
    int32_t shows;
    int32_t total;
    int32_t lost;
    int32_t rounds;
    int32_t best;
};

static const snd_row_t jsc_rows0[1] = { { 0, 1, 300, 3, 90, 1 } };
static const snd_row_t jsc_rows1[2] = { { 0, 0, 220, 4, 130, 1 }, { 0, 3, 400, 3, 70, 1 } };
static const snd_row_t jsc_rows2[3] = { { 0, 2, 220, 14, 160, 1 }, { 8, 2, 165, 14, 160, 1 }, { 16, 2, 110, 24, 160, 1 } };
static const snd_row_t jsc_rows3[4] = { { 0, 0, 523, 5, 120, 1 }, { 5, 0, 659, 5, 120, 1 }, { 10, 0, 784, 5, 120, 1 }, { 15, 0, 1047, 14, 120, 1 } };
static const int32_t cc_K_BASE_d0[6] = {
    90,93,96,99,102,105,
};

const struct cc_K_BASE_t cc_K_BASE = { .items = cc_K_BASE_d0, .items_len = 6 };

static const int32_t cc_K_LIGHT_d0[6] = {
    91,94,97,100,103,106,
};

const struct cc_K_LIGHT_t cc_K_LIGHT = { .items = cc_K_LIGHT_d0, .items_len = 6 };

static const int32_t cc_K_DARK_d0[6] = {
    92,95,98,101,104,107,
};

const struct cc_K_DARK_t cc_K_DARK = { .items = cc_K_DARK_d0, .items_len = 6 };

static const int32_t cc_K_PITCH_d0[6] = {
    1047,880,784,659,523,392,
};

const struct cc_K_PITCH_t cc_K_PITCH = { .items = cc_K_PITCH_d0, .items_len = 6 };

static const char * const cc_K_MANUAL_a0[11] = {
    "*CURTAIN CALL",
    "BRING DOWN THE WALL OF SILKS WITH THE SPARK.",
    "*CONTROLS",
    "LEFT, RIGHT  MOVE THE WAND",
    "B            HOLD TO MOVE THE WAND FASTER",
    "A OR START   LAUNCH THE SPARK, AND BEGIN",
    "*THE RULES",
    "THE WAND SENDS THE SPARK BACK UP. WHERE IT HITS",
    "THE WAND SETS THE ANGLE. MISS IT AND A LIFE GOES.",
    "THREE LIVES. EVERY SILK DOWN SPEEDS THE SPARK.",
    "CLEAR THE WALL AND A NEW ONE DROPS."
};

const struct cc_K_MANUAL_t cc_K_MANUAL = { .items = cc_K_MANUAL_a0, .items_len = 11 };

static const int32_t cc_K_WALL_d1[6] = {
    0,1,300,3,90,1,
};
static const int32_t * const cc_K_WALL_a0[1] = {
    cc_K_WALL_d1
};

const struct cc_K_WALL_t cc_K_WALL = { .items = cc_K_WALL_a0, .items_len = 1 };

static const int32_t cc_K_WAND_d1[6] = {
    0,0,220,4,130,1,
};
static const int32_t cc_K_WAND_d2[6] = {
    0,3,400,3,70,1,
};
static const int32_t * const cc_K_WAND_a0[2] = {
    cc_K_WAND_d1,
    cc_K_WAND_d2
};

const struct cc_K_WAND_t cc_K_WAND = { .items = cc_K_WAND_a0, .items_len = 2 };

static const int32_t cc_K_LOST_d1[6] = {
    0,2,220,14,160,1,
};
static const int32_t cc_K_LOST_d2[6] = {
    8,2,165,14,160,1,
};
static const int32_t cc_K_LOST_d3[6] = {
    16,2,110,24,160,1,
};
static const int32_t * const cc_K_LOST_a0[3] = {
    cc_K_LOST_d1,
    cc_K_LOST_d2,
    cc_K_LOST_d3
};

const struct cc_K_LOST_t cc_K_LOST = { .items = cc_K_LOST_a0, .items_len = 3 };

static const int32_t cc_K_CLEAR_d1[6] = {
    0,0,523,5,120,1,
};
static const int32_t cc_K_CLEAR_d2[6] = {
    5,0,659,5,120,1,
};
static const int32_t cc_K_CLEAR_d3[6] = {
    10,0,784,5,120,1,
};
static const int32_t cc_K_CLEAR_d4[6] = {
    15,0,1047,14,120,1,
};
static const int32_t * const cc_K_CLEAR_a0[4] = {
    cc_K_CLEAR_d1,
    cc_K_CLEAR_d2,
    cc_K_CLEAR_d3,
    cc_K_CLEAR_d4
};

const struct cc_K_CLEAR_t cc_K_CLEAR = { .items = cc_K_CLEAR_a0, .items_len = 4 };

static const int32_t COLS = 12;
static const int32_t ROWS = 6;
static const int32_t NB = 72;
static const int32_t BX0 = 16;
static const int32_t BY0 = 32;
static const int32_t CW = 24;
static const int32_t CH = 10;
static const int32_t LEFT = 16;
static const int32_t RIGHT = 304;
static const int32_t CEIL = 22;
static const int32_t PY = 222;
static const int32_t HALF = 20;
static const int32_t NS = 12;
static const int32_t TITLE = 0;
static const int32_t PLAY = 1;
static const int32_t OVER = 2;
static const int32_t SAVE_M = 67;
static const int32_t SAVE_G = 67;
static struct ccg_S S;
static uint8_t wall[72];
static struct ccg_sparks sparks[12];
static int32_t sparks_len;
static int32_t DIG[168];
static uint8_t *SAVE;

static void loadPalette(void);
static void fillWall(void);
static void update(void);
static void draw(void);
static int32_t *stateDigest(void);
static struct ccg_stats_ret *stats(void);
static void drawCover(int32_t w, int32_t h, int32_t tick);
static void begin(void);
static void moveBall(void);
static void drawWall(void);
static void serveBall(void);
static int32_t speed(void);
static int32_t hitBrick(int32_t px, int32_t py);
static void end(void);
static int32_t brickAt(int32_t x, int32_t y);
static void kill(int32_t i);
static void puff(int32_t i_2);
static int32_t stateDigest__retlen;

/* loadPalette, games/curtain-call/game.js:40 */
static void loadPalette(void)
{
    for (int32_t i = 0; i < 112; i += 4) {
        con_pal_set(jc, CURTAIN_CALL_ASSETS.pal[i], CURTAIN_CALL_ASSETS.pal[(i + 1)], CURTAIN_CALL_ASSETS.pal[(i + 2)], CURTAIN_CALL_ASSETS.pal[(i + 3)]);
    }
}

/* fillWall, games/curtain-call/game.js:101 */
static void fillWall(void)
{
    for (int32_t i = 0; i < 72; i++) {
        wall[i] = (uint8_t)(1);
    }
    S.left = 72;
}

/* update, games/curtain-call/game.js:212 */
static void update(void)
{
    S.t++;
    int32_t start = con_take(jc, BTN_START);
    int32_t a = con_take(jc, BTN_A);
    if (S.mode != 1) {
        if (start || a) {
            begin();
        }
    } else {
        int32_t step = (((jc->held & BTN_BIT(BTN_B)) != 0) ? 1536 : 1024);
        if ((jc->held & BTN_BIT(BTN_LEFT)) != 0) {
            S.px = (S.px - step);
        }
        if ((jc->held & BTN_BIT(BTN_RIGHT)) != 0) {
            S.px = (S.px + step);
        }
        S.px = fx_clamp(S.px, 9216, 72704);
        if (S.serve != 0) {
            S.bx = S.px;
            S.by = 55552;
            if (start || a) {
                S.serve = 0;
            }
        } else {
            moveBall();
        }
    }
    for (int32_t i = 0; i < 12; i++) {
        struct ccg_sparks *s = (&sparks[i]);
        if (s->alive) {
            s->x = (s->x + s->vx);
            s->y = (s->y + s->vy);
            s->vy = (s->vy + 10);
            s->life--;
            if (s->life <= 0) {
                s->alive = 0;
            }
        }
    }
}

/* draw, games/curtain-call/game.js:254 */
static void draw(void)
{
    con_clear(jc, 80);
    con_rect(jc, 16, 150, 288, 90, 88);
    con_rect(jc, 56, 190, 208, 50, 89);
    con_rect(jc, 0, 0, 14, 240, 81);
    con_rect(jc, 306, 0, 14, 240, 81);
    for (int32_t x = 2; x < 14; x += 4) {
        con_vline(jc, x, 0, 240, 82);
        con_vline(jc, (306 + x), 0, 240, 82);
    }
    con_rect(jc, 14, 0, 2, 240, 84);
    con_rect(jc, 304, 0, 2, 240, 84);
    con_rect(jc, 16, 0, 288, 21, 88);
    con_hline(jc, 16, 21, 288, 83);
    con_text(jc, jsc_fmt("SCORE %d", (int)(S.score)), 22, 7, 85, 1);
    con_text_c(jc, jsc_fmt("BEST %d", (int)(S.best)), 160, 7, 86, 1);
    con_text_r(jc, jsc_fmt("LEVEL %d", (int)(S.level)), 262, 7, 83, 1);
    for (int32_t i = 0; i < 3; i++) {
        if (i < S.lives) {
            con_blit(jc, (const con_sprite_t *)((&CURTAIN_CALL_ASSETS.orb)), JSC_I32((276 + ((int64_t)i * 8))), 11, 0, NULL);
        }
    }
    drawWall();
    for (int32_t i = 0; i < 12; i++) {
        if (sparks[i].alive) {
            con_rect(jc, (sparks[i].x >> 8), (sparks[i].y >> 8), 2, 2, sparks[i].c);
        }
    }
    int32_t wx = ((S.px >> 8) - 20);
    con_rect(jc, wx, 222, 40, 4, 85);
    con_hline(jc, wx, 225, 40, 86);
    con_rect(jc, wx, 222, 5, 4, 83);
    con_rect(jc, ((wx + 40) - 5), 222, 5, 4, 83);
    con_blit(jc, (const con_sprite_t *)((&CURTAIN_CALL_ASSETS.orb)), (S.bx >> 8), (S.by >> 8), 0, NULL);
    if (S.mode == 0) {
        con_rect(jc, 40, 112, 240, 72, 80);
        con_frame(jc, 40, 112, 240, 72, 84);
        con_text_c(jc, "CURTAIN CALL", 160, 122, 83, 3);
        con_text_c(jc, "LEFT RIGHT MOVE   A LAUNCHES", 160, 152, 85, 1);
        if ((S.t & 32) == 0) {
            con_text_c(jc, "PRESS START", 160, 168, 83, 1);
        }
    }
    if (S.mode == 2) {
        con_rect(jc, 40, 104, 240, 80, 80);
        con_frame(jc, 40, 104, 240, 80, 87);
        con_text_c(jc, "CURTAIN DOWN", 160, 114, 87, 3);
        con_text_c(jc, jsc_fmt("SCORE %d", (int)(S.score)), 160, 144, 85, 1);
        con_text_c(jc, jsc_fmt("BEST %d", (int)(S.best)), 160, 156, 86, 1);
        if ((S.t & 32) == 0) {
            con_text_c(jc, "PRESS START", 160, 170, 83, 1);
        }
    }
}

/* stateDigest, games/curtain-call/game.js:300 */
static int32_t *stateDigest(void)
{
    DIG[0] = S.mode;
    DIG[1] = S.t;
    DIG[2] = S.px;
    DIG[3] = S.bx;
    DIG[4] = S.by;
    DIG[5] = S.dx;
    DIG[6] = S.dir;
    DIG[7] = S.serve;
    DIG[8] = S.score;
    DIG[9] = S.lives;
    DIG[10] = S.level;
    DIG[11] = S.cleared;
    DIG[12] = S.left;
    DIG[13] = S.best;
    DIG[14] = S.shows;
    DIG[15] = S.total;
    DIG[16] = S.lost;
    DIG[17] = S.rounds;
    for (int32_t i = 0; i < 72; i++) {
        DIG[(24 + i)] = wall[i];
    }
    for (int32_t i = 0; i < 12; i++) {
        struct ccg_sparks *s = (&sparks[i]);
        int32_t o = JSC_N((96 + ((int64_t)i * 6)), 306);
        DIG[o] = (s->alive ? 1 : 0);
        DIG[(o + 1)] = s->x;
        DIG[(o + 2)] = s->y;
        DIG[(o + 3)] = s->vx;
        DIG[(o + 4)] = s->vy;
        DIG[(o + 5)] = s->life;
    }
    stateDigest__retlen = 168;
    return DIG;
}

/* drawCover, games/curtain-call/game.js:45 */
static void drawCover(int32_t w, int32_t h, int32_t tick)
{
    loadPalette();
    con_rect(jc, jcx, jcy, jcw, jch, 80);
    con_rect(jc, jcx + (0), jcy + (0), 4, h, 81);
    con_rect(jc, jcx + ((w - 4)), jcy + (0), 4, h, 81);
    con_vline(jc, jcx + (1), jcy + (0), h, 82);
    con_vline(jc, jcx + ((w - 3)), jcy + (0), h, 82);
    for (int32_t r = 0; r < 3; r++) {
        for (int32_t c = 0; c < 4; c++) {
            int32_t x = JSC_N((6 + ((int64_t)c * 9)), 54);
            int32_t y = JSC_N((5 + ((int64_t)r * 6)), 54);
            con_rect(jc, jcx + (x), jcy + (y), 8, 5, cc_K_BASE.items[JSC_N(((int64_t)r * 2), 55)]);
            con_hline(jc, jcx + (x), jcy + (y), 8, cc_K_LIGHT.items[JSC_N(((int64_t)r * 2), 56)]);
            con_hline(jc, jcx + (x), jcy + ((y + 4)), 8, cc_K_DARK.items[JSC_N(((int64_t)r * 2), 57)]);
        }
    }
    int32_t t = ((tick >> 1) % 24);
    int32_t by = (20 + ((t < 12) ? t : (24 - t)));
    con_blit(jc, (const con_sprite_t *)((&CURTAIN_CALL_ASSETS.orb)), jcx + ((10 + (by >> 1))), jcy + (by), 0, NULL);
    con_rect(jc, jcx + (14), jcy + (35), 18, 2, 85);
    con_rect(jc, jcx + (12), jcy + (35), 2, 2, 83);
    con_rect(jc, jcx + (32), jcy + (35), 2, 2, 83);
}

/* begin, games/curtain-call/game.js:113 */
static void begin(void)
{
    S.mode = 1;
    S.score = 0;
    S.lives = 3;
    S.level = 1;
    S.cleared = 0;
    S.shows++;
    S.px = 40960;
    for (int32_t i = 0; i < 12; i++) {
        sparks[i].alive = 0;
    }
    fillWall();
    serveBall();
}

/* moveBall, games/curtain-call/game.js:182 */
static void moveBall(void)
{
    int32_t sp = speed();
    int32_t vx = (JSC_I32(((int64_t)(S.dx) * sp)) >> 4);
    int32_t vy = JSC_N(((int64_t)(S.dir) * sp), 184);
    int32_t nx = (S.bx + vx);
    int32_t xp = (nx >> 8);
    if ((xp - 2) < 16) {
        nx = 4608;
        S.dx = fx_abs(S.dx);
        snd_seq(jsc_rows0, 1);
    } else if ((xp + 2) > 304) {
        nx = 77312;
        S.dx = (-(fx_abs(S.dx)));
        snd_seq(jsc_rows0, 1);
    }
    if (hitBrick(nx, S.by) != 0) {
        S.dx = (-(S.dx));
    } else {
        S.bx = nx;
    }
    if (S.serve != 0) {
        return;
    }
    int32_t ny = (S.by + vy);
    if (((ny >> 8) - 2) < 22) {
        ny = 6144;
        S.dir = 1;
        snd_seq(jsc_rows0, 1);
    }
    if (hitBrick(S.bx, ny) != 0) {
        S.dir = (-(S.dir));
    } else {
        S.by = ny;
    }
    if (S.serve != 0) {
        return;
    }
    int32_t yb = ((S.by >> 8) + 2);
    if ((((S.dir > 0) && (yb >= 222)) && (yb <= 228)) && (fx_abs((S.bx - S.px)) <= 5632)) {
        int32_t d = ((S.bx - S.px) >> 9);
        d = fx_clamp(d, (-12), 12);
        if ((d > (-2)) && (d < 2)) {
            d = ((d < 0) ? (-2) : 2);
        }
        S.dx = d;
        S.dir = (-1);
        S.by = 56064;
        snd_seq(jsc_rows1, 2);
    } else if ((S.by >> 8) > 244) {
        S.lives--;
        S.lost++;
        snd_seq(jsc_rows2, 3);
        if (S.lives <= 0) {
            end();
        } else {
            serveBall();
        }
    }
}

/* drawWall, games/curtain-call/game.js:240 */
static void drawWall(void)
{
    for (int32_t r = 0; r < 6; r++) {
        for (int32_t c = 0; c < 12; c++) {
            if (wall[JSC_N((((int64_t)r * 12) + c), 243)] != 0) {
                int32_t x = JSC_N(((16 + ((int64_t)c * 24)) + 1), 244);
                int32_t y = JSC_N(((32 + ((int64_t)r * 10)) + 1), 244);
                con_rect(jc, x, y, 22, 8, cc_K_BASE.items[r]);
                con_hline(jc, x, y, 22, cc_K_LIGHT.items[r]);
                con_hline(jc, x, ((y + 10) - 3), 22, cc_K_DARK.items[r]);
                con_pixel(jc, (x + 2), (y + 2), 85);
            }
        }
    }
}

/* serveBall, games/curtain-call/game.js:108 */
static void serveBall(void)
{
    int32_t r = con_range(jc, 2);
    S.serve = 1;
    S.dir = (-1);
    S.bx = S.px;
    S.by = 55552;
    S.dx = ((r == 0) ? (-3) : 3);
}

/* speed, games/curtain-call/game.js:105 */
static int32_t speed(void)
{
    return (340 + fx_clamp(JSC_I32(((int64_t)(S.cleared) * 10)), 0, 560));
}

/* hitBrick, games/curtain-call/game.js:171 */
static int32_t hitBrick(int32_t px, int32_t py)
{
    int32_t x = (px >> 8);
    int32_t y = (py >> 8);
    int32_t i = brickAt((x - 2), (y - 2));
    if (i < 0) {
        i = brickAt((x + 1), (y - 2));
    }
    if (i < 0) {
        i = brickAt((x - 2), (y + 1));
    }
    if (i < 0) {
        i = brickAt((x + 1), (y + 1));
    }
    if (i < 0) {
        return 0;
    }
    kill(i);
    return 1;
}

/* end, games/curtain-call/game.js:120 */
static void end(void)
{
    S.mode = 2;
    S.rounds++;
    if (S.score > S.best) {
        S.best = S.score;
        SAVE[2] = (uint8_t)((S.best & 255));
        SAVE[3] = (uint8_t)(((S.best >> 8) & 255));
        jsc_save_write(jc, SAVE);
    }
}

/* brickAt, games/curtain-call/game.js:130 */
static int32_t brickAt(int32_t x, int32_t y)
{
    if ((((y < 32) || (y >= 92)) || (x < 16)) || (x >= 304)) {
        return (-1);
    }
    for (int32_t r = 0; r < 6; r++) {
        int32_t ty = JSC_N((32 + ((int64_t)r * 10)), 133);
        if ((y >= ty) && (y < (ty + 10))) {
            for (int32_t c = 0; c < 12; c++) {
                int32_t tx = JSC_N((16 + ((int64_t)c * 24)), 136);
                if ((x >= tx) && (x < (tx + 24))) {
                    return JSC_N(((wall[JSC_N((((int64_t)r * 12) + c), 137)] != 0) ? (((int64_t)r * 12) + c) : (-1)), 137);
                }
            }
        }
    }
    return (-1);
}

/* kill, games/curtain-call/game.js:157 */
static void kill(int32_t i)
{
    int32_t r = (fx_div(i, 12) >> 8);
    wall[i] = (uint8_t)(0);
    S.left--;
    S.cleared++;
    S.total++;
    S.score = JSC_N((S.score + ((int64_t)((6 - r)) * 10)), 160);
    puff(i);
    snd_note(0, cc_K_PITCH.items[r], 5, 120, 1);
    if (S.left == 0) {
        S.level++;
        fillWall();
        serveBall();
        snd_seq(jsc_rows3, 4);
    }
}

/* puff, games/curtain-call/game.js:143 */
static void puff(int32_t i_2)
{
    int32_t r = (fx_div(i_2, 12) >> 8);
    int32_t c = JSC_N((i_2 - ((int64_t)r * 12)), 145);
    int32_t made = 0;
    for (int32_t k = 0; k < 12; k++) {
        struct ccg_sparks *s = (&sparks[k]);
        if (!(s->alive) && (made < 3)) {
            int32_t vx = JSC_N(((int64_t)((con_range(jc, 5) - 2)) * 40), 150);
            int32_t vy = JSC_N((-((((int64_t)(con_range(jc, 3)) * 60) + 100))), 150);
            s->alive = 1;
            s->x = JSC_N(((int64_t)(((16 + ((int64_t)c * 24)) + 12)) * 256), 151);
            s->y = JSC_N(((int64_t)(((32 + ((int64_t)r * 10)) + 5)) * 256), 151);
            s->vx = vx;
            s->vy = vy;
            s->life = (22 + con_range(jc, 8));
            s->c = cc_K_LIGHT.items[r];
            made++;
        }
    }
}

static int jsc_module_ready;
static void jsc_module_init(void)
{
    if (jsc_module_ready) return;
    jsc_module_ready = 1;
}

static void jsc_init(con_t *c)
{
    jc = c;
    jsc_module_init();
    S = (struct ccg_S){ .mode = 0, .t = 0, .px = 40960, .bx = 40960, .by = 55552, .dx = 3, .dir = (-1), .serve = 1, .score = 0, .lives = 3, .level = 1, .cleared = 0, .left = 72, .best = 0, .shows = 0, .total = 0, .lost = 0, .rounds = 0 };
    memset(wall, 0, sizeof wall);
    sparks_len = 0;
    for (int32_t i = 0; i < 12; i++) {
        (JSC_PUSH_CHECK(sparks_len, 12, "sparks (room 12; set capacity under build in games/curtain-call/cart.json)", 89), sparks[sparks_len] = (struct ccg_sparks){ .alive = 0, .x = 0, .y = 0, .vx = 0, .vy = 0, .life = 0, .c = 0 }, sparks_len++);
    }
    memset(DIG, 0, sizeof DIG);
    SAVE = jsc_save_read(jc);
    if ((SAVE[0] != 67) || (SAVE[1] != 67)) {
        SAVE[0] = (uint8_t)(67);
        SAVE[1] = (uint8_t)(67);
        SAVE[2] = (uint8_t)(0);
        SAVE[3] = (uint8_t)(0);
    }
    S.best = (SAVE[2] | JSC_SHL(SAVE[3], 8));
    loadPalette();
    con_seed(jc, (uint32_t)4242);
    fillWall();
}

static void jsc_update(con_t *c) { jc = c; update(); }
static void jsc_draw(con_t *c) { jc = c; draw(); }
static void jsc_cover(con_t *c, int x, int y, int w, int h)
{
    jc = c;
    jsc_module_init();
    jcx = x; jcy = y; jcw = w; jch = h;
    drawCover(w, h, (int32_t)c->tick);
    jcx = 0; jcy = 0;
}
static int jsc_digest(con_t *c, int32_t *out)
{
    jc = c;
    const int32_t *d = stateDigest();
    memcpy(out, d, 168 * sizeof(int32_t));
    return 168;
}

int curtain_call_stats(const char *const **names, int32_t *out)
{
    static const char *const N[5] = { "shows", "total", "lost", "rounds", "best" };
    out[0] = S.shows;
    out[1] = S.total;
    out[2] = S.lost;
    out[3] = S.rounds;
    out[4] = S.best;
    *names = N;
    return 5;
}

const cart_t CURTAIN_CALL_CART = {
    .id = "curtain-call",
    .title = "CURTAIN CALL",
    .tagline = "BRING DOWN THE WHOLE SILK WALL",
    .blurb = "A SPARK BOUNCES OFF YOUR WAND AND BRINGS DOWN A WALL OF SILKS. EVERY SILK MAKES IT FASTER. THREE LIVES.",
    .init = jsc_init,
    .update = jsc_update,
    .draw = jsc_draw,
    .cover = jsc_cover,
    .digest = jsc_digest,
};
