# Firmware

**New here?** `docs/BUILDING-FIRMWARE.md` is the step-by-step guide.

**The quick way, from the repository's root:** `npm run firmware` compiles every
cartridge listed in `hocus.json` from its JavaScript, checks
each against its golden replay, and builds the ES3N28P firmware. Add
`-- --board devkitc` for the other board, `-- --flash /dev/ttyACM0` to flash,
and `-- --music` to convert the music for the SD card. The rest of this README
is the detail behind it.

The console's firmware, an ESP-IDF project, and the console API in C that it
runs. It boots, prints a banner over the USB serial console, blinks the
board's LED, drives the display through the console API, keeps a save blob
per cartridge in flash, and runs the shell (boot screen, the cartridge menu,
HOW TO PLAY, launch, home) on a 60 Hz tick, printing its numbers once a
second. The slot table holds one cartridge today, Scarf Trick, written by
`tools/jsc` from `games/scarf-trick/` and held tick by tick to the emulator.
A build with `HOCUS_TEST_CART` set puts the console test in slot 01 ahead of it.
On either board the pad can be a Bluetooth LE keyboard, or the computer's
keyboard over the USB cable, and on the ES3N28P the chip synth plays through
the board's codec and speaker, with the music under it from the board's
microSD card.

**What has and has not been run.** The console's code ran on both boards
before this repository began, with other cartridges, and every test and
measurement below carries its date. This tree builds for both boards with
ESP-IDF v6.0.2 and has not been flashed to one yet.

## Two boards

Both build from this tree. Every pin of each is in `main/pins.h`, and the
board is chosen when the firmware is built (see Build, flash, watch).

### ESP32-S3 DevKitC with the GMT020-02 panel (2026-09-23)

- Module: ESP32-S3-WROOM-1 on a DevKitC style board, two USB-C ports (the
  native USB port is the one that enumerates as `/dev/ttyACM0`, an Espressif
  USB JTAG/serial debug unit, 303a:1001), BOOT and RST buttons, a WS2812 RGB
  LED. The chip reports ESP32-S3 revision v0.1, dual core at 240 MHz, 16 MB
  flash (GigaDevice, `c8 4018`) and 8 MB embedded octal PSRAM: the N16R8 class.
- Display: a 2.0 inch 240 by 320 SPI TFT, board GMT020-02 v1.1, seven pins
  CS, DC, RST, SDA, SCL, VCC, GND, no backlight pin. An ST7789 class panel,
  driven through ESP-IDF's `esp_lcd` ST7789 driver. In landscape it is the
  console's 320 by 240 screen exactly.
- Sound: none. There is no codec on the devkit and an I2S amplifier is not
  wired yet, so `pins.h` gives it no I2S pins.

### LCDWIKI ES3N28P (2026-10-02)

- Board: LCDWIKI ES3N28P, a 2.8 inch ESP32-S3 display board with no touch.
  The ES3C28P is the same board with an FT6336G capacitive touch panel; the
  firmware does not read the touch. The chip reports ESP32-S3 revision v0.2,
  16 MB flash (Zbit, `5e 4018`) and 8 MB octal PSRAM.
  Its native USB port enumerates as `/dev/ttyACM0`, the same Espressif unit
  as the devkit's (303a:1001).
- Display: a 240 by 320 IPS panel, ILI9341V, on SPI, with MISO wired so the
  panel can be read back. The panel's reset is tied to the chip's reset and
  has no pin of its own; the backlight has one and is on when it is high.
- Sound: an ES8311 codec on I2C and I2S, a small amplifier with an enable
  pin, a speaker, and a microphone on the codec's input.
- Also on the board: a microSD slot on SDIO, which holds the music, a
  WS2812, a battery charger with a sense pin, and BOOT. The battery sense
  drives the battery indicator (see Battery).
- The board uses nearly every GPIO itself. Only 2, 3, 14 and 21 are free, so
  the ten buttons cannot go on GPIO here: the pad is a Bluetooth LE
  keyboard or the serial pad, and BOOT stands in for Start.

## Wiring

### DevKitC

Every pin is in `main/pins.h`; this is the same table in prose. The display
pins are the S3's FSPI IOMUX pins, which is what allows a clock above 26 MHz.

| Display pin | ESP32-S3 | Note |
| --- | --- | --- |
| VCC | 3V3 | not 5V |
| GND | GND | |
| SCL | GPIO 12 | SPI clock |
| SDA | GPIO 11 | SPI data, the panel only listens |
| CS | GPIO 10 | chip select |
| DC | GPIO 9 | data or command |
| RST | GPIO 14 | reset |

| Button | ESP32-S3 | Button | ESP32-S3 |
| --- | --- | --- | --- |
| Up | GPIO 4 | A | GPIO 15 |
| Down | GPIO 5 | B | GPIO 16 |
| Left | GPIO 6 | C | GPIO 17 |
| Right | GPIO 7 | Start | GPIO 18 |
| | | Select | GPIO 8 |

Buttons go from the pin to GND; the internal pull-ups are on and a press
reads low. Nothing else is needed. Pins to stay away from on this module:
0, 3, 45 and 46 (strapping), 19 and 20 (USB), 26 to 32 (flash), 33 to 37
(PSRAM), 38 and 48 (the LED).

### ES3N28P

Nothing is wired by hand: the board connects all of this itself. The
display, sound, microSD, LED and BOOT rows are this board's half of
`main/pins.h`, the battery row too (`PIN_BATT_ADC`, `BATT_DIVIDER`).

| Part | Signal | ESP32-S3 | Note |
| --- | --- | --- | --- |
| Display | SCL | GPIO 12 | SPI clock |
| | SDA | GPIO 11 | data to the panel |
| | MISO | GPIO 13 | data back from the panel: its ID and the link test |
| | CS | GPIO 10 | chip select |
| | DC | GPIO 46 | data or command |
| | RST | none | the chip's own reset |
| | backlight | GPIO 45 | on when high |
| ES8311 | I2C SDA, SCL | GPIO 16, 15 | shared with the touch controller on the ES3C28P |
| | I2S MCLK, BCLK, LRCK | GPIO 4, 5, 7 | |
| | I2S DOUT, DIN | GPIO 8, 6 | to the codec; from the microphone |
| Amplifier | enable | GPIO 1 | on when LOW |
| LED | WS2812 | GPIO 42 | |
| BOOT | button | GPIO 0 | Start once the chip has started |
| microSD | SDIO CLK, CMD | GPIO 38, 40 | four data lines; the music |
| | D0, D1, D2, D3 | GPIO 39, 41, 48, 47 | |
| Battery | sense | GPIO 9 | through a 2 to 1 divider, ADC1 |
| Free | | GPIO 2, 3, 14, 21 | |

#### The MCP23017 button pad

Ten real buttons without a GPIO: an MCP23017 I/O expander on the board's
I2C bus, beside the ES8311 (0x18) and, on the ES3C28P, the touch controller
(0x38). It is a fourth source for the pad, OR'd with the keyboard, the
serial pad and BOOT, and goes through the same two-read debounce as GPIO
buttons. `main/hal_mcp.c` polls it from a task on core 0, so the console
loop never waits on I2C; a failed read drops every button, and the
expander is looked for again once a second, so it can be plugged in after
boot. The boot log says `MCP23017 at 0x20 found` or `not answering`. The
bus itself is made once in `main/hal_i2c.c` and shared with the codec.

