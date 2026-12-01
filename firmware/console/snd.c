/* The chip synth and its schedule. See snd.h.

   Two sides, two tasks. The cartridge side (snd_note, snd_seq, snd_engine,
   snd_silence, snd_tick, snd_reset) only ever writes commands into a ring;
   the mixer side (snd_mix) only ever reads them. One writer and one reader
   on a ring with a head and a tail need no lock, and a full ring drops the
   command, which is what happens on the host where nothing mixes. */
#include <string.h>
#include "snd.h"

/* ===== COMMAND RING ===== */
enum { OP_NOTE, OP_ENGINE, OP_SILENCE, OP_RESET };
typedef struct { uint8_t op, ch; int16_t a, b, c, d; } cmd_t;
#define RING 64                               /* a power of two */
static cmd_t ring[RING];
static volatile uint32_t ring_head, ring_tail;   /* head: writer, tail: reader */

static void push(int op, int ch, int a, int b, int c, int d)
{
    uint32_t h = ring_head;
    if (h - ring_tail >= RING) return;
    cmd_t *m = &ring[h & (RING - 1)];
    m->op = (uint8_t)op; m->ch = (uint8_t)(ch & 3);
    m->a = (int16_t)a; m->b = (int16_t)b; m->c = (int16_t)c; m->d = (int16_t)d;
    ring_head = h + 1;
}

/* ===== SCHEDULE (cartridge side) ===== */
typedef struct { uint32_t at; int16_t ch, freq, len, vol, env; } sched_t;
static sched_t sched[SND_SCHED_MAX];
static int sched_n;
static uint32_t tick;
static volatile int muted;

/* A cartridge may silence a channel every tick it is not using it; only the
   first of a run goes into the ring. */
static uint8_t silenced[SND_CHANNELS];

static int clamp16(int v) { return v < -32768 ? -32768 : (v > 32767 ? 32767 : v); }

void snd_note(int ch, int freq, int len_ticks, int vol, int env)
{
    if (freq <= 0) return;
    silenced[ch & 3] = 0;
    push(OP_NOTE, ch, clamp16(freq), clamp16(len_ticks < 1 ? 1 : len_ticks), vol, env);
}

void snd_seq(const snd_row_t *rows, int n)
{
    uint32_t at = tick;
    for (int i = 0; i < n; i++) {
        at += (uint32_t)(int32_t)rows[i].dt;
        if (sched_n >= SND_SCHED_MAX) return;
        sched_t *s = &sched[sched_n++];
        s->at = at; s->ch = rows[i].ch; s->freq = rows[i].freq;
        s->len = rows[i].len; s->vol = rows[i].vol; s->env = rows[i].env;
    }
}

void snd_engine(int ch, int freq, int vol, int duty)
{
    if (freq <= 0) { snd_silence(ch); return; }
    silenced[ch & 3] = 0;
    push(OP_ENGINE, ch, clamp16(freq), vol, duty & 3, 0);
}

void snd_silence(int ch)
{
    if (silenced[ch & 3]) return;
    silenced[ch & 3] = 1;
    push(OP_SILENCE, ch, 0, 0, 0, 0);
}

/* ===== THE STREAM CHANNEL (cartridge side) =====
   The shim's music element as a few numbers: whether a track is wanted,
   whether it is paused, and a level that walks to its target a step a tick.
   The mixer is told only two things, whether the stream runs and at what
   level. */
#define MUS_VOL 154                           /* the shim's 0.6 of full scale, in 256ths */
static const snd_stream_t *stream;
static struct { int wanted, paused, level, target, step; char name[48], next[48]; } mus;
static volatile int mus_run, mus_level;

void snd_stream_set(const snd_stream_t *s) { stream = s; }

static void mus_publish(void)
{
    mus_level = mus.level;
    mus_run = !mus.paused && (mus.wanted || mus.level > 0);
}

