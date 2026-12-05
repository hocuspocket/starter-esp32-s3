/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from games/scarf-trick/game.js.
   Change the JavaScript and run: npm run jsc -- scarf-trick; then the host replay. */
#include <stdint.h>
#include <string.h>
#include "console.h"
#include "snd.h"
#include "cart.h"
#include "jsc_rt.h"
#include "assets.h"
#include "scarf_trick.h"

#if defined(__GNUC__)
#pragma GCC diagnostic ignored "-Wunused-variable"
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wunused-but-set-variable"
#pragma GCC diagnostic ignored "-Wunused-const-variable"
#endif

static con_t *jc;                     /* the console, set on every entry from the shell */
static int32_t jcx, jcy, jcw, jch;     /* the menu card, while the cover draws */

struct stg_S;
struct stg_stats_ret;
struct stg_S {
    int32_t mode;
    int32_t t;
    int32_t score;
    int32_t pot;
    int32_t best;
    int32_t lives;
    int32_t stars;
    int32_t row;
    int32_t banks;
    int32_t len;
    int32_t head;
    int32_t grow;
    int32_t dx;
    int32_t dy;
    int32_t qx;
    int32_t qy;
    int32_t nq;
    int32_t rate;
    int32_t stepT;
    int32_t wait;
    int32_t starX;
    int32_t starY;
    int32_t hatX;
    int32_t hatY;
    int32_t popT;
    int32_t popN;
    int32_t popX;
    int32_t popY;
    int32_t sparkT;
    int32_t sparkX;
    int32_t sparkY;
};
struct stg_stats_ret {
    int32_t score;
    int32_t best;
    int32_t stars;
    int32_t banks;
    int32_t lives;
};

static const snd_row_t jsc_rows0[3] = { { 0, 0, 392, 4, 120, 1 }, { 4, 0, 523, 4, 120, 1 }, { 4, 0, 659, 8, 130, 1 } };
static const snd_row_t jsc_rows1[4] = { { 0, 3, 180, 14, 170, 1 }, { 0, 2, 220, 8, 150, 1 }, { 8, 2, 165, 8, 150, 1 }, { 8, 2, 110, 16, 150, 1 } };
static const snd_row_t jsc_rows2[4] = { { 0, 0, 523, 5, 150, 1 }, { 5, 0, 659, 5, 150, 1 }, { 5, 0, 784, 5, 150, 1 }, { 5, 1, 1047, 14, 170, 1 } };
static const char * const st_K_MANUAL_a0[11] = {
    "*SCARF TRICK",
    "THE RABBIT RUNS. THE SCARF FOLLOWS.",
    "*CONTROLS",
    "D-PAD      STEER THE RABBIT",
    "START OR A BEGIN THE SHOW",
    "*THE TRICK",
    "A STAR TIES TWO MORE SILKS ON AND FILLS THE POT.",
    "EACH STAR IN A ROW IS WORTH TEN MORE THAN THE LAST.",
    "DIVE INTO THE HAT TO BANK THE POT.",
    "HIT THE CURTAIN OR THE SCARF AND THE POT IS GONE.",
    "THREE OF THOSE AND THE CURTAIN FALLS."
};

const struct st_K_MANUAL_t st_K_MANUAL = { .items = st_K_MANUAL_a0, .items_len = 11 };

static const int32_t st_K_BEGIN_d1[6] = {
    0,0,392,4,120,1,
};
static const int32_t st_K_BEGIN_d2[6] = {
    4,0,523,4,120,1,
};
static const int32_t st_K_BEGIN_d3[6] = {
    4,0,659,8,130,1,
};
static const int32_t * const st_K_BEGIN_a0[3] = {
    st_K_BEGIN_d1,
    st_K_BEGIN_d2,
    st_K_BEGIN_d3
};

const struct st_K_BEGIN_t st_K_BEGIN = { .items = st_K_BEGIN_a0, .items_len = 3 };

