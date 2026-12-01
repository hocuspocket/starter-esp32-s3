#include <string.h>
#include <stdio.h>
#include "shell.h"
#include "snd.h"
#include "tables.h"

/* The shell's own colours sit at the top of the palette, where a cartridge
   is asked to leave them; the menu reloads them on the way home anyway. */
enum {
    S_BG = 240, S_GRID, S_NEON, S_NEON_MID, S_NEON_LO, S_AMBER, S_DIM, S_WHITE,
    S_CARD, S_CARD_SEL, S_EDGE, S_EDGE_SEL, S_STRIP, S_STRIP_SEL, S_PANEL, S_EMPTY
};
static const uint8_t SHELL_PAL[16][3] = {
    {5, 10, 7}, {8, 16, 9}, {140, 255, 209}, {60, 200, 150}, {25, 201, 127}, {255, 216, 102}, {110, 131, 120}, {237, 243, 238},
    {12, 18, 16}, {20, 28, 26}, {36, 48, 42}, {25, 201, 127}, {17, 25, 23}, {30, 44, 38}, {10, 18, 14}, {46, 59, 53},
};

#define BOOT_TICKS 120
#define FADE_TICKS 18
#define BLURB_COLS 48
#define MANUAL_ROWS 20

static const cart_t *SLOT[SHELL_SLOTS];
static int NSLOT;
static shell_load_save_fn LOAD;
static shell_stats_t STATS;
static struct {
    int mode, t, sel, fade, fade_dir, launching, page;
    int idle, auto_slot, auto_after;
    int home_req;             /* a home button outside the ten, e.g. Esc on a keyboard */
    int sleep_ok, sleep_req;  /* the firmware can sleep; Select on the menu asked it to */
    const char *note;         /* one line from the firmware in the menu's corner, or NULL */
    const cart_t *running;
    const char *save_id;      /* whose blob is in c->save; outlives the run so a late write lands */
    int first;                /* the slot in the row's first place */
} S;

/* The menu's palette below the shell's own sixteen: a band per card, see COVERS. */
#define BAND_FIRST 16
#define BAND_SIZE  44                       /* a band per place in the row: five, 16 to 235 */
#define BAND_TOP   240                      /* from here up the colours are the shell's */
static struct { uint8_t rgb[BAND_SIZE][3]; int n; } BAND[SHELL_SHOWN];
static uint8_t LAUNCH_PAL[BAND_TOP * 3];    /* what a cartridge finds below 240 at launch */
/* Each cartridge's cover palette, kept from one menu frame to the next: a cover
   that loads its colours once and then relies on them finds them where it
   left them, as it does in the emulator. In big memory, made at the first cover. */
static uint8_t *COVER_PAL;
static uint8_t COVER_PAL_SET[SHELL_SLOTS];

static void shell_palette(con_t *c)
{
    for (int i = 0; i < 16; i++) con_pal_set(c, 240 + i, SHELL_PAL[i][0], SHELL_PAL[i][1], SHELL_PAL[i][2]);
}

static int installed(void)
{
    int n = 0;
    for (int i = 0; i < SHELL_SLOTS; i++) if (SLOT[i]) n++;
    return n;
}

void shell_init(con_t *c, const cart_t *const *slots, int n, shell_load_save_fn load_save)
{
    memset(SLOT, 0, sizeof SLOT);
    NSLOT = n > SHELL_SLOTS ? SHELL_SLOTS : n;
    for (int i = 0; i < NSLOT; i++) SLOT[i] = slots[i];
    LOAD = load_save;
    memset(&S, 0, sizeof S);
    memset(&STATS, 0, sizeof STATS);
    memset(BAND, 0, sizeof BAND);
    con_pal_defaults(c);
    memcpy(LAUNCH_PAL, c->base, sizeof LAUNCH_PAL);
    shell_palette(c);
    con_pal_fade(c, 256);
}

void shell_autostart(int slot, int after_ticks)
{
    S.auto_slot = slot >= 1 && slot <= SHELL_SLOTS ? slot : 0;
    S.auto_after = after_ticks;
}