static void mus_open(const char *name)
{
    strncpy(mus.name, name, sizeof mus.name - 1);
    mus.name[sizeof mus.name - 1] = 0;
    mus.next[0] = 0;
    if (stream && stream->open) stream->open(mus.name);
    mus.target = 256; mus.step = 9;               /* in over about half a second */
}

void snd_music(const char *path)
{
    if (!path || !*path) return;
    mus.paused = 0;
    if (strncmp(mus.name, path, sizeof mus.name - 1) == 0) {
        /* The track that is playing, or was: carry on with it. */
        mus.next[0] = 0;
        mus.wanted = 1;
        mus.target = 256; mus.step = 9;
    } else if (mus.level > 0 && mus.name[0]) {
        /* Another track while one is sounding: the old one goes down first
           (at the pace of a stop just asked for, or in a sixth of a second),
           then the new one comes up. Two streams at once is a thing the
           console does not have. */
        strncpy(mus.next, path, sizeof mus.next - 1);
        mus.next[sizeof mus.next - 1] = 0;
        if (mus.wanted || mus.target != 0) mus.step = 26;
        mus.wanted = 1;
        mus.target = 0;
    } else {
        mus.wanted = 1;
        mus_open(path);
    }
    mus_publish();
}

void snd_music_stop(int fade_ticks)
{
    mus.wanted = 0;
    mus.next[0] = 0;
    mus.target = 0;
    mus.step = fade_ticks > 0 ? (256 + fade_ticks - 1) / fade_ticks : 256;
    mus_publish();
}

void snd_music_pause(void) { mus.paused = 1; mus_publish(); }
void snd_music_resume(void) { mus.paused = 0; mus_publish(); }

static void music_tick(void)
{
    if (mus.level != mus.target) {
        if (mus.level < mus.target) { mus.level += mus.step; if (mus.level > mus.target) mus.level = mus.target; }
        else { mus.level -= mus.step; if (mus.level < mus.target) mus.level = mus.target; }
        if (mus.level == 0) {
            if (mus.next[0]) {                    /* the old track is down: the next one starts */
                char next[sizeof mus.next];
                memcpy(next, mus.next, sizeof next);
                mus_open(next);
            } else if (stream && stream->rewind) {
                /* Faded right out: the track goes back to its start, as the
                   shim winds its element back. */
                stream->rewind();
            }
        }
    }
    mus_publish();
}

void snd_set_muted(int m) { muted = m ? 1 : 0; }
int  snd_muted(void) { return muted; }

void snd_tick(void)
{
    tick++;
    /* In the order they were scheduled, as the shim drains its list. */
    int w = 0;
    for (int i = 0; i < sched_n; i++) {
        sched_t *s = &sched[i];
        if ((int32_t)(s->at - tick) <= 0) snd_note(s->ch, s->freq, s->len, s->vol, s->env);
        else sched[w++] = *s;
    }
    sched_n = w;
    music_tick();
}

void snd_reset(void)
{
    sched_n = 0;
    tick = 0;
    memset(silenced, 0, sizeof silenced);
    push(OP_RESET, 0, 0, 0, 0, 0);
    /* The music stops at once and forgets its track, as the shim's does
       when a cartridge is torn down. */
    memset(&mus, 0, sizeof mus);
    mus_publish();
    if (stream && stream->open) stream->open(NULL);
}

/* ===== MIXER (audio task side) ===== */
enum { V_OFF, V_NOTE, V_SUSTAIN, V_RELEASE };
typedef struct {
    int mode, env;
    uint32_t phase, step;        /* 32-bit phase, step per sample */
    uint32_t width;              /* pulse: phase below this is high */
    int32_t gain;                /* Q15, what the last sample was scaled by */
    int32_t peak, target;        /* Q15 */
    uint32_t pos, dur;           /* samples */
    uint32_t lfsr, nacc, nstep;  /* noise: generator, 16.16 accumulator and step */
    int32_t nval;
} voice_t;
static voice_t voice[SND_CHANNELS];