static const int32_t st_K_TADA_d1[6] = {
    0,0,523,5,150,1,
};
static const int32_t st_K_TADA_d2[6] = {
    5,0,659,5,150,1,
};
static const int32_t st_K_TADA_d3[6] = {
    5,0,784,5,150,1,
};
static const int32_t st_K_TADA_d4[6] = {
    5,1,1047,14,170,1,
};
static const int32_t * const st_K_TADA_a0[4] = {
    st_K_TADA_d1,
    st_K_TADA_d2,
    st_K_TADA_d3,
    st_K_TADA_d4
};

const struct st_K_TADA_t st_K_TADA = { .items = st_K_TADA_a0, .items_len = 4 };

static const int32_t st_K_OOPS_d1[6] = {
    0,3,180,14,170,1,
};
static const int32_t st_K_OOPS_d2[6] = {
    0,2,220,8,150,1,
};
static const int32_t st_K_OOPS_d3[6] = {
    8,2,165,8,150,1,
};
static const int32_t st_K_OOPS_d4[6] = {
    8,2,110,16,150,1,
};
static const int32_t * const st_K_OOPS_a0[4] = {
    st_K_OOPS_d1,
    st_K_OOPS_d2,
    st_K_OOPS_d3,
    st_K_OOPS_d4
};

const struct st_K_OOPS_t st_K_OOPS = { .items = st_K_OOPS_a0, .items_len = 4 };

static const int32_t FW = 38;
static const int32_t FH = 26;
static const int32_t CELLS = 988;
static const int32_t CELL = 8;
static const int32_t OX = 8;
static const int32_t OY = 24;
static const int32_t RING = 1024;
static const int32_t START_RATE = 8;
static const int32_t TOP_RATE = 3;
static const int32_t LIVES = 3;
static const int32_t SAVE_S = 83;
static const int32_t SAVE_T = 84;
static const int32_t TITLE = 0;
static const int32_t PLAY = 1;
static const int32_t KNOT = 2;
static const int32_t OVER = 3;
static struct stg_S S;
static uint8_t SX[1024];
static uint8_t SY[1024];
static uint8_t GRID[988];
static int8_t TURNS[4];
static int32_t DIG[22];
static uint8_t *SAVE;

static void loadPalette(void);
static void update(void);
static void draw(void);
static int32_t *stateDigest(void);
static struct stg_stats_ret *stats(void);
static void drawCover(int32_t w, int32_t h, int32_t tick);
static void newShow(void);
static void curtain(void);
static void scarfAt(int32_t x, int32_t y);
static void placeHat(void);
static void placeStar(void);
static void queueTurn(int32_t qx, int32_t qy);
static void step(void);
static void drawStage(void);
static void drawCard(int32_t lines);
static void drawShow(void);
static int32_t free_(int32_t x_2, int32_t y_2);
static void knot(void);
static void bank(void);
static void eat(void);
static int32_t stateDigest__retlen;

/* loadPalette, games/scarf-trick/game.js:45 */
static void loadPalette(void)
{
    for (int32_t i = 0; i < 104; i += 4) {
        con_pal_set(jc, SCARF_TRICK_ASSETS.pal[i], SCARF_TRICK_ASSETS.pal[(i + 1)], SCARF_TRICK_ASSETS.pal[(i + 2)], SCARF_TRICK_ASSETS.pal[(i + 3)]);
    }
}