| MCP23017 | To | Button |
| --- | --- | --- |
| VDD, VSS | 3V3, GND | |
| SDA, SCL | GPIO 16, GPIO 15 | the board's I2C socket, already pulled up |
| RESET | 3V3 | |
| A0, A1, A2 | GND | address 0x20 (`HOCUS_MCP23017_ADDR`) |
| GPA0 to GPA3 | button to GND | Up, Down, Left, Right |
| GPA4, GPA5, GPA6 | button to GND | A, B, C (X) |
| GPB0, GPB1, GPB2 | button to GND | D (Y), Start, Select |

The face buttons follow an Xbox layout pad by position: Y on top is D, X
on the left is C, B on the right is B, A at the bottom is A. The pin of
each button is `MCP_PIN_*` in `main/pins.h`. GPA7 and GPB7 are left free:
current MCP23017 datasheets give them as outputs only.

Tested on an ES3C28P on 2026-11-21 (built with ESP-IDF v5.5.1): the
expander was found at 0x20 beside the ES8311 and the touch controller, all
ten buttons read their own bit in the stats line's `held`, nothing stuck
with none pressed, sound and 60 frames a second unchanged. The expander
runs at 100 kHz with 20 ms timeouts: with 5 ms the driver timed out
transactions the expander answered. When it is not found, the log lists
every address that answers on the bus once, so an expander strapped to
another address says where it is.

#### Sleep

With `HOCUS_SLEEP` the console goes to deep sleep three ways: Select on the
menu (the menu says `SELECT: SLEEP` in its corner), Select held alone for
three seconds anywhere, or `HOCUS_SLEEP_IDLE_MIN` minutes with no button
pressed. A pending save is written, the screen goes dark at once and the
amplifier off (both pins held through sleep), and the chip sleeps once
every button has been up for 200 ms, so the press that asked for sleep
cannot end it. `main/hal_power.c` does it; the shell only reports the
menu's Select (`shell_enable_sleep`, `shell_take_sleep`), and a build that
does not turn it on, the laptop's among them, draws and behaves as before.

Any button of the MCP23017 pad wakes it: the expander is set to pull its
INT low while a wired button is down, with ITA and ITB mirrored, and one
of them goes to `PIN_MCP_INT` (GPIO 14, a free RTC pin). RST always wakes
it. BOOT does not: GPIO 0 is a strapping pin, and held down at the restart
it would start the chip in download mode. Waking is a fresh boot, through
the boot screen to the menu; saves survive, a game in progress does not.

| MCP23017 | ES3N28P |
| --- | --- |
| ITA (or ITB) | GPIO 14, the expansion socket |

Tested on an ES3C28P on 2026-11-21: sleep from the menu and wake by a pad
button, twice. Select held and the idle timeout are not yet run on the
board, and the sleep current is not measured: the WS2812 alone draws about
a milliamp dark, and the board's other parts are not switched off.

#### Battery

With `HOCUS_BATTERY` (`main/hal_batt.c`, `main/batt_ui.c`) a task on core 0
reads the cell twice a second and smooths it over four seconds; the stats
line ends with its millivolts, its percentage and `plugged` or `full`. The
percentage comes from a typical LiPo curve, held at 99 until full. While
charging, up to 100 mV is taken off first: the charge current lifts the
cell that much at first, less as it tails off near the end, and nothing
once the charger has finished.

- On the battery, under 10%: a red battery with one bar flashes in the top
  right corner, gone again at 12.
- Plugged in, over 90%: a white battery with three bars flashes there, gone
  again under 88.
- Plugged in, any of the three ways to sleep is standby instead: the game
  stops where it is and the sound mutes, the screen goes black with a white
  battery in the middle, a bar for each third of charge and the percentage
  under it. A button brings the game back and is not passed to it. Full or
  unplugged, standby goes on to deep sleep, screen off.

The battery is drawn as `hal_video`'s overlay, RGB565 after the palette, so
it is red and white whatever the cartridge's palette holds, and only the
strips under it are pushed again.

The board has no charge status or USB power pin: the TP4054's CHRG and
VBUS are not on a GPIO. So plugged in is worked out. A computer on the USB
port is seen directly (`usb_serial_jtag_is_connected`); a charger that is
only power is seen as the step of 40 mV or more it puts on the cell when it
starts or stops, with steps ignored for a while after the console changes
its own load. A console started on a charger counts as on the battery until
it sees one. Full is the cell held at 4.12 V or more for a minute: the
charger stops at 4.2 V, which an ES3C28P charged all day reads as 4167 to
4170 mV, so the threshold leaves room for the ADC and the divider.

Asleep on the battery, the chip wakes every `HOCUS_SLEEP_CHARGE_POLL_S`
seconds (15 by default; once a minute when the cell is within 100 mV of the
cut-off), reads the cell with the screen dark and goes back to sleep unless
it has risen 25 mV or more since the last look: then it boots into the
charging standby screen. Measured at 71%, looks 15 s apart drift down 4 to
8 mV and a charger adds 54 mV; the step shrinks as the cell fills, hence the
lower threshold than awake, where the screen and the speaker move the
voltage about. A cell that is already full when the charger arrives gives
no step, and the console stays asleep, which is what a full battery wants.

`HOCUS_BATT_CUTOFF_MV` (3450 by default) guards the bottom. On the battery
below it for five seconds the console saves, shows a red empty battery for
two seconds and goes to deep sleep; a boot below it goes straight back to
sleep with the screen dark. Under about 3.45 V the regulator can no longer
hold 3.3 V and the screen, the PSRAM or the SD card can hang long before
the chip's brownout reset at about 2.5 V, which is the freeze this guards
against.

Tested on an ES3C28P on 2026-11-22: the reading (3720 mV on a computer's
USB), both corner batteries and the standby screen. The divider, the 100 mV
lift and the step size are not yet checked against a meter, and a wall
charger and the unplugged warning are not yet run.

The amplifier is on when its pin is low. A community board support package
for this board has it the other way round; the audio self test (see Sound)
measured it.

## Build, flash, watch

ESP-IDF v6.0.2 is installed at `~/esp/esp-idf`. Every command needs its
environment first. `build.sh` builds for one board:

```
source ~/esp/esp-idf/export.sh
cd firmware
./build.sh es3n28p build                      # one to two minutes the first time, seconds after
./build.sh es3n28p -p /dev/ttyACM0 flash
./build.sh es3n28p -p /dev/ttyACM0 monitor    # Ctrl-] leaves it
./build.sh devkitc build                      # the DevKitC, in a directory of its own
```