void shell_set_stats(const shell_stats_t *st) { STATS = *st; }
const shell_stats_t *shell_stats(void) { return &STATS; }
const cart_t *shell_running(void) { return S.mode == SHELL_GAME ? S.running : NULL; }
const char *shell_save_id(void) { return S.save_id; }
int shell_mode(void) { return S.mode; }
void shell_request_home(void) { S.home_req = 1; }
void shell_set_note(const char *line) { S.note = line; }
void shell_enable_sleep(int on) { S.sleep_ok = on; }
int shell_take_sleep(void) { int r = S.sleep_req; S.sleep_req = 0; return r; }

/* ===== WORDMARK ===== */
/* Shade 1 to 3 per pixel, drawn in three mints so the edges keep the
   softness the shaded bitmap was made for. Skips shade 0. */
static void draw_logo(con_t *c, const uint8_t *bm, int w, int h, int x, int y)
{
    static const uint8_t SHADE[4] = { 0, S_NEON_LO, S_NEON_MID, S_NEON };
    for (int r = 0; r < h; r++) {
        const uint8_t *row = bm + r * w;
        int run = -1, lv = 0;
        for (int col = 0; col <= w; col++) {
            int v = col < w ? row[col] - '0' : 0;
            if (v != lv) {
                if (run >= 0) con_rect(c, x + run, y + r, col - run, 1, SHADE[lv]);
                run = v ? col : -1;
                lv = v;
            }
        }
    }
}

/* ===== BOOT ===== */
static void draw_boot(con_t *c)
{
    con_clear(c, S_BG);
    int k = S.t > 90 ? 118 : (S.t * 118) / 90;
    draw_logo(c, LOGO_L, LOGO_L_W, LOGO_L_H, (CON_W - LOGO_L_W) >> 1, 70);
    con_text_c(c, "QVGA HANDHELD RUNTIME", CON_W >> 1, 102, S_DIM, 1);
    con_rect(c, 100, 128, 120, 6, S_STRIP);
    con_rect(c, 101, 129, k, 4, S_NEON_LO);
    char buf[40];
    if (S.t > 40) con_text_c(c, "SCANNING SLOTS", CON_W >> 1, 146, S_DIM, 1);
    if (S.t > 70) {
        snprintf(buf, sizeof buf, "%d OF %d CARTRIDGES INSTALLED", installed(), SHELL_SLOTS);
        con_text_c(c, buf, CON_W >> 1, 158, S_WHITE, 1);
    }
}

/* ===== COVERS =====
   The five covers are in one frame and so under one palette, but each
   cartridge draws its cover in its own colours, at whatever indices it
   likes. So every card has a band of the palette to itself. A cover is
   drawn with the launch palette under it, as it would find it in the
   emulator, and may load its own; then its pixels are moved into the
   card's band, colour by colour, and the menu's palette is put back. A
   colour is added to a band the first time it is seen, so the palette only
   changes on the frames a cover shows a new colour. */

static int band_index(con_t *c, int card, const uint8_t *rgb, uint8_t *fresh)
{
    int best = 0, best_d = 1 << 30, n = BAND[card].n;
    for (int k = 0; k < n; k++) {
        const uint8_t *q = BAND[card].rgb[k];
        int dr = rgb[0] - q[0], dg = rgb[1] - q[1], db = rgb[2] - q[2];
        int d = (dr < 0 ? -dr : dr) + (dg < 0 ? -dg : dg) + (db < 0 ? -db : db);
        if (d == 0) return BAND_FIRST + card * BAND_SIZE + k;
        if (d < best_d) { best_d = d; best = k; }
    }
    if (n < BAND_SIZE) {
        memcpy(BAND[card].rgb[n], rgb, 3);
        BAND[card].n = n + 1;
        *fresh = 1;
        return BAND_FIRST + card * BAND_SIZE + n;
    }
    return BAND_FIRST + card * BAND_SIZE + best;   /* a full band gives its nearest colour */
}