/* update, games/scarf-trick/game.js:190 */
static void update(void)
{
    S.t++;
    int32_t start = con_take(jc, BTN_START);
    int32_t a = con_take(jc, BTN_A);
    int32_t up = con_take(jc, BTN_UP);
    int32_t down = con_take(jc, BTN_DOWN);
    int32_t left = con_take(jc, BTN_LEFT);
    int32_t right = con_take(jc, BTN_RIGHT);
    if (S.popT > 0) {
        S.popT--;
    }
    if (S.sparkT > 0) {
        S.sparkT--;
    }
    if ((S.mode == 0) || (S.mode == 3)) {
        if (start || a) {
            newShow();
        }
    } else if (S.mode == 2) {
        S.wait--;
        if (S.wait <= 0) {
            if (S.lives <= 0) {
                curtain();
            } else {
                S.dx = 1;
                S.dy = 0;
                S.hatX = (-1);
                S.starX = (-1);
                scarfAt(6, 13);
                placeHat();
                placeStar();
                S.mode = 1;
            }
        }
    } else {
        if (up) {
            queueTurn(0, (-1));
        }
        if (down) {
            queueTurn(0, 1);
        }
        if (left) {
            queueTurn((-1), 0);
        }
        if (right) {
            queueTurn(1, 0);
        }
        if (S.nq > 0) {
            S.qx = 0;
            S.qy = 0;
        } else if (S.dx != 0) {
            if ((jc->held & BTN_BIT(BTN_UP)) != 0) {
                S.qx = 0;
                S.qy = (-1);
            } else if ((jc->held & BTN_BIT(BTN_DOWN)) != 0) {
                S.qx = 0;
                S.qy = 1;
            }
        } else {
            if ((jc->held & BTN_BIT(BTN_LEFT)) != 0) {
                S.qx = (-1);
                S.qy = 0;
            } else if ((jc->held & BTN_BIT(BTN_RIGHT)) != 0) {
                S.qx = 1;
                S.qy = 0;
            }
        }
        S.stepT--;
        if (S.stepT <= 0) {
            S.stepT = S.rate;
            step();
        }
    }
}

/* draw, games/scarf-trick/game.js:261 */
static void draw(void)
{
    drawStage();
    if (S.mode == 0) {
        drawCard(6);
        con_text_c(jc, "SCARF TRICK", 160, 82, 37, 3);
        con_text_c(jc, "THE RABBIT RUNS. THE SCARF FOLLOWS.", 160, 114, 39, 1);
        con_text_c(jc, "STARS FILL THE POT. THE HAT BANKS IT.", 160, 126, 44, 1);
        if ((S.t & 32) == 0) {
            con_text_c(jc, "PRESS START", 160, 146, 39, 1);
        }
    } else {
        drawShow();
        if (S.mode == 2) {
            con_text_c(jc, ((S.lives > 0) ? "KNOTTED!" : "LAST KNOT!"), 160, 30, 39, 2);
        }
        if (S.mode == 3) {
            drawCard(6);
            con_text_c(jc, "CURTAIN", 160, 82, 43, 3);
            con_text_c(jc, jsc_fmt("SCORE %d", (int)(S.score)), 160, 114, 39, 1);
            con_text_c(jc, (((S.score > 0) && (S.score == S.best)) ? "THE BEST SHOW YET" : jsc_fmt("BEST %d", (int)(S.best))), 160, 126, 37, 1);
            if ((S.t & 32) == 0) {
                con_text_c(jc, "PRESS START", 160, 146, 39, 1);
            }
        }
    }
}

/* stateDigest, games/scarf-trick/game.js:284 */
static int32_t *stateDigest(void)
{
    DIG[0] = S.mode;
    DIG[1] = S.t;
    DIG[2] = S.score;
    DIG[3] = S.pot;
    DIG[4] = S.best;
    DIG[5] = S.lives;
    DIG[6] = S.stars;
    DIG[7] = S.row;
    DIG[8] = S.len;
    DIG[9] = S.head;
    DIG[10] = S.grow;
    DIG[11] = S.dx;
    DIG[12] = S.dy;
    DIG[13] = S.rate;
    DIG[14] = S.stepT;
    DIG[15] = S.starX;
    DIG[16] = S.starY;
    DIG[17] = S.hatX;
    DIG[18] = S.hatY;
    DIG[19] = (SX[S.head] | JSC_SHL(SY[S.head], 8));
    DIG[20] = ((((S.nq | JSC_SHL(TURNS[0], 8)) | JSC_SHL(TURNS[1], 12)) | JSC_SHL(TURNS[2], 16)) | JSC_SHL(TURNS[3], 20));
    DIG[21] = ((S.popT | JSC_SHL(S.popN, 8)) | JSC_SHL(S.sparkT, 24));
    stateDigest__retlen = 22;
    return DIG;
}