`./build.sh <board>` hands the rest of its arguments to `idf.py` with a
build directory and an sdkconfig of the board's own, `build-<board>/` and
`sdkconfig.<board>`, made from `sdkconfig.defaults` plus
`sdkconfig.defaults.<board>`. Switching boards is then not a full rebuild
and never leaves a stale pin. Plain `idf.py build` (after `idf.py set-target
esp32s3` once) still works and builds the DevKitC into `build/`, because
that is the board choice's default.

The choice is in `main/Kconfig.projbuild`, under Hocus Pocket console in
menuconfig: Board is `HOCUS_BOARD_DEVKITC` (the default) or `HOCUS_BOARD_ES3N28P`,
and `HOCUS_BLE_KEYBOARD`, on by default, builds the keyboard host in. On the
ES3N28P, `HOCUS_MCP23017_PAD`, on by default, builds the MCP23017 button pad
in, at `HOCUS_MCP23017_ADDR` (0x20); an expander that is not wired costs
nothing but a log line (see The MCP23017 button pad).
`HOCUS_SLEEP`, on by default on the ES3N28P, is deep sleep (see Sleep), after
`HOCUS_SLEEP_IDLE_MIN` minutes with no button (5; 0 never).
`HOCUS_LED_HEARTBEAT`, on by default, blinks the WS2812 with the stats line;
off, the LED stays dark.
`HOCUS_LCD_ROTATE_180`, off by default, turns the picture half a turn for a
board mounted the other way up, by flipping both of the panel's mirrors.
Each
`sdkconfig.defaults.<board>` holds one setting, the board.

`sdkconfig.defaults` sets, for both boards, the target, the 16 MB flash, the
octal PSRAM, the USB serial console, 240 MHz, the partition table, and
Bluetooth LE through NimBLE with its bonds kept in NVS and its memory taken
from PSRAM. `partitions.csv` keeps the default table's NVS and PHY offsets,
so saves survive the change, and gives the application 8 MB: the default
1 MB does not hold the Bluetooth stack and the cartridges. The other 8 MB of
the flash is free; the music is on the SD card, and long file names are on
for it (`CONFIG_FATFS_LFN_HEAP`). The build directories, the generated
sdkconfigs, the managed components and `dependencies.lock` are ignored by
git. `main/idf_component.yml` names three dependencies, Espressif's
`led_strip`, `esp_lcd_ili9341` and `esp_codec_dev`, which the component
manager fetches on the first build.

To read the serial output without the monitor, from a script:

```
python3 -c "import serial,time; s=serial.Serial('/dev/ttyACM0',115200,timeout=1); \
  [print(l.decode(errors='replace').rstrip()) for l in iter(s.readline, b'') if l]"
```

The baud rate is ignored on the native USB port. Toggling RTS resets the
board, which is what `idf.py flash` does after writing. On the ES3N28P that
reset does not reach the panel, whose reset line is the chip's power-on
reset; the panel driver sends it a software reset at every boot instead.

The first thing the firmware does is install the USB serial port's driver
(`hal_input_serial_init`): a 256 byte receive buffer, which is what lets it
read the serial pad's lines, and an 8 KB transmit buffer that the port
empties by interrupt, so a long print such as the frame over serial is not
dropped by a computer that reads in bursts. With nothing listening, a full
buffer costs one 50 ms wait and the prints after it are dropped.

## How the code is laid out

```
console/console.h, console.c   the console API in C: 320x240 indexed framebuffer, RGB565 palette with fade,
                               clip, rect, frame, lines, pixel, sprite blit with flip and remap, layer blit,
                               the shared 5x7 font, the press buffer and a replay's input feed, the ?dev
                               arguments, xorshift32, 24.8 helpers. Pure C99.
console/snd.h, snd.c           the chip synth and the stream channel, con.snd in C: a command ring on the
                               cartridge's side, the mixer on the audio task's, the music from a snd_stream_t
                               source under the chip channels. Pure C99
console/adpcm.h, adpcm.c       the music's format: the IMA ADPCM decoder and the WAV header reader. Pure C99
console/tables.h               generated: the font, the wordmark bitmaps and the sine table, from index.html,
                               by tools/build-console-tables.js
console/cart.h                 a cartridge as the shell sees it: id, title, tagline, blurb, manual lines,
                               init, update, draw, cover and an optional digest for replays (the C shape of
                               ROM.register)
console/shell.c                the shell: boot screen, the six-slot menu (a sliding row of five) with a palette band per card's cover,
                               HOW TO PLAY, launch with a palette fade, home by the chord or by Esc, the
                               keyboard's line, the sound schedule, the autostart
console/testcart.c             the test cartridge: colour bars, grey ramp, a scrolling layer, the wordmark,
                               a bouncing hat, stars from the RNG, corner marks, the ten buttons, a boot
                               count from the save blob, the shell's numbers; in slot 01 only with
                               HOCUS_TEST_CART, and always in the host build
main/Kconfig.projbuild         the board choice, HOCUS_BLE_KEYBOARD and HOCUS_TEST_CART
main/pins.h                    every pin, per board, and each display's orientation, colour flags and clocks
main/hal_video.c               esp_lcd ST7789 or ILI9341 on SPI2, the frame pushed in 16-row strips through two
                               DMA buffers, only the strips whose two sums changed since the last push; where MISO is
                               wired, the panel's ID read back and a link test that picks the clock; the backlight
main/hal_input.c               the buttons on GPIO, pull-ups, two-tick debounce; BOOT as Start on a board with no
                               button pins; the keyboard's buttons added in; the USB serial port's driver, the
                               serial pad, and the lines starting with ! (the SD card's file commands, !mic)
main/hal_kbd.c                 the Bluetooth LE keyboard host on NimBLE: scan, pair, bond, read the report map,
                               keys into the ten buttons, Esc, M and F12
main/hid_map.c                 the HID report map reader and key decoder, pure C, checked on the laptop
main/hal_audio.c               the ES8311 through esp_codec_dev on I2C and I2S, the mixer task on core 0, the
                               self test with the microphone, and hal_audio_listen for !mic
main/hal_sd.c                  the microSD card over SDMMC, FAT at /sd; the music's reader task and its ring;
                               the file commands tools/sd-sync.py uses
main/hal_save.c                one 256 byte blob per cartridge in NVS
main/hal_i2c.c                 the I2C bus, made once and shared by the codec and the button pad
main/hal_mcp.c                 the MCP23017 button pad, polled from a task on core 0
main/hal_power.c               deep sleep, and what wakes the console from it
main/hal_batt.c, batt_ui.c     the battery's reading and its indicator
main/main.c                    boot, banner, LED, the slot table, the save read before a cartridge's init,
                               the 60 Hz tick from esp_timer, the loop on core 1, con_alloc_big from PSRAM,
                               the line a second, the frame over serial
cartridges/cart_list.h, .cmake the slot table and the source list, written by tools/carts.js from hocus.json
cartridges/scarf-trick/        written by tools/jsc from games/scarf-trick: scarf_trick.c, scarf_trick.h,
                               assets.h and assets.c. Generated, never edited
console/jsc_rt.c, jsc_rt.h     the runtime of C written by tools/jsc: JavaScript's integer rules, jsc_fmt, the save blob
host/                          console.c, shell.c, snd.c and testcart.c built with the laptop's cc; writes a
                               frame; hid-test, snd-test, and adpcm-test (adpcm_test.c), which
                               tools/build-music.js runs on every track
build.sh                       one build directory and one sdkconfig per board
partitions.csv                 NVS, PHY and an 8 MB application
sdkconfig.defaults[.<board>]   what both boards share, then each board's choice
```