static void draw_cover(con_t *c, int slot, int card, int x, int y, int w, int h)
{
    static uint8_t base[BAND_TOP * 3];
    static uint16_t pal[BAND_TOP];
    uint8_t map[BAND_TOP], known[BAND_TOP], dirty = c->pal_dirty, fresh = 0;
    int before = BAND[card].n;
    memcpy(base, c->base, sizeof base);
    memcpy(pal, c->pal, sizeof pal);
    if (!COVER_PAL) COVER_PAL = (uint8_t *)con_alloc_big(SHELL_SLOTS * sizeof LAUNCH_PAL);
    uint8_t *mine = COVER_PAL + slot * sizeof LAUNCH_PAL;
    if (!COVER_PAL_SET[slot]) { memcpy(mine, LAUNCH_PAL, sizeof LAUNCH_PAL); COVER_PAL_SET[slot] = 1; }
    memcpy(c->base, mine, sizeof LAUNCH_PAL);
    SLOT[slot]->cover(c, x, y, w, h);
    memcpy(mine, c->base, sizeof LAUNCH_PAL);
    memset(known, 0, sizeof known);
    for (int yy = y < 0 ? 0 : y; yy < y + h && yy < CON_H; yy++) {
        uint8_t *p = c->fb + yy * CON_W;
        for (int xx = x < 0 ? 0 : x; xx < x + w && xx < CON_W; xx++) {
            int idx = p[xx];
            if (idx >= BAND_TOP) continue;
            if (!known[idx]) { map[idx] = (uint8_t)band_index(c, card, &c->base[idx * 3], &fresh); known[idx] = 1; }
            p[xx] = map[idx];
        }
    }
    memcpy(c->base, base, sizeof base);
    memcpy(c->pal, pal, sizeof pal);
    c->pal_dirty = dirty;
    if (fresh)
        for (int k = before; k < BAND[card].n; k++)
            con_pal_set(c, BAND_FIRST + card * BAND_SIZE + k, BAND[card].rgb[k][0], BAND[card].rgb[k][1], BAND[card].rgb[k][2]);
}

/* ===== MENU ===== */
static void draw_card(con_t *c, int i, int place, int x, int y, int w, int h, int selected)
{
    const cart_t *g = SLOT[i];
    char num[4] = { '0', (char)('1' + i), 0, 0 };
    con_rect(c, x, y, w, h, selected ? S_CARD_SEL : S_CARD);
    con_frame(c, x, y, w, h, selected ? S_EDGE_SEL : S_EDGE);
    con_rect(c, x + 6, y + 4, w - 12, 3, selected ? S_STRIP_SEL : S_STRIP);
    if (g) {
        con_clip(c, x + 3, y + 10, w - 6, h - 24);
        if (g->cover) draw_cover(c, i, place, x + 3, y + 10, w - 6, h - 24);
        else con_rect(c, x + 3, y + 10, w - 6, h - 24, S_PANEL);
        con_clip_off(c);
        con_text_c(c, num, x + (w >> 1), y + h - 10, selected ? S_NEON : S_DIM, 1);
    } else {
        con_rect(c, x + 3, y + 10, w - 6, h - 24, S_PANEL);
        for (int yy = y + 14; yy < y + h - 18; yy += 6) con_rect(c, x + 8, yy, w - 16, 1, S_STRIP);
        con_text_c(c, "EMPTY", x + (w >> 1), y + (h >> 1) - 6, S_EMPTY, 1);
        con_text_c(c, num, x + (w >> 1), y + h - 10, S_EMPTY, 1);
    }
}