/* drawCover, games/scarf-trick/game.js:50 */
static void drawCover(int32_t w, int32_t h, int32_t tick)
{
    loadPalette();
    con_rect(jc, jcx, jcy, jcw, jch, 32);
    con_rect(jc, jcx + (0), jcy + (0), w, 5, 35);
    for (int32_t x = 2; x < w; x += 6) {
        con_vline(jc, jcx + (x), jcy + (0), 5, 36);
    }
    int32_t beat = ((tick >> 3) & 7);
    int32_t lift = ((beat < 4) ? beat : (7 - beat));
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.silks[2])), jcx + (23), jcy + ((22 - lift)), 0, NULL);
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.silks[1])), jcx + (27), jcy + ((15 - lift)), 0, NULL);
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.silks[0])), jcx + (21), jcy + ((9 - lift)), 0, NULL);
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.rabbit)), jcx + (13), jcy + (((5 - lift) + 2)), 0, NULL);
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.hat)), jcx + (19), jcy + (30), 0, NULL);
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.star)), jcx + (4), jcy + ((12 + lift)), 0, NULL);
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.star)), jcx + (35), jcy + ((24 - lift)), 0, NULL);
}

/* newShow, games/scarf-trick/game.js:135 */
static void newShow(void)
{
    S.score = 0;
    S.lives = 3;
    S.stars = 0;
    S.banks = 0;
    S.rate = 8;
    S.stepT = 8;
    S.dx = 1;
    S.dy = 0;
    S.hatX = (-1);
    S.hatY = (-1);
    S.starX = (-1);
    S.starY = (-1);
    scarfAt(6, 13);
    placeHat();
    placeStar();
    S.mode = 1;
    snd_seq(jsc_rows0, 3);
}

/* curtain, games/scarf-trick/game.js:147 */
static void curtain(void)
{
    S.mode = 3;
    if (S.score > S.best) {
        S.best = S.score;
        SAVE[2] = (uint8_t)((S.best & 255));
        SAVE[3] = (uint8_t)(((S.best >> 8) & 255));
        SAVE[4] = (uint8_t)(((S.best >> 16) & 255));
        SAVE[5] = (uint8_t)(((S.best >> 24) & 255));
        jsc_save_write(jc, SAVE);
    }
}

/* scarfAt, games/scarf-trick/game.js:124 */
static void scarfAt(int32_t x, int32_t y)
{
    for (int32_t jsc_k2 = 0; jsc_k2 < 988; jsc_k2++) GRID[jsc_k2] = (uint8_t)(0);
    S.head = 0;
    SX[0] = (uint8_t)(x);
    SY[0] = (uint8_t)(y);
    GRID[JSC_N((((int64_t)y * 38) + x), 126)] = (uint8_t)(1);
    S.len = 1;
    S.grow = 2;
    S.pot = 0;
    S.row = 0;
    S.qx = 0;
    S.qy = 0;
    S.nq = 0;
}

/* placeHat, games/scarf-trick/game.js:117 */
static void placeHat(void)
{
    int32_t rx = SX[S.head];
    int32_t ry = SY[S.head];
    int32_t x = 0;
    int32_t y = 0;
    int32_t n = 0;
    do {
        x = con_range(jc, 38);
        y = con_range(jc, 26);
        n++;
    } while ((n < 400) && (!(free_(x, y)) || ((fx_abs((x - rx)) + fx_abs((y - ry))) < 8)));
    S.hatX = x;
    S.hatY = y;
}

