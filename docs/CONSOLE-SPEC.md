# The console: profile and API contract

This is the contract between a cartridge and the console. The emulator
(`runtime/console-shim.js`, `HOCUS(api)`) and the firmware
(`firmware/console/console.h`) both implement it, and where they differ the
one that matches this page is right. This page fixes the API's shape, the
rules a cartridge can rely on and the budgets it has to fit. Written
2026-09-23 against the first firmware; the audio's C side and the replay
calls added 2026-10-02 (`firmware/README.md` has the numbers measured on the
boards).

## Screen

320 by 240, 8-bit indexed, one byte per pixel, row major, (0, 0) top left.
A 256-entry palette of 8-bit RGB triples, packed to RGB565 on the way to the
panel. Index 0 is transparent in sprites and opaque everywhere else. A frame
is drawn into a back buffer by `draw()` once per displayed frame; the shell
presents it. Nothing a cartridge draws persists between frames unless it
draws it again.

The shell keeps palette entries 240 to 255 for its own menus; a cartridge
may overwrite them, and the shell reloads them on the way home.

Every coordinate is a whole screen pixel. Sprites are blitted 1:1, text at
whole scales. There is no alpha, no smoothing, no rotation and no
sub-pixel anything.

## The API

Cartridges in JavaScript hold `con = HOCUS(api)`; in C they get a `con_t *c`.
The table names both. Arguments are integers unless said otherwise.

| JavaScript | C | Rule |
| --- | --- | --- |
| `gfx.clear(idx)` | `con_clear(c, idx)` | fills the clip region |
| `gfx.rect(x, y, w, h, idx)` | `con_rect(c, x, y, w, h, idx)` | clipped; w or h of 0 draws nothing |
| `gfx.frame(x, y, w, h, idx)` | `con_frame(c, ...)` | one pixel outline inside w by h |
| `gfx.hline(x, y, w, idx)`, `gfx.vline(x, y, h, idx)` | `con_hline`, `con_vline` | |
| `gfx.pixel(x, y, idx)` | `con_pixel(c, x, y, idx)` | clipped |
| `gfx.blit(spr, x, y, flipX, remap)` | `con_blit(c, spr, x, y, flip_x, remap)` | see sprites |
| `gfx.shade(spr, x, y, flipX, luts)` | `con_shade(c, spr, x, y, flip_x, luts)` | see sprites; added 2026-11-12, in the emulator only: not yet in the C console or in `tools/jsc` |
| `gfx.layer(surf, sx, sy, dx, dy, w, h)` | `con_layer(c, surf, sx, sy, dx, dy, w, h)` | opaque copy of a region of a surface |
| `gfx.surface(w, h)` | `con_alloc_big(w * h)` and a `con_surface_t` | a large indexed image; PSRAM on the device |
| `gfx.text(s, x, y, idx, sc)`, `textC`, `textR`, `textW(s, sc)` | `con_text`, `con_text_c`, `con_text_r`, `con_text_w` | see text |
| `gfx.clip(x, y, w, h)`, `gfx.clipOff()` | `con_clip`, `con_clip_off` | half open, clamped to the screen |
| `gfx.palSet(idx, r, g, b)` | `con_pal_set(c, idx, r, g, b)` | |
| `gfx.palLoad(rgb768)` | `con_pal_load(c, rgb768)` | 256 triples in one block |
| `gfx.palFade(k)` | `con_pal_fade(c, k)` | 0 black to 256 as loaded; scales every entry by k/256 |
| `input.held.up` .. `.select` | `c->held & BTN_BIT(BTN_UP)` | sampled once per tick |
| `input.take(name)` | `con_take(c, BTN_A)` | consumes a press made in the last 8 ticks |
| `input.peek(name)` | `con_peek(c, BTN_A)` | same without consuming |
| `rng.seed(u32)` | `con_seed(c, u32)` | 0 becomes 0x9E3779B9 |
| `rng.next()` | `con_next(c)` | xorshift32: `s ^= s << 13; s ^= s >>> 17; s ^= s << 5` |
| `rng.range(n)` | `con_range(c, n)` | `(next * n) >> 32`, no modulo bias; n of 1 or less gives 0 |
| `rng.between(a, b)` | `con_between(c, a, b)` | a to b - 1 |
| `fx.mul(a, b)`, `fx.div(a, b)` | `fx_mul`, `fx_div` | 24.8; div by 0 gives 0 |
| `fx.floor(a)` | `fx_floor` | `a >> 8`, toward minus infinity |
| `fx.sin(a8)`, `fx.cos(a8)` | `fx_sin`, `fx_cos` | 256 entry table, byte angles, result in 24.8; cos(a) is sin(a + 64) |
| `fx.abs`, `fx.clamp`, `fx.sign`, `fx.asr` | `fx_abs`, `fx_clamp`, `>>` | |
| `fx.dist(dx, dy)` | `fx_dist` | octagonal: `max + (min >> 1)` |
| `save.read()`, `save.write(bytes)` | `c->save[256]`, `con_save_commit(c)` | see saves |
| `con.tick` | `c->tick` | the shell's tick counter, 0 at launch; read only |
| `snd.*` | `snd_*` in `firmware/console/snd.h` | see audio |
| `con.dev` | `con_dev()` | the emulator's `?dev`; always off on the device |
| `con.arg(name)` | `con_arg(name)` | a named `?dev` argument, or null (NULL); null whenever dev is off |

