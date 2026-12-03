/* The board and host share this parser, clock, input feed and hash roll.
   Made with GPT-6 in Codex. Protocol: docs/CONSOLE-SPEC.md. */
#include "tape.h"
#if CONFIG_HOCUS_TAPE
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "shell.h"
#include "snd.h"

static con_t *C;
static const cart_t *const *SLOTS;
static const cart_t *GAME;
static int NSLOTS, active, muted_before, length, overflow, reading;
static uint32_t count, sample, every, pix_roll, state_roll;
static char line[240], query[128];
static tape_emit_fn emit;
static tape_shot_fn shot;

static uint32_t step(uint32_t h, uint32_t v)
{
    for (int k = 0; k < 4; k++) { h ^= (v >> (8 * k)) & 255u; h *= 0x01000193u; }
    return h;
}
static uint32_t frame_hash(void)
{
    uint32_t h = 0x811c9dc5u;
    for (int i = 0; i < CON_PIXELS; i++) { h ^= C->fb[i]; h *= 0x01000193u; }
    return h;
}
static int number(const char *s, int base, uint32_t *out)
{
    if (!s || !*s) return 0;
    for (const char *p = s; *p; p++) {
        if ((*p < '0' || *p > '9') &&
            !(base == 16 && ((*p >= 'a' && *p <= 'f') || (*p >= 'A' && *p <= 'F')))) return 0;
    }
    char *end;
    errno = 0;
    unsigned long v = strtoul(s, &end, base);
    if (errno || *end || v > UINT32_MAX) return 0;
    *out = (uint32_t)v;
    return 1;
}
static void reset(void)
{
    uint8_t *fb = C->fb;
    if (!active) muted_before = snd_muted();
    active = 1;
    GAME = NULL;
    con_init(C, fb);
    memset(fb, 0, CON_PIXELS);
    snd_reset();
    snd_set_muted(1);
    count = 0;
    pix_roll = state_roll = 0x811c9dc5u;
}
static void command(void)
{
    char *arg[7];
    int n = 0;
    char *p = strtok(line, " ");
    while (p && n < 7) { arg[n++] = p; p = strtok(NULL, " "); }
    char reply[160];
    uint32_t seq, value;
    if (n == 1 && !strcmp(arg[0], "hello")) { emit("TAPE READY 1"); return; }
    if (n == 5 && !strcmp(arg[0], "begin")) {
        uint32_t s, e;
        const cart_t *g = NULL;
        for (int i = 0; i < NSLOTS; i++)
            if (SLOTS[i] && !strcmp(arg[1], SLOTS[i]->id)) g = SLOTS[i];
        if (!g || !g->digest) { emit("TAPE ERR game"); return; }
        if (!number(arg[2], 10, &s) || !s || !number(arg[3], 10, &e) || e > 1 || strlen(arg[4]) >= sizeof query) {
            emit("TAPE ERR begin"); return;
        }
        strcpy(query, strcmp(arg[4], "-") ? arg[4] : "");
        reset();
        GAME = g; sample = s; every = e;
        con_dev_set(query);
        GAME->init(C);
        GAME->draw(C);                  /* title, excluded from the roll */
        snprintf(reply, sizeof reply, "TAPE BEGIN %s 0", GAME->id);
        emit(reply);
        return;
    }
    if (n == 1 && !strcmp(arg[0], "menu")) {
        reset();
        con_dev_set(NULL);
        shell_init(C, SLOTS, NSLOTS, NULL);
        /* A fixed post-boot frame. No keyboard note, sleep hint or battery overlay. */
        for (int i = 0; i < 141; i++) { con_input_sample(C, 0); shell_update(C); }
        shell_draw(C);
        emit("TAPE MENU 141");
        return;
    }
    if (n == 3 && !strcmp(arg[0], "tick")) {
        if (!active || !GAME) { emit("TAPE ERR inactive"); return; }
        if (!number(arg[1], 10, &seq) || seq != count || count == UINT32_MAX ||
            !number(arg[2], 16, &value) || (value & ~0x03ff03ffu)) { emit("TAPE ERR tick"); return; }
        con_input_feed(C, value & 1023u, (value >> 16) & 1023u);
        GAME->update(C);
        C->tick++;
        snd_tick();
        if (every || count % sample == 0) {
            GAME->draw(C);
            pix_roll = step(pix_roll, frame_hash());
        }
        int32_t dig[256];
        int used = GAME->digest(C, dig);
        uint32_t h = 0x811c9dc5u;
        for (int i = 0; i < used; i++) h = step(h, (uint32_t)dig[i]);
        state_roll = step(state_roll, step(h, C->rng));
        count++;
        snprintf(reply, sizeof reply, "TAPE ACK %u", (unsigned)count);
        emit(reply);
        return;
    }
    if (n == 2 && !strcmp(arg[0], "hash")) {
        if (!active || !GAME || !number(arg[1], 10, &seq) || seq != count) { emit("TAPE ERR hash"); return; }
        snprintf(reply, sizeof reply, "TAPE HASH %u %u %u %u", (unsigned)count,
                 (unsigned)frame_hash(), (unsigned)pix_roll, (unsigned)state_roll);
        emit(reply);
        return;
    }
    if (n == 1 && !strcmp(arg[0], "shot") && active) {
        shot(); emit("TAPE SHOT"); return;
    }
    if (n == 1 && !strcmp(arg[0], "end")) {
        if (active) {
            C->save_dirty = 0;
            con_dev_set(NULL);
            snd_reset(); snd_set_muted(muted_before);
        }
        active = 0; GAME = NULL;
        emit("TAPE END"); return;
    }
    emit("TAPE ERR command");
}
void tape_init(con_t *c, const cart_t *const *slots, int n, tape_emit_fn out, tape_shot_fn picture)
{
    C = c; SLOTS = slots; NSLOTS = n; emit = out; shot = picture;
    active = reading = length = overflow = 0; GAME = NULL;
}
int tape_active(void) { return active; }
int tape_byte(char ch)
{
    if (!reading) {
        if (ch == '@') { reading = 1; length = overflow = 0; }
        return 0;
    }
    if (ch == '\n' || ch == '\r') {
        reading = 0;
        line[length] = 0;
        if (overflow) emit("TAPE ERR line"); else command();
        return 1;
    }
    if ((unsigned char)ch < 32 || (unsigned char)ch > 126 || length >= (int)sizeof line - 1) overflow = 1;
    else if (!overflow) line[length++] = ch;
    return 0;
}
#endif