/* placeStar, games/scarf-trick/game.js:111 */
static void placeStar(void)
{
    int32_t x = 0;
    int32_t y = 0;
    int32_t n = 0;
    do {
        x = con_range(jc, 38);
        y = con_range(jc, 26);
        n++;
    } while ((n < 400) && !(free_(x, y)));
    S.starX = x;
    S.starY = y;
}

/* queueTurn, games/scarf-trick/game.js:131 */
static void queueTurn(int32_t qx, int32_t qy)
{
    int32_t px = ((S.nq > 0) ? TURNS[JSC_N((((int64_t)(S.nq) * 2) - 2), 132)] : S.dx);
    int32_t py = ((S.nq > 0) ? TURNS[JSC_N((((int64_t)(S.nq) * 2) - 1), 132)] : S.dy);
    if ((S.nq < 2) && ((((int64_t)qx * px) + ((int64_t)qy * py)) == 0)) {
        TURNS[JSC_N(((int64_t)(S.nq) * 2), 133)] = (int8_t)(uint8_t)(qx);
        TURNS[JSC_N((((int64_t)(S.nq) * 2) + 1), 133)] = (int8_t)(uint8_t)(qy);
        S.nq++;
    }
}

/* step, games/scarf-trick/game.js:171 */
static void step(void)
{
    if (S.nq > 0) {
        S.dx = TURNS[0];
        S.dy = TURNS[1];
        TURNS[0] = (int8_t)(uint8_t)(TURNS[2]);
        TURNS[1] = (int8_t)(uint8_t)(TURNS[3]);
        S.nq--;
        S.qx = 0;
        S.qy = 0;
    } else if ((S.qx != 0) || (S.qy != 0)) {
        S.dx = S.qx;
        S.dy = S.qy;
        S.qx = 0;
        S.qy = 0;
    }
    int32_t nx = (SX[S.head] + S.dx);
    int32_t ny = (SY[S.head] + S.dy);
    if ((((nx < 0) || (nx >= 38)) || (ny < 0)) || (ny >= 26)) {
        knot();
        return;
    }
    if ((nx == S.hatX) && (ny == S.hatY)) {
        bank();
        return;
    }
    if (S.grow > 0) {
        S.grow--;
    } else {
        int32_t tail = (((S.head - S.len) + 1) & 1023);
        GRID[JSC_N((((int64_t)(SY[tail]) * 38) + SX[tail]), 181)] = (uint8_t)(0);
        S.len--;
    }
    if (GRID[JSC_N((((int64_t)ny * 38) + nx), 184)] != 0) {
        knot();
        return;
    }
    S.head = ((S.head + 1) & 1023);
    SX[S.head] = (uint8_t)(nx);
    SY[S.head] = (uint8_t)(ny);
    GRID[JSC_N((((int64_t)ny * 38) + nx), 186)] = (uint8_t)(1);
    S.len++;
    if ((nx == S.starX) && (ny == S.starY)) {
        eat();
    }
}

/* drawStage, games/scarf-trick/game.js:226 */
static void drawStage(void)
{
    con_clear(jc, 32);
    con_rect(jc, 0, 16, 320, 8, 35);
    con_rect(jc, 0, 232, 320, 8, 35);
    con_rect(jc, 0, 24, 8, 208, 35);
    con_rect(jc, 312, 24, 8, 208, 35);
    for (int32_t x = 4; x < 320; x += 8) {
        con_vline(jc, x, 16, 8, 36);
        con_vline(jc, x, 232, 8, 36);
    }
    for (int32_t y = 28; y < 232; y += 8) {
        con_hline(jc, 0, y, 8, 36);
        con_hline(jc, 312, y, 8, 36);
    }
    con_rect(jc, 8, 24, 304, 208, 33);
    for (int32_t r = 0; r < 26; r += 2) {
        con_rect(jc, 8, JSC_I32((24 + ((int64_t)r * 8))), 304, 8, 34);
    }
    con_text(jc, jsc_fmt("SCORE %d", (int)(S.score)), 8, 4, 39, 1);
    for (int32_t i = 0; i < 3; i++) {
        con_rect(jc, JSC_I32((104 + ((int64_t)i * 8))), 5, 5, 5, ((i < S.lives) ? 43 : 36));
    }
    con_text_c(jc, jsc_fmt("POT %d", (int)(S.pot)), 172, 4, ((S.pot > 0) ? 37 : 44), 1);
    con_text_r(jc, jsc_fmt("BEST %d", (int)(S.best)), 312, 4, 44, 1);
}