### Sprites

A sprite is `{ w, h, ax, ay, data }`: `data` holds `w * h` palette indices,
index 0 transparent. `blit(spr, x, y)` puts the sprite's pixel `(ax, ay)` at
screen `(x, y)`; under `flipX` the anchor mirrors with the sprite, so a
flipped car still sits on its own centre. `remap` is null or 256 bytes
applied to every drawn index after the transparency test, for palette
swaps. A surface is `{ w, h, data }` with no anchor and no transparency;
`layer` copies a `w` by `h` region of it, clipped at both ends.

`shade` is for light that belongs to the scene rather than the sprite. A
sprite's pixel may carry a tag in its top two bits (its colour is then in the
low six, so a cartridge that tags pixels remaps every tagged value to its
colour). Where a pixel is tagged, the pixel already on screen under it is
replaced through a 256-entry table: tag 1 through `luts[0]`, tag 2 through
`luts[2]`, tag 3 through `luts[1]` when the sprite's pixel to its left (as
stored, before any flip) has tag 1, else through `luts[3]`. Clipping and
flipping are `blit`'s; an entry of `luts` may be null. A fighting game, for
one, tags each fighter's outermost edge pixels (1 left-facing, 2
right-facing, 3 the pixel inside either) and passes tables that blend every
palette index toward the stage's left and right lamps, swapped when the
fighter faces left, so the rim light stays on the stage's side. In C it will
be `blit`'s loop with one table read per tagged pixel.

### Text

The shared 5 by 7 font, 47 glyphs: digits, upper case A to Z, space and
`. , : / - ! + ' ?` and the pound sign. Lower case is folded to upper; a
character not in the font takes its cell and draws nothing. Cells are 6
pixels wide at scale 1 (5 of glyph, 1 of gap), so a string of n glyphs is
`(n * 6 - 1) * sc` wide, which is what `textW` returns and what `textC` and
`textR` centre and right-align by. In C the pound sign is the UTF-8 pair C2
A3 in the string.

### Clip

`clip(x, y, w, h)` sets a half open region `[x, x + w) by [y, y + h)`,
clamped to the screen; `clipOff` is the whole screen. Every draw call
respects it, `clear` included. A cartridge that sets a clip clears it before
returning from `draw`.

### Input

Ten buttons: up, down, left, right, A, B, C, D, Start, Select (the four face
buttons sit in a diamond, D on top, C left, B right, A at the bottom). D is
`BTN_D`, bit 9 of `held` and of a replay tape, after Select, so a tape made
with nine buttons keeps its meaning. `held` is the
state sampled once per tick, before `update`. A press (a button going from
up to down) is takeable for 8 ticks after it happens; `take` returns true
once and clears it; `peek` looks without clearing. The shell owns Home
(Escape in the emulator, Start with Select on the device, or Escape on a
Bluetooth keyboard or the serial pad) and a cartridge never sees it. The
shell also drops presses made during its launch fade. On a board with no
button pins the ten buttons come from a Bluetooth LE keyboard, or from
the computer's keyboard over the USB cable, with the emulator's key map;
a cartridge sees the same ten either way.

### Randomness and time

One xorshift32 generator per console, seeded by the cartridge at launch.
The tick counter is the only clock: 60 a second, counted by the shell,
restarted at 0 when a cartridge starts. `update` runs once per tick,
`draw` once per displayed frame; a slow frame costs frames, never ticks.
Nothing in a cartridge reads a wall clock or the frame rate.