#define SUB 32                                /* samples per gain step */
#define EXP_N 64
static uint16_t exp_tab[EXP_N + 1];           /* exp(-8 * i / 64) in Q15 */
static int exp_ready;

static void exp_init(void)
{
    uint32_t v = 32768;
    for (int i = 0; i <= EXP_N; i++) { exp_tab[i] = (uint16_t)(v > 32767 ? 32767 : v); v = (v * 28918u) >> 15; }
    exp_ready = 1;
}

/* exp(-x) in Q15 for x in Q8 nepers, 0 past the table. */
static int32_t exp_neg(uint32_t x_q8)
{
    uint32_t idx = x_q8 >> 5;                 /* 8 nepers over 64 entries: 32 Q8 units an entry */
    if (idx >= EXP_N) return 0;
    uint32_t f = x_q8 & 31;
    return (int32_t)((exp_tab[idx] * (32 - f) + exp_tab[idx + 1] * f) >> 5);
}

/* The shim's level(): vol 0..255 to a peak of 0.17 of full scale. */
static int32_t level(int vol)
{
    if (vol < 0) vol = 0;
    if (vol > 255) vol = 255;
    return (vol * 5571) >> 8;                 /* 255 -> 0.17 * 32767 */
}

static void set_pitch(voice_t *v, int ch, int freq)
{
    if (ch == 3) {
        /* The shim plays a second of white noise at freq / 440 of its rate,
           between a twentieth and four times. At 22.05 kHz that is two new
           values a sample at rate 1. */
        uint32_t r = ((uint32_t)freq << 16) / 440;
        if (r < 3277) r = 3277;
        if (r > (4u << 16)) r = 4u << 16;
        v->nstep = r * 2;
    } else {
        v->step = (uint32_t)(((uint64_t)freq << 32) / SND_RATE);
    }
}

static void apply(const cmd_t *m)
{
    static const uint32_t WIDTH[4] = { 32u << 24, 64u << 24, 128u << 24, 192u << 24 };
    voice_t *v = &voice[m->ch];
    switch (m->op) {
    case OP_NOTE:
        v->mode = V_NOTE; v->env = m->d;
        v->width = WIDTH[2];
        set_pitch(v, m->ch, m->a);
        v->peak = level(m->c);
        v->pos = 0;
        v->dur = (uint32_t)m->b * SND_RATE / 60;
        if (v->dur < SUB) v->dur = SUB;
        break;
    case OP_ENGINE:
        if (v->mode != V_SUSTAIN) { v->mode = V_SUSTAIN; v->gain = 0; }
        v->width = WIDTH[m->c & 3];
        set_pitch(v, m->ch, m->a);
        v->target = level(m->b);
        break;
    case OP_SILENCE:
        if (v->mode != V_OFF) v->mode = V_RELEASE;
        break;
    case OP_RESET:
        for (int i = 0; i < SND_CHANNELS; i++) if (voice[i].mode != V_OFF) voice[i].mode = V_RELEASE;
        break;
    }
}

/* The gain a note has reached pos samples in: a 4 ms attack, then the shape
   the shim schedules on its gain node. */
static int32_t note_gain(const voice_t *v)
{
    const uint32_t attack = SND_RATE * 4 / 1000, tail = SND_RATE * 12 / 1000;
    uint32_t p = v->pos, d = v->dur;
    if (p >= d) return 0;
    if (p < attack) return (int32_t)((int64_t)v->peak * p / attack);
    if (v->env == 1) {
        /* peak down to nothing across the note: about 7.4 nepers */
        return (int32_t)(((int64_t)v->peak * exp_neg((uint32_t)((uint64_t)1894 * p / d))) >> 15);
    }
    if (v->env == 2) {
        /* to three tenths of the peak in the first quarter, then away */
        uint32_t q = d / 4;
        if (q == 0) q = 1;
        if (p < q) return (int32_t)(((int64_t)v->peak * exp_neg((uint32_t)((uint64_t)308 * p / q))) >> 15);
        return (int32_t)(((int64_t)v->peak * 9830 >> 15) * exp_neg((uint32_t)((uint64_t)1587 * (p - q) / (d - q))) >> 15);
    }
    /* flat, with the last 12 ms let go */
    if (d > tail + attack && p >= d - tail) return (int32_t)((int64_t)v->peak * (d - p) / tail);
    return v->peak;
}