/* drawCard, games/scarf-trick/game.js:257 */
static void drawCard(int32_t lines)
{
    con_rect(jc, 36, 72, 248, JSC_I32((26 + ((int64_t)lines * 12))), 32);
    con_frame(jc, 36, 72, 248, JSC_I32((26 + ((int64_t)lines * 12))), 37);
}

/* drawShow, games/scarf-trick/game.js:239 */
static void drawShow(void)
{
    int32_t hx = JSC_N((8 + ((int64_t)(S.hatX) * 8)), 240);
    int32_t hy = JSC_N((24 + ((int64_t)(S.hatY) * 8)), 240);
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.star)), JSC_I32((8 + ((int64_t)(S.starX) * 8))), JSC_I32((24 + ((int64_t)(S.starY) * 8))), 0, NULL);
    if ((S.pot > 0) && ((S.t & 16) != 0)) {
        con_frame(jc, (hx - 3), (hy - 2), 14, 12, 37);
    }
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.hat)), hx, hy, 0, NULL);
    if ((S.mode == 2) && ((S.wait & 4) == 0)) {
        return;
    }
    for (int32_t i = (S.len - 1); i >= 1; i--) {
        int32_t k = ((S.head - i) & 1023);
        con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.silks[(((i - 1) >> 1) % 6)])), JSC_I32((8 + ((int64_t)(SX[k]) * 8))), JSC_I32((24 + ((int64_t)(SY[k]) * 8))), 0, NULL);
    }
    con_blit(jc, (const con_sprite_t *)((&SCARF_TRICK_ASSETS.rabbit)), JSC_I32((8 + ((int64_t)(SX[S.head]) * 8))), JSC_I32((24 + ((int64_t)(SY[S.head]) * 8))), (S.dx < 0), NULL);
    if (S.sparkT > 0) {
        int32_t r = (14 - S.sparkT);
        con_hline(jc, ((S.sparkX - r) - 2), S.sparkY, 3, 37);
        con_hline(jc, (S.sparkX + r), S.sparkY, 3, 37);
        con_vline(jc, S.sparkX, ((S.sparkY - r) - 2), 3, 37);
        con_vline(jc, S.sparkX, (S.sparkY + r), 3, 37);
    }
    if (S.popT > 0) {
        con_text_c(jc, jsc_fmt("+%d", (int)(S.popN)), S.popX, ((S.popY - 12) - ((48 - S.popT) >> 2)), ((((S.popT & 4) != 0) || (S.popT > 16)) ? 37 : 39), 1);
    }
}

/* free, games/scarf-trick/game.js:107 */
static int32_t free_(int32_t x_2, int32_t y_2)
{
    return (((GRID[JSC_N((((int64_t)y_2 * 38) + x_2), 108)] == 0) && !(((x_2 == S.hatX) && (y_2 == S.hatY)))) && !(((x_2 == S.starX) && (y_2 == S.starY))));
}

/* knot, games/scarf-trick/game.js:143 */
static void knot(void)
{
    S.lives--;
    S.pot = 0;
    S.row = 0;
    S.mode = 2;
    S.wait = 70;
    snd_seq(jsc_rows1, 4);
}