/* Word wrap for the blurb: the emulator's wrap(), same columns. */
static int wrap_lines(const char *s, int cols, char out[][BLURB_COLS + 1], int max_lines)
{
    int n = 0, len = 0;
    char line[BLURB_COLS + 1] = "";
    const char *p = s;
    while (*p && n < max_lines) {
        const char *w = p;
        while (*p && *p != ' ') p++;
        int wl = (int)(p - w);
        if (len && len + 1 + wl > cols) { strcpy(out[n++], line); len = 0; line[0] = 0; }
        if (n >= max_lines) break;
        if (wl > cols) wl = cols;
        if (len) { line[len++] = ' '; }
        memcpy(line + len, w, (size_t)wl); len += wl; line[len] = 0;
        while (*p == ' ') p++;
    }
    if (len && n < max_lines) strcpy(out[n++], line);
    return n;
}

static void draw_menu(con_t *c)
{
    con_clear(c, S_BG);
    for (int x = 0; x < CON_W; x += 16) con_vline(c, x, 0, CON_H, S_GRID);
    for (int y = 0; y < CON_H; y += 16) con_hline(c, 0, y, CON_W, S_GRID);
    draw_logo(c, LOGO_S, LOGO_S_W, LOGO_S_H, 8, 4);
    con_text_r(c, "SELECT CARTRIDGE", CON_W - 8, 8, S_DIM, 1);
    con_hline(c, 8, 22, CON_W - 16, S_EDGE);

    /* A row of at most SHELL_SHOWN cards, the emulator's: with more slots it
       slides to keep the selection in view, and a small arrow at either edge
       says there are cards beyond it. A slide hands every place a new cover,
       so the bands learn their colours again. */
    const int shown = SHELL_SLOTS < SHELL_SHOWN ? SHELL_SLOTS : SHELL_SHOWN;
    int first = S.first;
    if (S.sel < first) first = S.sel;
    if (S.sel >= first + shown) first = S.sel - shown + 1;
    if (first != S.first) { S.first = first; memset(BAND, 0, sizeof BAND); }
    const int cw = 52, ch = 64, gap = 8, total = shown * cw + (shown - 1) * gap, x0 = (CON_W - total) >> 1;
    for (int k = 0; k < shown; k++) {
        int i = first + k;
        draw_card(c, i, k, x0 + k * (cw + gap), i == S.sel ? 34 : 40, cw, ch, i == S.sel);
    }
    if (first > 0)
        for (int k = 0; k <= 4; k++) con_vline(c, 8 - k, 72 + k, 9 - 2 * k, S_DIM);
    if (first + shown < SHELL_SLOTS)
        for (int k = 0; k <= 4; k++) con_vline(c, CON_W - 8 + k, 72 + k, 9 - 2 * k, S_DIM);
    if (((c->tick / 20) & 1) == 0) {
        int cx = x0 + (S.sel - first) * (cw + gap) + (cw >> 1);
        for (int k = 0; k < 5; k++) con_hline(c, cx - k, 113 + k, 2 * k + 1, S_NEON);
    }
    const cart_t *g = SLOT[S.sel];
    con_rect(c, 8, 128, CON_W - 16, 78, S_PANEL);
    con_hline(c, 8, 128, CON_W - 16, S_EDGE);
    con_hline(c, 8, 205, CON_W - 16, S_EDGE);
    if (S.note) con_text(c, S.note, 8, 207, S_DIM, 1);
    if (g) {
        con_text(c, g->title, 16, 136, S_WHITE, 2);
        con_text(c, g->tagline ? g->tagline : "", 16, 154, S_AMBER, 1);
        char lines[4][BLURB_COLS + 1];
        int n = wrap_lines(g->blurb ? g->blurb : "", BLURB_COLS, lines, 4);
        for (int i = 0; i < n; i++) con_text(c, lines[i], 16, 166 + i * 9, S_DIM, 1);
        if (((c->tick / 24) & 1) == 0) con_text_c(c, "PRESS START", CON_W >> 1, 216, S_WHITE, 2);
        con_text_r(c, "B: HOW TO PLAY", CON_W - 8, 228, S_DIM, 1);
        if (S.auto_slot && S.auto_after) {
            char buf[32];
            int left = (S.auto_after - S.idle + 59) / 60;
            snprintf(buf, sizeof buf, "AUTO START IN %d", left < 0 ? 0 : left);
            con_text(c, buf, 8, 228, S_DIM, 1);
        } else if (S.sleep_ok) con_text(c, "SELECT: SLEEP", 8, 228, S_DIM, 1);
    } else {
        char buf[64];
        con_text(c, "EMPTY SLOT", 16, 136, S_EMPTY, 2);
        snprintf(buf, sizeof buf, "SLOT 0%d IS RESERVED FOR A FUTURE CARTRIDGE", S.sel + 1);
        con_text(c, buf, 16, 168, S_DIM, 1);
        con_text(c, "ONE MORE GAME IS ON THE WAY", 16, 178, S_DIM, 1);
    }
}