The console core, the shell, the sound, the test cartridge and the
cartridges have no ESP-IDF in them. `make -C firmware/host frame` builds the
core, the shell and the test cartridge on the laptop, runs 300 ticks (boot,
menu, Start, the cartridge driven by a script) and writes `menu.png` and
`frame.png`, and `node tools/host-check.js` (part of `npm test`) compares
both frames' hashes with the blessed ones in `tools/replays/`. A bug in a
blit, in the font or in the menu shows up there, in a second, without a
board on the desk. `make -C firmware/host hid-test` and `snd-test` check the
keyboard's report map reader and the mixer the same way, `adpcm-test` the
music's decoder against ffmpeg's, and `node tools/replay.js <id>` builds a
cartridge's C with the generic harness (`tools/jsc/host/replay_main.c`) and
holds it to its golden.

## The shell

Boot screen for two seconds (the wordmark, a bar, "N OF 6 CARTRIDGES
INSTALLED"), then the menu, with three rising notes and its music as it
appears: five cards, left and right select, Start or A launches through an
18 tick palette fade (the music fades out with it), B opens HOW TO PLAY (the
cartridge's manual lines, up and down turn the pages, B returns). In a
cartridge, Start and Select held together return to the menu; the cartridge
never sees that tick. Esc on a keyboard does the same, from a cartridge or
from HOW TO PLAY. The tick counter belongs to the shell: it counts in every
mode and restarts at zero when a cartridge starts, and a cartridge reads it
and never writes it.

A cartridge is a `cart_t` (`console/cart.h`): id, title, tagline, blurb,
manual lines, `init`, `update`, `draw`, `cover` and an optional `digest`.
The slot table is in `main/main.c`, filled from the list in `hocus.json`
(`npm run carts` writes `cartridges/cart_list.h`), and today it holds Scarf
Trick in slot 01. The firmware has six slots. The
menu shows five cards and slides along, as the emulator's does, with an arrow
at an edge that has cards beyond it; each place in the row has its palette
band, and a slide sends the bands to learn their colours again. With `HOCUS_TEST_CART` set (menuconfig, Hocus Pocket console) the
console test takes slot 01 and the cartridges move along one, for bringing
up a new board or panel. A slot with no cartridge shows EMPTY.

The covers share one frame and so one palette, but each cartridge draws its
cover in its own colours, at whatever indices it likes. So each card has a
band of the palette to itself: 44 entries, five bands from 16 to 235 (240
and up are the shell's own). A cover is drawn with the launch palette under
it, the one a cartridge finds at launch in the emulator too, and may load
its own; then its pixels are moved into its card's band colour by colour
and the menu's palette is put back. A colour joins a band the first time a
cover draws it, so the palette changes only on a frame where a cover shows
a new colour, and a full band gives the nearest colour it has. Going home
clears the bands.

With the keyboard host built in, one line under the menu's panel says what
the keyboard link is doing (see The keyboard).

On the DevKitC, until buttons are wired the menu cannot be driven, so
`HOCUS_AUTOSTART_SLOT` in `pins.h` launches slot 01 after ten idle seconds on
the menu (the menu says so in its corner): Scarf Trick, or the console test
in a build with `HOCUS_TEST_CART`. With the test, the screen shows the boot
screen, the menu and the test cartridge in turn on every reset, which is
the whole display path in twelve seconds. Set it to 0 once there are
buttons. On the ES3N28P it is 0: the keyboard drives the menu.

## The loop

`esp_timer` fires every 16667 us and wakes the console task on core 1. The
task runs one `update` per tick owed (at most four, then time is dropped),
samples the buttons before each, then draws one frame and presents it. A
frame that takes longer than a tick costs frames, never ticks: the game runs
at 60 Hz whatever the display manages.

The buttons are read once a frame and applied to every tick of a catch-up
burst: the GPIO buttons, BOOT where it stands in for Start, the Bluetooth
keyboard's keys and the serial pad's, in one mask. Then the three keys that
are not buttons, from either keyboard: Esc asks the shell for home, M mutes
or unmutes, F12 prints the frame over serial (see What it prints).

`present` converts the indexed frame to RGB565 through a byte-swapped palette
and pushes it in fifteen strips of 16 rows. Each strip gets two independent
32-bit sums over its 1200 words, and a strip whose sums match the ones it
had when it was last pushed is skipped; a palette change pushes them all.
A strip that changed and kept both sums would be left on the glass as it
was, one chance in 2^64 a strip, against a second framebuffer's 76.8 KB of
internal RAM and the time to compare and copy it sixty times a second. Two DMA
buffers alternate in the order strips are queued, across frames and not per
frame, so the next strip is converted while the last one is on the wire and
a frame with an odd number of strips cannot hand its last buffer to the next
frame's first strip while it is still going out (the first version did). On
a board with a backlight pin the light comes on when the first frame has
left, so the panel's power-on noise is never seen.

Memory: the framebuffer and the two DMA strips live in internal RAM, and
the present keeps no second copy of the frame, only the sums.
A cartridge's large surfaces come from `con_alloc_big`, which is PSRAM on the
device and `calloc` on the host; the test cartridge's 640 by 240 layer is
the first user. The Bluetooth stack takes its buffers from PSRAM and still
costs about 73 KB of internal RAM; the USB serial driver's buffers (256
bytes in, 8 KB out) and the serial pad's task cost about 13 KB more, and
the SD card's host, FAT and two more tasks more again. The music's ring of
16,384 samples is in PSRAM. The save blob is read from NVS into
`con.save` before the cartridge's init and written back after a tick that
called `con_save_commit`, at most once a second while the cartridge runs and
at once when it goes home, because an NVS write stops both cores for a few
milliseconds and a page erase every sixty or so versions for tens.

The tick counts the way the emulator counts it: in the shell's own modes
at the top of the tick, in a cartridge after its update, so `update` N sees
N - 1 and `draw` N sees N, from zero at launch, and a cartridge does not
update during the launch fade. The default palette is the emulator's
(sixteen UI colours, then a 3-3-2 cube), reloaded at every launch, so an
index a cartridge never sets is the same colour on both sides. `fx_mul`
wraps its product to 32 bits before the shift as `Math.imul` does, and
`fx_div` multiplies by 256 in 64 bits rather than shifting left, because a
left shift of a negative value is undefined in C.

## The keyboard

The console is a HID host over Bluetooth LE, on NimBLE (`main/hal_kbd.c`).
It scans, connects to a keyboard in pairing mode or to one it has bonded
with before, pairs, reads the keyboard's report map and turns its key
reports into the ten buttons with the emulator's key map:

| Key | Button |
| --- | --- |
| arrows or W A S D | the D-pad |
| Z or J | A |
| X or K | B |
| C or L | C |
| V or ; | D |
| Enter, keypad Enter or Space | Start |
| Backspace or Tab | Select |
| Esc | home |
| M | mute |
| F12 | the frame over serial |

The keys add to the GPIO buttons, so on the DevKitC both work at once.

The ESP32-S3 has no classic Bluetooth, so the keyboard must be a Bluetooth
LE one. A keyboard that only speaks classic Bluetooth never shows in the
scan.

To pair, put the keyboard in pairing mode near the console. A keyboard the
console does not know is only connected to if it advertises the HID
service or a keyboard, generic HID or gamepad appearance, says it is
discoverable, and is nearer than -80 dBm. One it has bonded with is taken
as it comes, and so is one advertising straight to the console's address.
Pairing is Just Works; a keyboard that insists on a passkey gets six digits
on the menu's line, typed on the keyboard and then Enter. Bonds are kept in
NVS and survive a reset. A keyboard that has forgotten the console may pair
again, and a stored key it no longer has is deleted so the next connection
pairs afresh. On the ES3N28P, BOOT held for four seconds forgets every
bonded keyboard, drops the link and starts looking for a new one.

The menu's line, in upper case:

| Line | Means |
| --- | --- |
| KEYBOARD: BLUETOOTH STARTING | the stack is coming up |
| KEYBOARD: PUT ONE IN PAIRING MODE | scanning, nothing bonded |
| KEYBOARD: PRESS A KEY TO CONNECT | scanning, a keyboard is bonded and will be taken when it calls |
| KEYBOARD: CONNECTING name | a keyboard qualified and the link is opening |
| KEYBOARD: PAIRING name | connected, pairing or encrypting with the stored key |
| KEYBOARD: TYPE 123456 THEN ENTER | the keyboard asked for a passkey |
| KEYBOARD: name, or KEYBOARD: CONNECTED | ready: keys are buttons |
| KEYBOARD: NO BLUETOOTH | the stack did not start |

The report map reader, `main/hid_map.c`, is pure C and is checked on the
laptop: `make -C firmware/host hid-test` runs it against a boot keyboard,
one with report IDs and consumer and mouse reports around its keys, and an
N-key rollover bitmap.

What has been run on the board (2026-10-02, ES3N28P): the whole path
against `tools/fake-ble-keyboard.py`, which makes a Linux machine with
BlueZ pose as a keyboard and play a script of key presses. The console found
it, connected, paired, encrypted, read the report map, turned keys into
buttons, launched a cartridge and left it with Esc and with Start and
Select, and paired again after the keyboard side forgot the bond. It has
NOT yet been run with a physical keyboard: the keyboard on the desk did not
show in the scan (none of the 19 devices heard advertised a HID service).
It is a NEWlink NLMS-KB001, a Bluetooth 3.0 keyboard, which is classic
Bluetooth only and can never pair with this chip. A replacement has to say
Bluetooth 4.0 or later, or Bluetooth LE, on the box.

```
python3 tools/fake-ble-keyboard.py "right:200 wait:300 enter:200 wait:4000 esc:200"
```

Each step is a key and the milliseconds it is held, or `wait` and
milliseconds; keys held together are joined with `+`, as in `right+z:500`.
It needs BlueZ, python3-dbus and python3-gi, and the adapter unblocked and
powered (`rfkill unblock bluetooth`, `bluetoothctl power on`).

## The serial pad

The way to play while the console is on the USB cable and there is no
Bluetooth LE keyboard: `tools/serial-pad.py` turns the computer's keyboard
into the pad over the same cable. It is played with both hands: the arrows
are the D-pad and the left hand has the buttons.

| Key | Button |
| --- | --- |
| the arrows | the D-pad |
| A or Z | A |
| S or X | B |
| D or C | C |
| F or V | D |
| Enter or Space | Start |
| Backspace or Tab | Select |
| Esc | home |
| M | mute |
| F12 | the frame over serial |
| Ctrl-C | leave |

This is not the Bluetooth keyboard's map above: W A S D do not move here,
so that A S D F can be buttons. It works on both boards and adds to whatever
else is the pad.

```
python3 tools/serial-pad.py                        play from this terminal
python3 tools/serial-pad.py --log board.log        and keep what the board prints
python3 tools/serial-pad.py --script "right:150 wait:400 enter:200"
```

Holding a direction with one hand while pressing buttons with the other
needs the keyboard's real state, and a terminal does not pass it on: it
says a key went down, never that it came up, and repeats only the last key
pressed. So the tool takes the state from the first of these it has, and
says which when it starts:

1. the kitty keyboard protocol, where the terminal speaks it (kitty, foot,
   WezTerm, Ghostty, Alacritty), which reports every press and release;
2. the X server, in an X11 session: the keys that are down are read from it
   (`XQueryKeymap`) many times a second, while the window the tool was
   started in has the focus. GNOME Terminal on X11 works this
   way;
3. otherwise (Wayland with a plain terminal, or over SSH) a key counts as
   held for `--hold` seconds after each press or repeat, 0.14 by default.
   Taps work; two keys at once do not.

This tool does not run on Windows.

`--script` plays steps instead of reading the keyboard: a key name and the
milliseconds it is held, or `wait` and milliseconds, keys held together
joined with `+`; the names are the pad's own (`a` is button A here). `--port`
is `/dev/ttyACM0` by default. It needs no pyserial, and opening or closing
the port does not reset the board.

The firmware side is in `main/hal_input.c`. The pad sends the held mask as a
line, a tilde and four hex digits: the ten buttons in the bits of
`con.held` (`~0010` is A, `~0200` D), bit 12 home, bit 13 mute, bit 14 the
frame over serial. Until 2026-11-08 the line had three digits with home,
mute and the frame on bits 9 to 11; D took bit 9, and the firmware now
ignores a three digit line, so an old copy of the tool presses nothing
rather than the wrong button. It sends the line again every 100 ms while anything is held, and the
firmware drops a mask it has not heard for 400 ms, so a bridge that dies
cannot leave a button down. The board's output goes to `--log` while the
pad runs, not to the terminal, and the pad holds the port, so the monitor
and `tools/sd-sync.py` cannot be open at the same time. For a picture, run
the pad with `--log`, press F12, and give the log to `tools/board-shot.py`.

Tested on the ES3N28P on 2026-10-02: a cartridge launched and played, a
frame taken with F12, home with Esc.

## Sound

`console/snd.h` is the shim's `con.snd` in C: `snd_note`, `snd_seq` with
`snd_row_t` rows, `snd_engine`, `snd_silence`, the music calls and
`snd_set_muted`. The music calls play a track from the SD card (see The
music). A cartridge schedules
in ticks and never sees a sample. The shell calls `snd_tick` once per tick,
after the cartridge's update (a C cartridge never calls it), and
`snd_reset` at launch and on the way home. The calls go into a ring, and
`snd_mix` drains it on the audio task and renders 22.05 kHz mono: two pulse
channels with four duty widths (1/8, 1/4, 1/2, 3/4), a triangle, noise,
the shim's three envelopes (flat, decay, pluck) and its peak of 0.17 of
full scale per channel. On the host nothing drains the ring, so a replay is
silent, as it is in the emulator. `make -C firmware/host snd-test` renders
notes through the mixer and measures pitch, level, decay and a sequence's
timing.

On the ES3N28P, `main/hal_audio.c` sets the ES8311 up over I2C with
`esp_codec_dev` and runs the mixer on a task on core 0, 256 samples (11.6
ms) a turn. The I2S DMA holds about 46 ms, so an effect is heard within
three ticks. The volume is `HOCUS_VOLUME` in `pins.h`, 75 per cent. The three
notes as the menu appears are the quickest proof that the speaker works.
The DevKitC has no I2S pins in `pins.h`, and `hal_audio` does nothing there.

With `HOCUS_AUDIO_SELFTEST` set to 1 in `pins.h` the firmware plays a 1 kHz
square at boot and listens with the board's microphone, once with the
amplifier pin low and once with it high, and logs the 1 kHz power it heard
each time. On 2026-10-02 that was 1.16e+12 with the pin low and 3.26e+06
with it high, which settled the pin's polarity and proved the codec, the
amplifier and the speaker at once. It is 0 in a normal build.

## The music

Settled on 2026-10-02: the music lives
on the console's microSD card, full length, as IMA ADPCM in a WAV file,
mono, 22.05 kHz, four bits a sample. That is about 11 KB a second. The card
holds:

```
/sd/hocuspocket/<cartridge id>/<track>.wav     a cartridge's music
/sd/hocuspocket/shell/menu.wav                 the menu's
```

`<track>` is the last part of the name the cartridge gives `snd_music`,
with its extension dropped, so "audio/theme.mp3" (what a cartridge
translated from the shim asks for) and "theme" both find `theme.wav`. The
cartridge id is the running cartridge's, and `shell` in the menu. A missing
track is silence and one warning in the log.

`console/snd.c` keeps the shim's music state: whether a track is wanted,
whether it is paused, and a level that walks to its target a step a tick,
in over about half a second and out over the fade the cartridge asks for.
A track that fades right out is wound back to its start; a track that
reaches its end loops. There is one stream, so a change of track is not a
crossfade: the old track fades out, then the new one is opened and fades in. The stream is mixed under the chip channels at the
shim's 0.6 of full scale. A muted or paused stream is not read, so it holds
its place. The menu plays `menu` when it appears and when a cartridge goes
home, and fades it out with the picture over the launch fade; `snd_reset`
at launch and at home stops whatever was playing.

`main/hal_sd.c` mounts the card over SDMMC with four data lines (the pins
are in `pins.h`) as FAT at `/sd`. A card it can read is left as it is; one
it cannot mount is formatted, since the card is the console's, for its
music. A reader task on core 0 reads the track a block at a time, decodes it
(`console/adpcm.c`) and keeps a ring of 16,384 samples in PSRAM topped up,
about three quarters of a second, which rides out a slow read. The mixer
takes from the ring and counts the samples it asked for and did not get.
The DevKitC has no SD pins in `pins.h`, so it has no music; it still
builds.

To make the music, `node tools/build-music.js` (it needs ffmpeg, and make
and cc for the check) converts every MP3 the emulator plays, `audio/menu.mp3`
and `games/<id>/audio/*.mp3`, into `firmware/sdcard/hocuspocket/` in the card's
layout, and holds the console's decoder to ffmpeg's on every sample of every
track (`firmware/host/adpcm_test.c`). `firmware/sdcard` is not in git: it is
made from what is. No track ships with this tree yet.

To put it on the card, `python3 tools/sd-sync.py`. The card stays in the
console: the tool sends each file down the USB cable in 4096 byte pieces,
the firmware answers each piece and gives a CRC-32 at the end, and a file
already on the card with the same size and CRC is skipped, so a second run
is quick. Eight tracks, 11.8 MB in all, took 45 seconds, about 265 KB a
second.

```
python3 tools/sd-sync.py                            copy firmware/sdcard where the card lacks it or differs
python3 tools/sd-sync.py --ls hocuspocket           what is on the card
python3 tools/sd-sync.py --rm hocuspocket/my-game/theme.wav
python3 tools/sd-sync.py --df                       the card's size and free space
```

It needs no pyserial, does not reset the board, and holds the port while it
runs. Underneath it are lines starting with `!` that the serial port takes
(`!put`, `!crc`, `!ls`, `!rm`, `!df`, documented in `hal_sd.c`), each
answered by lines starting with `SD: `.

What the log says, under the tag `sd`:

```
I (..) sd: card "SU04G", N MB, N MB free, at 40000 kHz on CLK 38 CMD 40 D0 39 D1 41 D2 48 D3 47
I (..) sd: music: /sd/hocuspocket/shell/menu.wav, N s
W (..) sd: no SD card mounted (<error>): no music
W (..) sd: music: no /sd/hocuspocket/<id>/<track>.wav
W (..) sd: music: <path> is not a mono IMA ADPCM WAV the console can play
W (..) sd: music: <path> is at N Hz, the console plays 22050
W (..) sd: music: N samples short since the last report (the card did not keep up)
```

A shortfall is not counted in a track's first second, when the ring starts
empty, and is reported at most every five seconds.

Measured on the ES3N28P on 2026-10-02. The card on the desk is a 4 GB one
("SU04G"), mounted at 40 MHz as it was and not formatted; the other files on
it were left alone. The right track opened in the menu and in three
cartridges, two of which change track as they go. The board's microphone (`!mic`, below) read 52 to 140 with the
menu's music playing and 21 to 31 with M pressed to mute. Half a minute of
a scrolling game with every strip pushed every frame logged no shortfall from
the card, and the tick and frame rates were unchanged.

A line `!mic` sent down the serial port is answered with `SD: mic N`: the
RMS of what the board's microphone hears over half a second, about its
mean, in 16-bit units (`hal_audio_listen`; -1 on a board with no codec).
With the speaker a few centimetres away it tells whether the console is
making sound, with no ear on the desk.

## What it prints

The ES3N28P, with the line formats from `main.c`, `hal_input.c`,
`hal_video.c`, `hal_audio.c`, `hal_sd.c` and `hal_kbd.c`. Timestamps are left out;
values the board fills in each run are letters (`T`, `F`, `N`, `name`),
and the rest are what an earlier build printed on 2026-10-02, with this
tree's names put in, or follow from `pins.h`.
The Bluetooth lines come when the stack is up, among the others.

```
HOCUS POCKET console firmware
chip: ESP32-S3 rev 2, 2 core(s), flash 16 MB, PSRAM N KB free of 8192 KB
mac: xx:xx:xx:xx:xx:xx
board: ES3N28P
led: WS2812 on GPIO 42 and GPIO -1 (-1: none), blinking mint once a second on whichever the board has
I (..) input: no button pins on this board: the pad is the Bluetooth keyboard, and BOOT is Start (held four seconds: forget the keyboards)
I (..) video: panel read back: ID4 00 93 41, power mode N, MADCTL N, pixel format N: an ILI9341 answered
I (..) video: link test: 0 of 960 pixels wrong at 40 MHz; at 80 MHz N of 16 rounds clean, so 40 MHz
I (..) video: ILI9341 on SPI2 at 40 MHz: SCL 12 SDA 11 CS 10 DC 46 RST -1 BL 45, 15 strips of 16 rows
I (..) audio: ES8311 at 22050 Hz mono: MCLK 4 BCLK 5 LRCK 7 DOUT 8, amplifier on GPIO 1, volume 75
I (..) sd: card "SU04G", N MB, N MB free, at 40000 kHz on CLK 38 CMD 40 D0 39 D1 41 D2 48 D3 47
screen: 320x240 indexed, palette RGB565; shell with 1 of 6 slots filled
tick: 16667 us from esp_timer, loop on core 1
I (..) kbd: Bluetooth LE up, 0 bonded keyboard(s)
I (..) kbd: KEYBOARD: PUT ONE IN PAIRING MODE
shell: boot
tick T frame F: 60 tps 60 fps, update N us max, draw N us max, push N us max, N strips of 900, held 000, free 64 KB internal
shell: menu
I (..) sd: music: /sd/hocuspocket/shell/menu.wav, N s
I (..) kbd: connecting to xx:xx:xx:xx:xx:xx "name"
I (..) kbd: KEYBOARD: CONNECTING NAME
I (..) kbd: KEYBOARD: PAIRING NAME
I (..) kbd: link encrypted
I (..) kbd: ready: 1 input report(s), 2 keyboard field(s) in a 45 byte report map
I (..) kbd: KEYBOARD: NAME
save: no blob for "scarf-trick" in NVS
shell: running "scarf-trick", save blob boot N
```

On the link test line, N is how many rounds at 80 MHz came back clean before
the first that did not. The `ready` line is the fake keyboard's: one input
report, and the modifier bits and the key array in a 45 byte boot layout
map. The DevKitC prints the same lines with `board: DEVKITC`, the input line
naming the nine button pins, the video line `ST7789 on SPI2 at 40 MHz: SCL
12 SDA 11 CS 10 DC 9 RST 14 BL -1`, no panel read back, no link test and no
audio line.

One line a second: the tick and frame counts, the rates over the last
second, the slowest update, draw and push in it, how many strips went over
the wire out of how many were drawn, the button mask and the free internal
RAM. `held` is the ten buttons in hex: `001` is up, `010` A, `080` Start, `200` D.

While no keyboard is connected, every ten seconds the keyboard host adds
what its scan has heard, and a line per device it turned down:

```
I (..) kbd: scanning: N advertisements from N device(s) so far, N with a name, N saying HID
I (..) kbd: seen xx:xx:xx:xx:xx:xx "name" rssi -N HID discoverable appearance 03c1: too far away
```

If nothing it heard says HID, the scanning line is followed by one line per
device: the address, its type, the signal, which kinds of report it sent
(bit 0 connectable, 1 directed, 2 scannable, 3 not connectable, 4 scan
response), its name and its advertisement in hex.

F12 prints the frame the console last drew: `SHOT BEGIN 320 240`, a line
`P` with the 256 palette entries as RGB565 in hex, 1280 lines of base64
holding the 76,800 indices, then `SHOT END`. The game waits the second or
so it takes. `tools/board-shot.py` turns it into a PNG:

```
python3 tools/board-shot.py /dev/ttyACM0 shot.png     wait for the next one on the port
python3 tools/board-shot.py serial.log shot.png       the last one in a saved log
```

## The numbers

Measured with the cartridges the console ran before this repository began,
on the dates given. None has been measured again with this tree's build.

At 240 MHz and 40 MHz SPI on both boards, with the tick at 60 a second
throughout. The DevKitC column is from before Bluetooth and the
cartridges, with the test cartridge, which moves something in ten or
eleven of the fifteen strips every frame, and with the shadow framebuffer
the present kept then; it stands as measured on its date. The ES3N28P
column is with Bluetooth, sound, the serial driver and the present's sums
in place of the shadow; the menu and the RAM figure were taken with three
cartridges linked.

| | DevKitC, GMT020-02, 2026-09-23 | ES3N28P, 2026-10-02 |
| --- | --- | --- |
| tick | 60 a second, held while the display lags | 60 a second |
| push, full frame | 29 to 30 ms, so 30 to 32 frames a second when everything changes | 29.5 to 31.6 ms |
| menu | 60 frames a second: one to three strips change a frame (the blinks), push under 5 ms, draw 3.5 ms | 60 frames a second with four covers, draw 4.9 to 5.2 ms |
| draw, test screen | 3.1 ms with the 32 row layer band (the same draw is 0.05 ms on the laptop) | not measured |
| draw, full screen scroll | 4.7 ms, the 640 by 240 layer copied from PSRAM over the whole screen | not measured |
| push, test screen | 20 to 22 ms with dirty strips, 40 to 44 frames a second | not measured |
| three cartridges that move the whole screen, in play | not measured | update 0.6 to 1.9 ms, draw 2.2 to 4.1 ms, 28 to 32 frames a second |
| a cartridge whose screen mostly stands still, in play | not measured | update 0.4 to 0.7 ms, draw 2.2 to 2.8 ms, 60 frames a second |
| a cartridge that blits two background layers as sprites from PSRAM | not measured | update under 1 ms, draw 11 to 12 ms |
| free internal RAM | 172 KB after the framebuffer, its shadow and the DMA buffers | about 64 KB with five cartridges and the SD card; 115 KB with three, before the card |

In play every cartridge but one was inside the 4 ms `update` and 8 ms `draw`
budgets, with two single moments over them. One cartridge's tick at a
stage's start painted several background bands and took 12 to 14 ms once;
the loop catches the ticks up, so it cost a frame and not a tick. Another's
first draw painted its whole playfield and took 380 ms once. The exception
drew in 11 to 12 ms every frame: its mid and front layers were blitted as
sprites from PSRAM with a transparency test on every pixel, which is the
thing to avoid.

Free internal RAM on the ES3N28P: the Bluetooth stack takes about 73 KB of
it and the serial driver and the serial pad's task about 13 KB. With the
shadow framebuffer and three cartridges linked it was down to 39 KB; the
sums in its place brought it to 115 KB. With five cartridges and the SD
card (its host, FAT and two more tasks) it was about 64 KB.

The full screen scroll (hold C in the console test) is the display link's
worst case: every strip changes every frame, and at 40 MHz that is 30
frames a second with the tick still at 60. The draw itself is well inside
its 8 ms budget even with the layer in PSRAM. A scroller or a camera that
moves the whole screen is that case in play, and ran at 28 to 32 frames a
second. A screen that stands still has most of its strips skipped, and ran
at 60. The display link is what holds the first kind near 30, not the draw,
and the ES3N28P has no parallel bus to offer in place of SPI.

A full frame is 153,600 bytes; at 40 MHz that is 30.7 ms on the wire, which
is what the push measures on both boards. 80 MHz would halve it, and it was
tried on the ES3N28P, which can check its own link: the firmware reads the
panel's ID at boot (over SPI an ILI9341 needs command D9 before it gives up
more than a register's first byte, and ID4 then reads `00 93 41`) and runs
a link test, four rows of noise written at the clock under test, read back
at 4 MHz and compared. At 40 MHz 40 of 40 rounds came back clean. At 80 MHz
about half of the write transactions land and half come back with nearly
every pixel wrong: 49 to 58 clean rounds of 100, whatever the SPI mode (0
or 3) or the chip select's lead (0 to 16 bit times). A single clean round
proves nothing, since one passes about every other boot. So `hal_video.c`
tests 40 MHz (`HOCUS_LCD_HZ`) once and then 80 MHz (`HOCUS_LCD_HZ_FAST`) for up to
16 rounds, and uses 80 only if all 16 are clean; this panel never gets
there and runs at 40. The picture was checked by eye: the right way
up, the colours right. The GMT020-02 has no MISO, so the DevKitC has no
link test and runs at 40 MHz; whether that panel takes 80 has not been
tried. The estimate before any of this was built was 32 full frames a second
at 40 MHz and 60 with dirty strips on a mostly static screen; both are now
measured.

The LED on the DevKitC is driven on both GPIO 38 and GPIO 48, because the
DevKitC-1 v1.0 board has its WS2812 on 48 and the v1.1 board on 38 and
nothing on the module says which; the board on the desk did not blink on 48
alone. The pin with no LED on it drives a data line into nothing, which is
harmless. The ES3N28P has one, on 42.

## When the panel is first wired (DevKitC)

The test screen is built to be read on a panel nobody has seen yet. Build
with `HOCUS_TEST_CART` set (menuconfig, Hocus Pocket console) so that slot 01 is
the console test, and leave `HOCUS_AUTOSTART_SLOT` at 1 so it starts on its
own:

- Nothing at all: check VCC is on 3V3 and the five signal pins against the
  table; then lower `HOCUS_LCD_HZ` to 10 MHz to rule out the wiring's length.
- A picture, but the corner letters TL, TR, BL, BR are in the wrong corners
  or the text is mirrored: flip `HOCUS_LCD_MIRROR_X` and `HOCUS_LCD_MIRROR_Y` in
  `pins.h` until TL is top left, reading normally. `HOCUS_LCD_SWAP_XY` stays 1,
  it is what makes the 240 by 320 panel a 320 by 240 screen.
- Colours look like a negative: flip `HOCUS_LCD_INVERT`. IPS panels of this
  class usually want it on, which is the default.
- The bar marked RED is blue: flip `HOCUS_LCD_BGR`.
- Banding in the grey ramp: the panel is not in 16-bit mode, which would be
  a driver problem, not a wiring one.
- A picture that tears or shows noise: lower `HOCUS_LCD_HZ`.

The hat bounces on its own; the D-pad steers it and A and B change the
background, C puts the scrolling layer over the whole screen, Start and
Select together go home, and the row of ten buttons lights while each is
held with a press count under it. The
press counts and the boot count are in the save blob, so they survive a
reset; the serial line `save: boot N` climbs by one per reset, which is the
save path's proof without a button wired.

## Other things that go wrong

- `/dev/ttyACM0` missing: the cable is in the other USB-C port (the UART
  bridge port shows as `/dev/ttyUSB0` and works for flashing too, with
  `-p /dev/ttyUSB0`), or the cable is power only.
- Permission denied on the port: `sudo usermod -aG dialout $USER`, then log
  out and in.
- Port busy: a monitor, the serial pad, `tools/sd-sync.py` or a serial reader
  is still open on it.
- Flashing fails to connect: hold BOOT, tap RST, release BOOT, flash again;
  the board is then in download mode until the next reset.
- `idf.py` not found: the environment was not sourced in this shell.
- The build says a header is missing from a component: add the component to
  `PRIV_REQUIRES` in `main/CMakeLists.txt`; the error names it.
- `hocus: no internal RAM for the framebuffer` or `video: no DMA memory
  for strip N`, then `abort()` and a reboot loop: a static array too big for
  internal RAM. The test layer's first version, 153 KB in `.bss`, did this.
  Large surfaces go through `con_alloc_big`, which is PSRAM. Internal RAM is
  315 KB in all; the console's own buffers, the framebuffer and the two DMA
  strips, take about 95 KB of it, and Bluetooth about 73 KB.
- A reboot loop in general: read the serial output without the filter; the
  line before `abort() was called` or `Guru Meditation Error` says why, and
  the backtrace can be decoded with `idf.py monitor`, which does it inline.
- No keyboard found: read the `kbd: scanning` lines, every ten seconds
  while nothing is connected. A device the scan heard and turned down has a
  `kbd: seen` line that says why: not connectable, not a HID device, not in
  pairing mode, too far away (weaker than -80 dBm), or not a keyboard, tried
  before. If no device heard says HID, the lines after it list everything
  in the room with its advertisement; a keyboard missing from them is not in
  pairing mode or is a classic Bluetooth one, which this chip cannot hear.
- The keyboard connects and drops: `kbd: dropping the link:` says why (no
  HID service, no report map, a report map with no keys, nothing to
  subscribe to). A failed encryption deletes the stored key so the next try
  pairs afresh; if it keeps failing, hold BOOT four seconds, remove the
  console from the keyboard's own list if it keeps one, and pair again.
- A picture of what the console drew, for a bug report or to check a
  colour without a camera: F12 on the keyboard, then `tools/board-shot.py`
  (see What it prints).
- No sound on the ES3N28P: read the `audio:` and `sd:` lines first. In
  place of the `audio: ES8311 at` line there is a warning that says which
  step failed (no I2C bus, no ES8311 answered on I2C, the ES8311 did not set
  up, the codec did not open). No music with the chip sounds working: the
  `sd:` lines say whether a card was mounted and which file was opened, or
  that it was missing, not playable, or short. Then send `!mic` down the
  serial port: a reading in the tens with the music playing, and lower with
  M pressed, is a speaker that sounds. With the codec up and the speaker
  silent, check M has not muted it, then set `HOCUS_AUDIO_SELFTEST` to 1 in
  `pins.h`, flash, and read the two `1 kHz power` lines: the loud one is the
  amplifier pin's on level, and two equal readings mean the speaker is not
  sounding at all.
- No music and `sd: no SD card mounted`: no card, or one the firmware could
  neither mount nor format. `python3 tools/sd-sync.py --df` prints
  `error no card` in the same case.
- `video: panel read back: ... NOTHING ANSWERED, check the panel`: nothing
  came back over MISO. The link test then fails too and the panel stays at
  40 MHz. A link test with fewer than 16 clean rounds at 80 MHz is what
  this panel always shows, and it costs nothing: the panel runs at 40.
- The serial pad does nothing: another program holds the port (the
  monitor, `tools/sd-sync.py`, a serial reader); close it first.
- Two keys at once do not work on the serial pad (a direction drops while a
  button is pressed): the pad is on its timed hold, because the terminal
  has no kitty protocol and there is no X server to ask (Wayland, SSH). The
  line it prints when it starts says which it is using. On X11 it reads the
  keys only while the window it was started in has the focus.