/* bank, games/scarf-trick/game.js:156 */
static void bank(void)
{
    int32_t x = S.hatX;
    int32_t y = S.hatY;
    if (S.pot > 0) {
        S.banks++;
        snd_seq(jsc_rows2, 4);
        S.popN = S.pot;
        S.popT = 48;
        S.popX = fx_clamp(JSC_I32(((8 + ((int64_t)x * 8)) + 4)), 28, 292);
        S.popY = fx_clamp(JSC_I32((24 + ((int64_t)y * 8))), 40, 232);
    }
    S.score = (S.score + S.pot);
    scarfAt(x, y);
    placeHat();
}

/* eat, games/scarf-trick/game.js:163 */
static void eat(void)
{
    S.stars++;
    S.row++;
    S.pot = JSC_N((S.pot + ((int64_t)10 * S.row)), 164);
    S.grow = (S.grow + 2);
    S.rate = fx_clamp((8 - (S.stars >> 2)), 3, 8);
    snd_note(0, JSC_I32((520 + ((int64_t)40 * fx_clamp(S.row, 0, 12)))), 5, 130, 1);
    S.sparkT = 12;
    S.sparkX = JSC_N(((8 + ((int64_t)(S.starX) * 8)) + 4), 167);
    S.sparkY = JSC_N(((24 + ((int64_t)(S.starY) * 8)) + 4), 167);
    placeStar();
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
    S = (struct stg_S){ .mode = 0, .t = 0, .score = 0, .pot = 0, .best = 0, .lives = 3, .stars = 0, .row = 0, .banks = 0, .len = 0, .head = 0, .grow = 0, .dx = 1, .dy = 0, .qx = 0, .qy = 0, .nq = 0, .rate = 8, .stepT = 8, .wait = 0, .starX = (-1), .starY = (-1), .hatX = (-1), .hatY = (-1), .popT = 0, .popN = 0, .popX = 0, .popY = 0, .sparkT = 0, .sparkX = 0, .sparkY = 0 };
    memset(SX, 0, sizeof SX);
    memset(SY, 0, sizeof SY);
    memset(GRID, 0, sizeof GRID);
    memset(TURNS, 0, sizeof TURNS);
    memset(DIG, 0, sizeof DIG);
    SAVE = jsc_save_read(jc);
    if ((SAVE[0] != 83) || (SAVE[1] != 84)) {
        SAVE[0] = (uint8_t)(83);
        SAVE[1] = (uint8_t)(84);
        SAVE[2] = (uint8_t)(0);
        SAVE[3] = (uint8_t)(0);
        SAVE[4] = (uint8_t)(0);
        SAVE[5] = (uint8_t)(0);
    }
    S.best = (((SAVE[2] | JSC_SHL(SAVE[3], 8)) | JSC_SHL(SAVE[4], 16)) | JSC_SHL(SAVE[5], 24));
    loadPalette();
    con_seed(jc, (uint32_t)20261201);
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
    memcpy(out, d, 22 * sizeof(int32_t));
    return 22;
}

int scarf_trick_stats(const char *const **names, int32_t *out)
{
    static const char *const N[5] = { "score", "best", "stars", "banks", "lives" };
    out[0] = S.score;
    out[1] = S.best;
    out[2] = S.stars;
    out[3] = S.banks;
    out[4] = S.lives;
    *names = N;
    return 5;
}

const cart_t SCARF_TRICK_CART = {
    .id = "scarf-trick",
    .title = "SCARF TRICK",
    .tagline = "THE RABBIT RUNS, THE SCARF FOLLOWS",
    .blurb = "TIE STARS INTO THE SCARF TO FILL THE POT, THEN DIVE INTO THE HAT TO BANK IT. TOUCH THE CURTAIN OR YOUR OWN SCARF AND THE POT IS GONE.",
    .init = jsc_init,
    .update = jsc_update,
    .draw = jsc_draw,
    .cover = jsc_cover,
    .digest = jsc_digest,
};