static void render(voice_t *v, int ch, int32_t *acc, int n, int32_t g0, int32_t g1)
{
    int32_t g = g0 << 8, dg = ((g1 - g0) << 8) / n;
    for (int i = 0; i < n; i++, g += dg) {
        int32_t s;
        if (ch == 3) {
            v->nacc += v->nstep;
            while (v->nacc >= 65536u) {
                uint32_t x = v->lfsr;
                x ^= x << 13; x ^= x >> 17; x ^= x << 5;
                v->lfsr = x;
                v->nval = (int32_t)((x >> 8) & 0xFFFF) - 32768;
                v->nacc -= 65536u;
            }
            s = v->nval;
        } else if (ch == 2) {
            uint32_t p = v->phase >> 16;
            s = p < 32768u ? (int32_t)(p * 2) - 32768 : (int32_t)((65535u - p) * 2) - 32768;
            v->phase += v->step;
        } else {
            s = v->phase < v->width ? 32767 : -32767;
            v->phase += v->step;
        }
        acc[i] += (s * (g >> 8)) >> 15;
    }
}

void snd_mix(int16_t *out, int n)
{
    static int32_t acc[SUB];
    if (!exp_ready) {
        exp_init();
        for (int i = 0; i < SND_CHANNELS; i++) voice[i].lfsr = 0x1234567u + (uint32_t)i;
    }
    while (ring_tail != ring_head) { apply(&ring[ring_tail & (RING - 1)]); ring_tail++; }
    while (n > 0) {
        int m = n < SUB ? n : SUB;
        memset(acc, 0, sizeof acc);
        for (int ch = 0; ch < SND_CHANNELS; ch++) {
            voice_t *v = &voice[ch];
            int32_t g0 = v->gain, g1 = 0;
            if (v->mode == V_OFF) continue;
            if (v->mode == V_NOTE) {
                v->pos += (uint32_t)m;
                g1 = note_gain(v);
                if (v->pos >= v->dur) v->mode = V_OFF;
            } else if (v->mode == V_SUSTAIN) {
                /* the shim's 20 ms approach to the target */
                g1 = g0 + (((v->target - g0) * 5) >> 6);
                if (g1 == g0 && g0 != v->target) g1 = v->target;
            } else {
                g1 = g0 >> 1;                 /* release: gone in a few milliseconds */
                if (g1 < 16) { g1 = 0; v->mode = V_OFF; }
            }
            render(v, ch, acc, m, g0, g1);
            v->gain = g1;
        }
        int mute = muted;
        /* The stream under the chip channels, its level eased a little at a
           time so a fade has no steps in it. A muted or paused stream is
           not read, so it holds its place. */
        {
            static int16_t mbuf[SUB];
            static int32_t mgain;                 /* 0..MUS_VOL, in 256ths */
            int run = mus_run && !mute && stream && stream->read;
            int32_t want = run ? (mus_level * MUS_VOL) >> 8 : 0;
            if (run) {
                int got = stream->read(mbuf, m);
                for (int i = 0; i < got; i++) {
                    if (mgain < want) mgain++; else if (mgain > want) mgain--;
                    acc[i] += (mbuf[i] * mgain) >> 8;
                }
            } else mgain = 0;
        }
        for (int i = 0; i < m; i++) {
            int32_t s = mute ? 0 : acc[i];
            *out++ = (int16_t)(s < -32768 ? -32768 : (s > 32767 ? 32767 : s));
        }
        n -= m;
    }
}