### Numbers

Positions, speeds and accelerations are 24.8 fixed point in 32-bit
integers: one pixel is 256. `fx.mul` and `fx.div` keep the point; `floor`
gives pixels. Sine and cosine come from the 256 entry table, generated by
the same loop on both sides (`tools/build-console-tables.js` bakes the
emulator's table into `firmware/console/tables.h`). Square root and power
only in one-off initialisation.

### Saves

One 256 byte blob per cartridge, keyed by its id. The shell reads it before
the cartridge's init (`save.read()` in the emulator, `c->save` in C, zeros
when there is none) and writes it when the cartridge asks (`save.write` in
the emulator, `con_save_commit(c)` in C, written after that tick). The
emulator keeps it in the page's storage, the device in NVS. Lay it out
yourself, with a signature in the first bytes so a stale blob is detected.

### Audio

Four chip channels (two pulse, one triangle or saw, one noise) and one
stream channel. In the emulator: `snd.note(ch, freq, lenTicks, vol, env)`,
`snd.seq(rows)` with rows of `[dTicks, ch, freq, len, vol, env]` scheduled
from `update`, `snd.engine(ch, freq, vol, duty)` for a sustained voice,
`snd.silence(ch)`, `snd.music(path)`, `musicStop(fadeTicks)`, `musicPause`,
`musicResume`, `setMuted(m)`. Mixed to 22.05 kHz mono. In C
(`firmware/console/snd.h`), the same calls:

```c
typedef struct { int16_t dt, ch, freq, len, vol, env; } snd_row_t;   /* [dTicks, ch, freq, len, vol, env] */

void snd_note(int ch, int freq, int len_ticks, int vol, int env);
void snd_seq(const snd_row_t *rows, int n);
void snd_engine(int ch, int freq, int vol, int duty);
void snd_silence(int ch);
void snd_music(const char *path);
void snd_music_stop(int fade_ticks);
void snd_music_pause(void);
void snd_music_resume(void);
void snd_set_muted(int muted);
int  snd_muted(void);

/* The stream's source: the firmware's reads the SD card. open and rewind are
   called from the cartridge's side and must not block (open(NULL) closes);
   read is called from the mixer and returns up to n samples, fewer when it
   has none ready. */
typedef struct {
    void (*open)(const char *name);
    void (*rewind)(void);
    int  (*read)(int16_t *out, int n);
} snd_stream_t;
void snd_stream_set(const snd_stream_t *s);
```

Channels 0 and 1 are pulse, 2 triangle, 3 noise (where `freq` sets how
coarse the noise is). `freq` is in Hz and 0 or less is no note; `len` is in
ticks; `vol` is 0 to 255, a peak of 0.17 of full scale per channel; `env`
is 0 flat, 1 decay, 2 pluck. A new note on a channel cuts the one before.
`duty` 0 to 3 is a pulse width of 1/8, 1/4, 1/2 or 3/4 on channels 0 and 1;
`snd_engine` is a sustained voice retuned every tick, and a `freq` of 0 or
less stops it. A sequence's `dt` is the delay in ticks after the row before
it, and at most 64 rows wait at once.

The stream channel is one track of music under the chip channels, at the
shim's 0.6 of full scale. `snd_music(path)` names the track and asks for
it; it fades in over about half a second. `snd_music_stop(fade_ticks)` fades
it out over that many ticks, and a track that fades right out is wound back
to its start. `snd_music_pause` holds it where it is and `snd_music_resume`
lets it go on. A track loops. The level walks to its target a step a tick,
as the shim's does. Asking for another track while one sounds is not a
crossfade, because there is one stream: the old track fades out first, at
the pace of a `snd_music_stop` made just before or else in a sixth of a
second, and the new one is opened when it is down. A muted or paused stream is not read, so it holds its
place. With no source set, or no such track, the calls keep their state and
nothing sounds. A cartridge calls these and never `snd_stream_t`, which is
the firmware's: `snd_stream_set` is how the board's SD card becomes the
source (`firmware/main/hal_sd.c`).

The music's format on the device, settled 2026-10-02, is IMA ADPCM in a
WAV file, mono, 22.05 kHz, four bits a sample,
full length, on the console's microSD card rather than in flash
(`firmware/console/adpcm.h` is the decoder and the header reader). The card
holds:

```
/sd/hocuspocket/<cartridge id>/<track>.wav     a cartridge's music
/sd/hocuspocket/shell/menu.wav                 the menu's
```

`<track>` is the last part of the name the cartridge gives `snd_music`, its
extension dropped: "audio/theme.mp3" and "theme" are both `theme.wav`. A
missing track is silence and one warning in the log. `tools/build-music.js`
makes the files from the MP3s the emulator plays, and `tools/sd-sync.py`
puts them on the card.

The schedule runs on the tick. In the emulator a cartridge calls
`snd.tick()` once per update; in C the shell calls `snd_tick()` after each
update and `snd_reset()` at launch and at home, and a cartridge calls
neither. On the device the calls go into a ring that the mixer drains on
its own task; on the host nothing drains it, so a replay is silent there as
it is in the emulator.

## The cartridge

In the emulator a cartridge calls `ROM.register({...})` with `id`, `title`,
`tagline`, `blurb`, `manual()`, `cover(...)` and `create(api)`, and
`create` returns `{ update, draw, setMuted, destroy }` (see
`docs/CARTRIDGE-API.md`). In C a cartridge is a `cart_t`
(`firmware/console/cart.h`): `id`, `title`, `tagline`, `blurb`, `manual`
lines with a count, `init(c)`, `update(c)`, `draw(c)`,
`cover(c, x, y, w, h)` and an optional `digest(c, out)`, which packs the
gameplay state into at most 256 `int32_t` slots and returns how many it
used: the C shape of the digest a shim cartridge hands `HOCUS.run`, so a
replay can hold the C port to the emulator's golden. Text is upper case
ASCII. Manual lines are at most
52 columns; a line starting with `*` is a heading. The blurb wraps to 48
columns and the menu shows four lines.

The shell: boot screen, then the menu, a row of five cards that slides
when there are more slots (the firmware has six); left and right select,
Start or A launches through a fade, B opens HOW TO PLAY. Start with Select
in a cartridge goes home. `cover` is drawn into a 46 by 40 clip on every
card every frame with the shell's tick. On the device a cover is drawn
with the launch palette under it and may load its own; the five covers
share one frame, so the shell then moves each cover's colours into a band
of 44 palette entries of its own (16 to 235).

## Budgets per cartridge

Code 256 KB. Static data 64 KB in internal RAM. Large surfaces through
`con_alloc_big`, up to 1 MB, in PSRAM. Assets 2 MB of flash excluding music;
music is on the SD card, outside the flash budget. Per tick at 240 MHz:
`update` under 4 ms, `draw` under 8 ms. The display link pushes only the 16
row strips that changed, so a screen that moves everywhere every frame shows
at 30 frames a second over 40 MHz SPI (28 to 32 measured on the ES3N28P with
three cartridges that move the whole screen) and a mostly still one at 60;
the tick holds at 60 either way.

## Determinism, replays and goldens

The same seed and the same input log produce the same frames on the
emulator and on the device. The emulator's replay wrapper (`HOCUS.run`)
hashes the framebuffer and the cartridge's state digest per tick and the
goldens beside each game (`games/<id>/golden.json`) hold the rolls; `tools/host-check.js` does the
same for the C console with the host build's frames. A deliberate change
to gameplay or rendering re-blesses a golden with `--write` and the commit
says which figure moved and why.

A cartridge's C is held to the same golden on the laptop
(`node tools/replay.js <id>`, which also replays the JavaScript under node
with the real shim; `tools/smoke.js` replays it once more in a browser). Its
harness turns dev on with the query the page had (`con_dev_set`, e.g.
`"start=stage&stage=2"`, so `con_arg` answers as `con.arg` did),
feeds each tick of the tape with `con_input_feed(c, held, take)`, which
applies the tape's held bits and take bits the way the shim's replay input
does (every pending press ages a tick, then a take bit arms its button for
8 ticks), runs `update` and `draw`, and hashes the framebuffer and the
`digest` with the generator's state, as `HOCUS.run` does. `con_dev_set` is
for harnesses and the development tape mode; release firmware never calls it.

### Development serial tape mode

`CONFIG_HOCUS_TAPE` is a single build flag, off by default. The release
build omits `console/tape.c` and the serial queue and loop branches. The
host compiles the same parser and stepping code. `node tools/hil/test.js`
feeds serial bytes through it and checks both sample games against their
existing goldens. This quick check is part of `npm test`.