/* ===== HOW TO PLAY ===== */
static void draw_manual(con_t *c)
{
    const cart_t *g = SLOT[S.sel];
    con_clear(c, S_BG);
    con_text(c, g ? g->title : "", 8, 6, S_WHITE, 2);
    con_text_r(c, "HOW TO PLAY", CON_W - 8, 10, S_AMBER, 1);
    con_hline(c, 8, 24, CON_W - 16, S_EDGE);
    int n = g ? g->manual_n : 0, first = S.page * MANUAL_ROWS;
    for (int i = 0; i < MANUAL_ROWS && first + i < n; i++) {
        const char *ln = g->manual[first + i];
        if (ln[0] == '*') con_text(c, ln + 1, 8, 30 + i * 9, S_NEON, 1);
        else con_text(c, ln, 8, 30 + i * 9, S_DIM, 1);
    }
    con_hline(c, 8, 214, CON_W - 16, S_EDGE);
    if (n > MANUAL_ROWS) {
        char buf[40];
        snprintf(buf, sizeof buf, "PAGE %d OF %d", S.page + 1, (n + MANUAL_ROWS - 1) / MANUAL_ROWS);
        con_text(c, buf, 8, 222, S_DIM, 1);
        con_text_c(c, "UP DOWN TURN THE PAGE", CON_W >> 1, 222, S_DIM, 1);
    }
    con_text_r(c, "B: BACK", CON_W - 8, 222, S_DIM, 1);
}

/* ===== FLOW ===== */
static void launch(con_t *c, int i)
{
    const cart_t *g = SLOT[i];
    (void)c;
    if (!g) return;
    S.launching = i;
    S.fade = FADE_TICKS;
    S.fade_dir = -1;
    snd_music_stop(FADE_TICKS);         /* the menu's music goes down with the picture */
}

static void start_cart(con_t *c)
{
    const cart_t *g = SLOT[S.launching];
    S.running = g;
    S.mode = SHELL_GAME;
    S.t = 0;
    con_clip_off(c);
    memset(c->save, 0, sizeof c->save);
    S.save_id = g->id;
    if (LOAD) LOAD(g->id, c->save);
    c->save_dirty = 0;
    c->tick = 0;
    con_pal_defaults(c);
    memset(c->press, 0, sizeof c->press);
    snd_reset();
    if (g->init) g->init(c);
    /* A cartridge draws its first frame on the next loop; the fade back
       reveals it over FADE_TICKS. */
    S.fade = FADE_TICKS;
    S.fade_dir = 1;
}

static void go_home(con_t *c)
{
    S.running = NULL;
    S.mode = SHELL_MENU;
    S.t = 0;
    con_clip_off(c);
    memset(BAND, 0, sizeof BAND);       /* the cartridge had the palette; the covers claim their bands again */
    shell_palette(c);
    con_pal_fade(c, 256);
    S.fade = 0;
    memset(c->press, 0, sizeof c->press);
    snd_reset();
    snd_music("menu");
}

