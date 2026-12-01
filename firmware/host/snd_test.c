/* Checks console/snd.c's mixer by rendering what a cartridge would ask for
   and measuring it: pitch from zero crossings, level from the peak, and
   that a note ends in silence.

     make -C firmware/host snd-test */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "snd.h"

#define SEC SND_RATE
static int16_t buf[SEC * 2];

static int crossings(const int16_t *s, int n)
{
    int c = 0;
    for (int i = 1; i < n; i++) if ((s[i - 1] < 0) != (s[i] < 0)) c++;
    return c;
}
static int peak(const int16_t *s, int n)
{
    int p = 0;
    for (int i = 0; i < n; i++) { int v = abs(s[i]); if (v > p) p = v; }
    return p;
}
static int check(const char *what, int got, int lo, int hi)
{
    int ok = got >= lo && got <= hi;
    printf("%s %s: %d (want %d to %d)\n", ok ? "ok  " : "FAIL", what, got, lo, hi);
    return !ok;
}

static char opened[64];
static int opens, rewinds, reads;
static void fake_open(const char *name) { opens += name != NULL; snprintf(opened, sizeof opened, "%s", name ? name : ""); }
static void fake_rewind(void) { rewinds++; }
static int fake_read(int16_t *out, int n) { reads++; for (int i = 0; i < n; i++) out[i] = 10000; return n; }
static const snd_stream_t FAKE = { fake_open, fake_rewind, fake_read };

int main(void)
{
    int bad = 0;
    snd_reset();
    snd_mix(buf, 256);

    /* A flat half second of A4 on a pulse channel at full volume. */
    snd_note(0, 440, 30, 255, 0);
    snd_mix(buf, SEC);
    bad |= check("pulse 440 Hz, crossings in its half second", crossings(buf, SEC / 2), 2 * 220 - 4, 2 * 220 + 4);
    bad |= check("pulse peak, 0.17 of full scale", peak(buf, SEC / 2), 5300, 5700);
    bad |= check("silence after the note", peak(buf + SEC * 3 / 4, SEC / 4), 0, 0);

    /* The triangle, decaying. */
    snd_note(2, 220, 60, 255, 1);
    snd_mix(buf, SEC * 2);
    bad |= check("triangle 220 Hz, crossings in its first quarter second", crossings(buf, SEC / 4), 2 * 55 - 3, 2 * 55 + 3);
    bad |= check("decay: the last tenth is quieter than a twentieth of the first", peak(buf + SEC - SEC / 10, SEC / 10) * 20 < peak(buf, SEC / 10), 1, 1);
    bad |= check("silence after it", peak(buf + SEC + SEC / 10, SEC / 2), 0, 0);

    /* Noise makes noise and stops. */
    snd_note(3, 440, 6, 200, 1);
    snd_mix(buf, SEC / 2);
    bad |= check("noise is heard", peak(buf, SEC / 10) > 500, 1, 1);
    bad |= check("and ends", peak(buf + SEC / 4, SEC / 4), 0, 0);

    /* The engine voice holds until silenced, and a new pitch is taken. */
    snd_engine(1, 100, 180, 2);
    snd_mix(buf, SEC);
    bad |= check("engine 100 Hz in its second half second", crossings(buf + SEC / 2, SEC / 2), 2 * 50 - 3, 2 * 50 + 3);
    snd_engine(1, 200, 180, 2);
    snd_mix(buf, SEC);
    bad |= check("engine retuned to 200 Hz", crossings(buf + SEC / 2, SEC / 2), 2 * 100 - 3, 2 * 100 + 3);
    snd_silence(1);
    snd_mix(buf, SEC);
    bad |= check("engine silenced", peak(buf + SEC / 2, SEC / 2), 0, 0);

    /* A sequence plays on the ticks it names. The shim fires a row when the
       tick has reached it, counting after the update that scheduled it, so
       rows 10 ticks apart sound at ticks 0, 9 and 19 from the call. */
    static const snd_row_t ROWS[] = { { 0, 0, 500, 4, 200, 0 }, { 10, 0, 1000, 4, 200, 0 }, { 10, 0, 2000, 4, 200, 0 } };
    snd_seq(ROWS, 3);
    for (int t = 0; t < 30; t++) { snd_tick(); snd_mix(buf + t * (SEC / 60), SEC / 60); }
    int per = SEC / 60;
    bad |= check("sequence: first note, 500 Hz for 4 ticks", crossings(buf, 4 * per), 62, 70);
    bad |= check("sequence: second at tick 9, 1000 Hz", crossings(buf + 9 * per, 4 * per), 126, 140);
    bad |= check("sequence: third at tick 19, 2000 Hz", crossings(buf + 19 * per, 4 * per), 255, 275);
    bad |= check("sequence: quiet between notes", peak(buf + 5 * per, 3 * per), 0, 0);

    /* Mute. */
    snd_set_muted(1);
    snd_note(0, 440, 30, 255, 0);
    snd_mix(buf, SEC / 4);
    bad |= check("muted", peak(buf, SEC / 4), 0, 0);
    snd_set_muted(0);

    /* The stream channel, with a source that hands out a constant and
       notes what it is asked. */
    snd_reset();
    snd_stream_set(&FAKE);
    opens = rewinds = reads = 0;
    snd_music("audio/theme.mp3");
    bad |= check("music: the track is opened at once", opens == 1 && !strcmp(opened, "audio/theme.mp3"), 1, 1);
    for (int t = 0; t < 40; t++) { snd_tick(); snd_mix(buf, SEC / 60); }
    bad |= check("music: at full level it is 0.6 of the source", peak(buf, SEC / 60), 5900, 6100);
    snd_music("audio/stage.mp3");
    bad |= check("music: another track is not opened while the first still sounds", opens, 1, 1);
    int switched = -1;
    for (int t = 0; t < 30; t++) { snd_tick(); snd_mix(buf, SEC / 60); if (switched < 0 && opens == 2) switched = t; }
    bad |= check("music: it is opened once the first has faded, ticks later", switched, 6, 14);
    bad |= check("music: and it is the one asked for", !strcmp(opened, "audio/stage.mp3"), 1, 1);
    for (int t = 0; t < 40; t++) { snd_tick(); snd_mix(buf, SEC / 60); }
    bad |= check("music: the second track comes up to level", peak(buf, SEC / 60), 5900, 6100);
    snd_music_pause();
    snd_mix(buf, SEC / 60);
    int before = reads;
    snd_mix(buf, SEC / 60);
    bad |= check("music: paused, it is silent", peak(buf, SEC / 60), 0, 0);
    bad |= check("music: paused, the source is not read, so it holds its place", reads - before, 0, 0);
    snd_music_resume();
    snd_music_stop(30);
    for (int t = 0; t < 31; t++) { snd_tick(); snd_mix(buf, SEC / 60); }
    bad |= check("music: stopped over 30 ticks it is silent", peak(buf, SEC / 60), 0, 0);
    bad |= check("music: and wound back to its start", rewinds, 1, 1);
    snd_music_stop(30);
    snd_music("audio/theme.mp3");
    bad |= check("music: a track asked for in silence is opened at once", opens, 3, 3);
    snd_reset();
    bad |= check("music: a reset closes the source", opened[0] == 0, 1, 1);
    snd_stream_set(NULL);

    printf(bad ? "snd-test FAILED\n" : "snd-test ok\n");
    return bad;
}
