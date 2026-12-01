/* The console's sound: con.snd in the shim, for the device.

   Four chip channels (0 and 1 pulse with a duty width, 2 triangle, 3 noise)
   and one stream channel. A cartridge schedules in ticks from update() and
   never sees a sample: notes, sequences and the engine voice go into a small
   ring, and the mixer, which runs on the audio task on the device, drains it
   and renders 22.05 kHz mono. On the host nothing drains the ring and the
   calls cost nothing, so a replay is silent as it is in the emulator.

   The shell owns the tick: it calls snd_tick() once after each cartridge
   update (the shim's con.snd.tick(), which a C cartridge does not call) and
   snd_reset() at launch and at home. Pure C99. */
#ifndef HOCUS_SND_H
#define HOCUS_SND_H
#include <stdint.h>

#define SND_RATE      22050
#define SND_CHANNELS  4
#define SND_SCHED_MAX 64      /* the shim's bound on pending sequence rows */

/* A sequence row, the shim's [dt, ch, freq, len, vol, env]: dt is the delay
   in ticks since the row before it. */
typedef struct { int16_t dt, ch, freq, len, vol, env; } snd_row_t;

/* One note on one channel; a new note cuts the one before it. freq in Hz
   (on the noise channel it sets how coarse the noise is), len in ticks, vol
   0..255, env 0 flat, 1 decay, 2 pluck. A freq of 0 or less is no note. */
void snd_note(int ch, int freq, int len_ticks, int vol, int env);
void snd_seq(const snd_row_t *rows, int n);
/* A continuous voice, retuned every tick: the engine note. duty 0..3 is a
   pulse width of 1/8, 1/4, 1/2, 3/4 on channels 0 and 1. freq <= 0 stops it. */
void snd_engine(int ch, int freq, int vol, int duty);
void snd_silence(int ch);

/* The stream channel: one track of music under the chip channels. The name
   is what the cartridge calls its track ("audio/theme.mp3" in a cartridge
   translated from the shim, a key like "stage1" in an older one); where the
   samples come from is the stream source's business. A track loops. It
   fades in over about half a second, snd_music_stop fades it out over
   fade_ticks and winds it back, pause holds it where it is. Another track
   asked for while one sounds waits for the old one to fade out. With no stream
   source, or no such track, the calls keep their state and nothing sounds. */
void snd_music(const char *path);
void snd_music_stop(int fade_ticks);
void snd_music_pause(void);
void snd_music_resume(void);

/* Where the stream's samples come from: the firmware reads them from the SD
   card. open and rewind are called from the cartridge's side and must not
   block (open(NULL) closes); read is called from the mixer and returns up
   to n mono samples at SND_RATE, fewer when it has none ready. */
typedef struct {
    void (*open)(const char *name);
    void (*rewind)(void);
    int  (*read)(int16_t *out, int n);
} snd_stream_t;
void snd_stream_set(const snd_stream_t *s);

void snd_set_muted(int muted);
int  snd_muted(void);

/* The shell's side. */
void snd_tick(void);          /* once per tick, after the cartridge's update */
void snd_reset(void);         /* cuts every voice and empties the schedule */

/* The mixer's side: renders n samples of 16-bit mono at SND_RATE. Called by
   one task only, and not the one that calls the functions above. */
void snd_mix(int16_t *out, int n);

#endif