void shell_update(con_t *c)
{
    /* The tick is the shell's: a cartridge reads it and never writes it. In
       the shell's own modes it counts at the top; in a cartridge it counts
       after the update, the way the shim does, so update N sees N - 1 and
       draw N sees N, and it restarts at zero when a cartridge starts. */
    if (S.mode != SHELL_GAME) c->tick++;
    int home = S.home_req;
    S.home_req = 0;
    if (S.fade) {
        S.fade--;
        con_pal_fade(c, S.fade_dir < 0 ? (S.fade * 256) / FADE_TICKS : 256 - (S.fade * 256) / FADE_TICKS);
        if (S.fade == 0 && S.fade_dir < 0) start_cart(c);
        if (S.fade == 0 && S.fade_dir > 0) con_pal_fade(c, 256);
        /* Presses made during a fade are dropped, as the emulator drops
           them, and a cartridge does not update until the fade in is over;
           it draws, so the fade reveals its first frame. */
        for (int b = 0; b < BTN_COUNT; b++) con_take(c, b);
        if (S.mode != SHELL_GAME) snd_tick();    /* the menu's music fades with the picture */
        return;
    }
    switch (S.mode) {
    case SHELL_BOOT:
        S.t++;
        if (S.t > BOOT_TICKS) {
            /* Three rising notes as the menu appears: the console is on,
               and so is its speaker. */
            static const snd_row_t JINGLE[] = { { 0, 0, 523, 5, 150, 1 }, { 5, 0, 659, 5, 150, 1 }, { 5, 0, 784, 9, 150, 1 } };
            snd_seq(JINGLE, 3);
            snd_music("menu");
            S.mode = SHELL_MENU; S.t = 0;
        }
        for (int b = 0; b < BTN_COUNT; b++) con_take(c, b);
        break;
    case SHELL_MENU:
        if (c->held) S.idle = 0; else S.idle++;
        if (S.auto_slot && S.auto_after && S.idle == S.auto_after && SLOT[S.auto_slot - 1]) {
            S.sel = S.auto_slot - 1;
            launch(c, S.sel);
            break;
        }
        if (con_take(c, BTN_LEFT)) S.sel = (S.sel + SHELL_SLOTS - 1) % SHELL_SLOTS;
        if (con_take(c, BTN_RIGHT)) S.sel = (S.sel + 1) % SHELL_SLOTS;
        if (con_take(c, BTN_B) && SLOT[S.sel]) { S.mode = SHELL_MANUAL; S.page = 0; }
        if (con_take(c, BTN_START) || con_take(c, BTN_A)) launch(c, S.sel);
        if (con_take(c, BTN_SELECT) && S.sleep_ok) S.sleep_req = 1;
        con_take(c, BTN_C); con_take(c, BTN_D); con_take(c, BTN_UP); con_take(c, BTN_DOWN);
        break;
    case SHELL_MANUAL: {
        const cart_t *g = SLOT[S.sel];
        int pages = g ? (g->manual_n + MANUAL_ROWS - 1) / MANUAL_ROWS : 1;
        if (con_take(c, BTN_DOWN) && S.page + 1 < pages) S.page++;
        if (con_take(c, BTN_UP) && S.page > 0) S.page--;
        if (con_take(c, BTN_B) || con_take(c, BTN_A) || con_take(c, BTN_START) || home) S.mode = SHELL_MENU;
        con_take(c, BTN_C); con_take(c, BTN_D); con_take(c, BTN_SELECT); con_take(c, BTN_LEFT); con_take(c, BTN_RIGHT);
        break;
    }
    case SHELL_GAME:
        /* Start and Select together is the home chord; the cartridge never
           sees the tick it lands on. */
        if (home || ((c->held & BTN_BIT(BTN_START)) && (c->held & BTN_BIT(BTN_SELECT)))) { go_home(c); break; }
        if (S.running && S.running->update) S.running->update(c);
        c->tick++;
        snd_tick();
        return;
    }
    snd_tick();     /* the shell's own modes: the schedule runs for the jingle */
}

void shell_draw(con_t *c)
{
    switch (S.mode) {
    case SHELL_BOOT: draw_boot(c); break;
    case SHELL_MENU: draw_menu(c); break;
    case SHELL_MANUAL: draw_manual(c); break;
    case SHELL_GAME: if (S.running && S.running->draw) S.running->draw(c); break;
    }
}