Commands are ASCII lines starting with `@`, ending in LF or CRLF. Send one
command, then wait for its reply before sending another. Replies start with
`TAPE`; other boot or driver log lines may be ignored. There is no automatic
retry of a tick. On a timeout, restart the session from `begin`. The buffer
holds 239 characters after `@`. An overlong line or non-printing byte gives
`TAPE ERR line` at its terminator and runs no command.

| Command | Reply and effect |
|---|---|
| `@hello` | `TAPE READY 1`, protocol version, no state change. Safe to retry during boot. |
| `@begin id sample drawEvery query` | `TAPE BEGIN id 0`. Select a compiled game with a digest, clear input and the save blob, reset the console, sound and rolls, set dev arguments, initialise and draw its title. `sample` is positive decimal, `drawEvery` is 0 or 1. `query` is one ASCII token of at most 127 characters, or `-` for empty. |
| `@tick n value` | `TAPE ACK n+1` after exactly one update. `n` is the zero-based next tick in decimal. `value` is hexadecimal: held bits 0 to 9, explicit press bits 16 to 25. All other bits must be zero. Duplicate or skipped sequence numbers give `TAPE ERR tick` without advancing. |
| `@hash count` | `TAPE HASH count frame pixRoll stateRoll`, unsigned decimal values. `count` must equal the number of accepted ticks. The frame is the last scheduled draw, which may precede the last tick when `drawEvery` is 0. No tick or draw happens here. |
| `@shot` | The existing `SHOT BEGIN`, RGB565 palette, base64 index bytes and `SHOT END` format, then `TAPE SHOT`. No tick or draw. The existing serial pad shot bit (`~4000`, released with `~0000`) also captures this frozen frame. |
| `@menu` | `TAPE MENU 141`. Reset the shell with the compiled slots, step its boot to tick 141 and freeze the post-boot menu. Hardware notes, the sleep hint and battery overlays are omitted for this reference frame. Game stepping is disabled until `begin`. |
| `@end` | `TAPE END`. Discard replay saves, turn dev arguments off, restore the prior mute setting and restart the ordinary shell at boot. Resetting the board also ends the mode. |

Other invalid commands give `TAPE ERR command`; missing games give
`TAPE ERR game`. Invalid begin fields, hash counts and ticks outside a game
are rejected without changing the session. There is no disconnect timeout:
a board left in tape mode stays frozen until `end` or reset.

The console task alone feeds the parser, updates the game and draws. The
serial task passes bytes through a bounded queue. While active, no wall
clock tick, physical button, home chord, idle sleep, overlay or NVS write
reaches the replay. Audio is muted, though its tick schedule still advances.
The ordinary shell can flush an existing pending save before entry. A replay
starts with an empty RAM save and never reads or changes the stored one.

The current `tape.json` format is an expanded array of one value per tick,
as `tools/tape.js` writes and `tools/replay.js` reads. The bench sends individual
ticks, so run lengths would have to be expanded by a future tape reader.
For tick `n`, feed input, update, increment `con.tick`, call `snd_tick`, then
draw if `drawEvery` is 1 or `n % sample` is zero. Hash all 76,800 palette
indices with FNV-1a, seed `0x811c9dc5`, multiplier `0x01000193`. Roll each
frame hash into `pixRoll` as four bytes, least significant first, with the
same FNV step. Hash each signed digest word as its four bytes, append the
RNG state, and roll that into `stateRoll`. Both rolls start at the same seed.
This is `tools/jsc/host/replay_main.c` and the golden's `pixRoll` and
`stateRoll`. The initial title draw and picture requests do not enter a roll.
A roll checks indices, not colours: the bench also compares the final RGB565
picture. Title and menu comparisons include every displayed colour byte.

## Assets

A cartridge's tables are in `games/<id>/assets.js`, a script that defines
one global and registers nothing. The emulator loads it with the page, and
`tools/jsc` runs it on the build machine and writes its values into
`firmware/cartridges/<id>/assets.h` and `assets.c`, so both sides carry
identical bytes. Sprites and tiles are index grids; palettes are RGB triples;
tracks, patterns and tables are integer arrays. A small cartridge writes
`assets.js` by hand, as Scarf Trick does. A large one can generate it from
source files with a build tool of its own, and then the generated file is
never hand edited.
