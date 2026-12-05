# Building the console firmware

The games are written in JavaScript and played in the browser first. When you
want them on the ESP32-S3 handheld, one command turns them into firmware:

```
npm run firmware
```

This guide covers what to install, how that command works, how to flash a board,
and what to do when it stops. For the deep detail of the firmware itself, see
`firmware/README.md`. For the compiler's own rules, see `tools/jsc/README.md`.

## How it fits together

```
games/<id>/game.js  ──►  tools/jsc (the compiler)  ──►  firmware/cartridges/<id>/*.c  ──►  ESP-IDF  ──►  firmware .bin  ──►  the board
     (you edit this)        JavaScript to C              (generated, never edited)        build            flash
```

You only edit the JavaScript. The C in `firmware/cartridges/scarf-trick/` is
written by the compiler and starts with a "GENERATED FILE. DO NOT EDIT." header.

Before it builds anything, the command replays every compiled game through the
laptop's C compiler and compares it with a recording (a "golden"), tick by tick,
in game state and in pixels. If the C would play or draw a single pixel
differently, the build stops and says where. On the machine this was written on
the first ESP-IDF build took 68 seconds, and a whole run after that 19 seconds.

## What you need

| | |
|---|---|
| A Mac or Linux machine | Windows works through WSL. |
| Node.js 20 or newer | Then `npm install` in the repo (it installs Playwright and acorn), and `npx playwright install chromium` once for the browser checks in `npm test`. |
| A C compiler | `xcode-select --install` on a Mac, `sudo apt install build-essential` on Linux. Used for the checks. |
| Python 3 | For the serial tools. Nothing to pip-install. |
| ESP-IDF v6.0.2 | Espressif's toolchain, in `~/esp/esp-idf` (see below). |
| ffmpeg | Only to convert music for the SD card. `brew install ffmpeg` or `sudo apt install ffmpeg`. |
| A board | The LCDWIKI ES3N28P (2.8 inch, speaker, microSD), or the ESP32-S3 DevKitC with the GMT020-02 panel. Wiring is in `firmware/README.md`. |

### Installing ESP-IDF (once)

Or skip this and use the build image below, which carries ESP-IDF and the
rest. Espressif describes its image, the one the build image starts from, as
"intended for building applications and libraries with specific versions of
ESP-IDF" in its [v6.0.2 image guide](https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-guides/tools/idf-docker-image.html).

```
mkdir -p ~/esp && cd ~/esp
git clone -b v6.0.2 --recursive https://github.com/espressif/esp-idf.git
cd esp-idf && ./install.sh esp32s3
```

The firmware command finds it at `~/esp/esp-idf` by itself. If you put it
elsewhere, set `IDF_PATH` to that folder. The first build also fetches three
Espressif components (`led_strip`, `esp_lcd_ili9341`, `esp_codec_dev`), so it
needs the network once.

### Or the build image, with nothing to install

`.devcontainer/` holds the project's build image: ESP-IDF 6.0.2 pinned by
digest, Node 22.23.2 checked against nodejs.org's published SHA-256, the
packages in `package-lock.json`, and the Espressif components at the versions
and hashes in `firmware/dependencies.lock`. VS Code, GitHub Codespaces and
other dev-container tools open the repository in it directly. By hand, with
Docker or Podman:

```
podman build -f .devcontainer/Dockerfile -t hocuspocket-build .
podman run --rm --network=none -v "$PWD":/work -w /work hocuspocket-build \
  bash -c 'cmp package-lock.json /opt/hocus/package-lock.json && node tools/firmware.js --board es3n28p --no-check'
```

The `cmp` refuses a checkout whose lockfile is not the one the image was built
from; rebuild the image after changing either lock file. With the network off,
the build fetches nothing, and it makes the same bytes as a local ESP-IDF
install: on 2026-12-03 both boards' merged images had the same SHA-256 from
the image and from `~/esp/esp-idf` (es3n28p `ce3e40ab…`, devkitc `17e8eb5c…`).
`tools/firmware-check.js` keeps the image's ESP-IDF digest and Node version
equal to `build.yml`'s and to `.devcontainer/.nvmrc`, the Node version the
other workflows install. The image has no browser: for the page checks in
`npm test`, run `npx playwright install --with-deps chromium` in it once.

## Quick start

From the repository's folder:

```
npm install
npm run firmware                       # build for the ES3N28P
npm run firmware -- --flash <port>     # build and flash the board on <port>
```

The board's port is `/dev/cu.usbmodem…` on a Mac (`ls /dev/cu.usbmodem*`) and
`/dev/ttyACM0` on Linux. On Linux, add yourself to the `dialout` group once
(`sudo usermod -aG dialout $USER`, then log out and in) so you can open it.

A successful run ends like this:

```
== building the firmware for es3n28p with ESP-IDF
   built firmware/build-es3n28p/hocuspocket.bin, 0.74 MB of 8 MB (15.7 s)

== done in 19 s
   compiled from your JavaScript just now: scarf-trick
```

## The everyday flow

1. **Work on a game in the browser.** Open `index.html`, or run `npm start` and
   open the address it prints. Change `games/<id>/game.js`, then refresh.
2. **Regenerate its C.** `npm run jsc -- <id>`. A real compile error (something
   jsc cannot turn into C) stops here, with the line and what to write instead.
3. **If you changed how a game looks or plays on purpose,** record its tape and
   bless its golden again, so the check compares against the new behaviour. For
   Scarf Trick: `node tools/tape.js scarf-trick --bot --ticks 5400`, then
   `node tools/replay.js scarf-trick --write`. Look at the game first: blessing
   records whatever it does now.
4. **Check it.** `npm test` runs every check. It fails while a game's C is
   behind its JavaScript, and while either leaves the golden.
5. **When you want it on the console,** run `npm run firmware`, flash, and commit
   the regenerated C under `firmware/cartridges/` with your change.

## `npm run firmware` in detail

| Option | What it does |
|---|---|
| *(none)* | Compile, check, build for the ES3N28P. |
| `--board devkitc` | Build for the DevKitC instead. |
| `--flash <port>` | Flash the board after building. Close the serial pad or any monitor first: only one program can hold the port. |
| `--music` | Also convert the music to the console's format, in `firmware/sdcard/` (needs ffmpeg). |
| `--no-check` | Skip the comparison with the goldens. Faster, but you lose the guarantee. |
| `--games a,b` | Build these games, in this order, instead of the list in `hocus.json`. |
| `--strict-settings` | Every game's settings strict: names, paths and the C prefix from the id, and only the tuning keys from `build` (`tools/jsc/README.md`). |
| `--data <dir>` | Compile each game from `<dir>/<id>.json`, its game data (`node tools/jsc/data.js <id>`), running nothing of the game's. |

The last three are for the catalogue's verified build, which builds games whose authors it does not trust.

That build is `.github/workflows/build.yml`, a reusable workflow a fork calls at a released commit of this repository. It has four jobs: `prepare` makes the game data by running the author's code with no token, `replay` makes pictures for people, `firmware` builds from the games as text and their checked data inside ESP-IDF's container by digest, and `attest` checks that the console built is the workflow's own commit before it signs the image and `build.json`. The scripts it runs are in `tools/verified/`. `tools/check-workflows.js` refuses a cache, an action not pinned to a commit, a container not pinned to a digest, a job without its own permissions and `${{ }}` inside a script, and `tools/verified-check.js` tests the scripts and the workflow's own attest step without GitHub. Both run in `npm test`; actionlint 1.7.12 passes the workflow too. The design, and why each job may do what it does, is in the catalogue's `docs/verified-build.md`.

Every build also writes `firmware/build-<board>/hocuspocket-merged.bin`: the bootloader, the partition table and the app in one file, written to flash at offset 0, and prints its SHA-256. The build is reproducible: `CONFIG_APP_REPRODUCIBLE_BUILD` takes the date, time and paths out of the image, and the version is `package.json`'s, read by `firmware/CMakeLists.txt`, rather than `git describe`. Two builds of the same tree, one in a git checkout and one in a plain copy at another path, gave the same merged image on 2026-12-03. A board's `sdkconfig.<board>` from an older build keeps its old settings, because ESP-IDF reads the defaults only for options a sdkconfig does not set yet: delete it once to pick these up.

Its four steps, which you can also run one at a time:

```
npm run jsc -- --all                     # 1. JavaScript to C for every cartridge with a config
node tools/replay.js scarf-trick         # 2. hold a cartridge's JavaScript and its C to the golden (about 4 s)
cd firmware && source ~/esp/esp-idf/export.sh && ./build.sh es3n28p build   # 3. the ESP-IDF build
./build.sh es3n28p -p <port> flash       # 4. flash
```

## Music and the SD card

The music is not in the firmware. It lives on the board's microSD card, as IMA
ADPCM files the console streams. No track ships with this tree yet. Once there
is one (`audio/menu.mp3` for the menu, `games/<id>/audio/<name>.mp3` for a
cartridge), with the card in the board and the board on USB:

```
npm run build-music     # every MP3 in the repo to the console's format, in firmware/sdcard/ (needs ffmpeg)
npm run sd-sync         # copy firmware/sdcard onto the card over the USB cable, skipping what is already there
```

Without the card the games run with their chip sound effects and no music.

## Playing on the board

The easiest pad is the computer's own keyboard over the USB cable:
`python3 tools/serial-pad.py`. The arrows are the D-pad, A S D F (or Z X C V) are
A, B, C and D, Enter is Start, Esc goes home and M mutes. A Bluetooth LE keyboard
also pairs with the console by itself. For real buttons, wire an MCP23017 button
pad to the ES3N28P's I2C bus, or nine GPIO buttons to the DevKitC
(`firmware/README.md`, Wiring).

To see how fast a game runs, read the stats line the firmware prints over USB
once a second: the tick rate, the frame rate, and the worst update and draw
times. To capture one with nobody at the desk:

```
python3 tools/serial-pad.py --script "right:150 wait:300 enter:60 wait:1200" --log board.log
```

F12 makes the console print the current frame, and
`python3 tools/board-shot.py board.log shot.png` turns it into a PNG.

## What is on the console today

| Slot | Game | Where its C comes from |
|---|---|---|
| 01 | Scarf Trick | compiled from the JavaScript by jsc |

A build with `HOCUS_TEST_CART` set (menuconfig, Hocus Pocket console) puts the
console test in slot 01 and Scarf Trick in 02. The other slots show EMPTY.

The browser's wheel menu is web only for now; the console shows a sliding row
of cards. The image is 0.74 MB for the ES3N28P and 0.58 MB for the DevKitC, in
an 8 MB application partition.

### What has run on a board

The firmware in this tree builds for both boards. It was first flashed on
5 December 2026, to an ES3N28P, by `tools/hil.sh` (below): the board's menu and
Scarf Trick's title screen matched the emulator's with 0 of 76,800 pixels
different, and Scarf Trick's tape of 5,400 ticks gave the golden's pixel roll
(1022985774) and state roll (351427020), with its last frame identical. The
DevKitC has not run this tree yet. The console's code ran on both boards before
this repository began (`firmware/README.md` has those measurements).

The timing on a board is still to measure. Flash, start the serial pad with a
log, play Scarf Trick for a minute, and read the stats lines:

```
python3 tools/serial-pad.py --log board.log
grep -i "draw" board.log | tail -20
```

The stats line has the tick rate, the frames a second, and the worst update and
draw times. The budget is 4 ms for update and 8 ms for draw; a game that redraws
the whole screen is held near 30 frames a second by the display link. Report the
figures and they go into `firmware/README.md`.

## When the build stops

| What it says | What it means and what to do |
|---|---|
| `jsc <game>: … : a … is not in the subset` | The game's JavaScript uses something the compiler cannot turn into C (division with `/`, a decimal number, `switch`, a function used as a value…). The message gives the line and what to write instead. `tools/jsc/README.md` lists the subset. |
| `… does not match its golden` | The C or the JavaScript plays or draws differently from the recording. If you changed the game on purpose, bless its golden again (`node tools/replay.js <id> --write`, after recording a new tape if the rules moved), then rerun. If you did not, and the JavaScript matches while the C does not, it is a compiler bug: keep the output and report it. |
| `cartridge stopped: game.js line N pushes past the room of …` | An array grew past the size jsc gave it. Give that array a `capacity` under `build` in `games/<game>/cart.json`. |
| `jsc check: game.js line N stores …` | A number the JavaScript keeps outgrew 32 bits, found by the replay's second build. Mask it in the JavaScript. |
| `ESP-IDF not found at …` | Install it as above, or set `IDF_PATH`. |
| `the firmware did not build` | The log's path is printed. Most often a stale build folder: delete `firmware/build-<board>/` and rerun. |
| `flashing failed` | Wrong port, or another program (the serial pad, a monitor) holds it. |

## Writing JavaScript the compiler accepts

A game written to the console API (`const con = HOCUS(api)`, as Scarf Trick is)
is nearly always compilable already. The rules that matter:

- Whole numbers only: no decimals, and divide with `con.fx.div` or a shift, never `/`.
- Name your functions (`function step() { … }`). Inline functions are fine in
  set-up code, which jsc runs at compile time, but not in code that runs every tick.
- Objects keep their shape: give every field a value when you create the object.
- Arrays that grow use `push`. An array whose size jsc cannot count gets room for
  16 unless you set a `capacity`.
- Strings are for text on the screen: build them with `+`, compare them with `===`.
- No `switch`, `try`, `for…in`, template strings or `this` yet.
- Two calls with an effect, such as `rng.range` and `input.take`, do not go in one
  branch of `&&`, `||` or `?:`. Put them in separate statements.
- Everything outside the game comes from the console API: drawing, sound, input,
  random numbers, saving.

`npm run jsc -- --check-all` compiles every game without writing anything, and
tells you at once if something is outside the rules.

## Adding a cartridge

A game is one folder, `games/<id>/`, and one line in `hocus.json`. Nothing
else in the repository is edited by hand (`docs/STANDARD.md`).

1. Write `games/<id>/assets.js` and `games/<id>/game.js` (`docs/CARTRIDGE-API.md`
   has a skeleton), and `games/<id>/cart.json`: copy Scarf Trick's and change
   the id, the title, the tagline, who made the game and what it was made with.
2. Add the id to `"carts"` in `hocus.json` and run `npm run carts`. That puts
   the game on the page's menu and in the firmware's slot table, which holds
   six. Play it in the browser.
3. Run `npm run jsc -- <id>` and fix what it reports.
4. Give it a tape, `games/<id>/tape.json`: one number per tick, the buttons
   held in bits 0 to 9 and the presses in bits 16 to 25.
   `node tools/tape.js <id> "wait:60 start right:40 a"` writes one from a
   short script of presses. A game that takes skill has a player of its
   own, `games/<id>/bot.js`, and `node tools/tape.js <id> --bot` asks it
   for the buttons: every game here has one. Then bless the golden
   with `node tools/replay.js <id> --write`.
5. `npm test`, then `npm run firmware`.

Not yet in the compiler: `switch`, inline functions in per-tick code, lookups
by name, arrays that `splice`. A game that needs one of them waits for the
compiler or is written without it.


## The USB bench rig

The bench rig and development tape mode were made with GPT-6 in Codex.
The first flash and all physical checks still belong to the owner. No board
was attached during this work. From the repository root:

```
tools/hil.sh --dry-run
tools/hil.sh --port /dev/ttyACM0 --board es3n28p
tools/hil.sh scarf-trick --tape --port /dev/ttyACM0 --no-flash
tools/hil.sh curtain-call --tape --port /dev/ttyACM0 --no-flash
```

Use `--board devkitc` for the DevKitC. Without `--port`, the script looks
for one `/dev/ttyACM*` or `/dev/cu.usbmodem*` device. With several it asks
which to use. Close the serial pad and any monitor before running it.
`--no-flash` requires a development build already on the board.

With no arguments it checks the generated cartridges, creates reference
pictures, copies the firmware into a fresh temporary directory and builds
with `CONFIG_HOCUS_TAPE=y`. The ordinary release build directories and
configurations stay separate. It flashes, waits up to 30 seconds for the
development handshake, freezes the menu at post-boot tick 141, captures it,
then starts Scarf Trick with an empty RAM save and captures its title before
the first update. It sends the existing serial pad's shot bit and reads the
result with `board-shot.py`. Finally it ends tape mode and restarts the shell.

The browser wheel and the device card menu are different designs. The menu
reference comes from the shared C shell in the host emulator, with the same
compiled slots. It has no keyboard note, sleep hint or battery overlay.
It is a repeatable post-boot frame, not a photograph timed against boot.
The title reference comes from the real JavaScript shim through
`tools/sim-common.js`, as `tools/shot.js` does, with text enabled, at native
320 by 240 size. It draws immediately after creation without feeding a tick.
Both images use the device's RGB565 precision: red and blue lose three low
bits and green loses two. All resulting RGB bytes must match. There is no
pixel tolerance. The script header describes this boundary too.

With `<id> --tape`, each tick waits for an acknowledgement. The final pixel
roll and state roll must equal `games/<id>/golden.json`. The last scheduled
frame must also equal the JavaScript reference in RGB565. A long tape can
take several minutes over USB. Every 600 acknowledged ticks prints progress.
The tape is the clock, and nothing advances while the host waits.

Exit 0 means all comparisons passed. Exit 1 means a comparison failed and
names the screen or rolls. Exit 2 means the board, a tool or setup failed.
A printed temporary directory keeps the serial captures, reference and board
PNGs, and difference PNGs. A difference picture marks changed pixels in
magenta. A roll mismatch may have an equal last picture if an earlier frame
or state differed. `hash.txt` keeps the board's reply and the golden.
`--dry-run` prints commands with `/tmp/hocus-hil.DRY-RUN` and `/dev/BOARD`
as placeholders where needed. It creates no directory, opens no port and
runs no build.

For checks without hardware:

```
node tools/hil/test.js
python3 -B tools/hil/serial-test.py
shellcheck tools/hil.sh
npm test
```

The first builds the shared parser, feeds both real tapes and compares their
rolls, then tests invalid input, sequence errors, D, sparse draws and restart.
It also compiles the parser without the flag and checks that the object has
no tape symbols or protocol strings. It checks that the development binary
does contain `tape_byte`. It is included in `npm test`. The Python check
runs the serial client through a pseudo-terminal connected to that C parser.
It tests still pictures, a tape, a changed palette and an incomplete capture.
It cannot test the board's USB driver or task scheduling.

A release check with ESP-IDF must also inspect the actual outputs:

```
python3 -B tools/hil/check-release.py <release-build-directory> <development-build-directory>
```

With the
ESP-IDF environment active, use `xtensa-esp-elf-nm` on `hocuspocket.elf` and
`strings` on `hocuspocket.bin`: no `tape_byte`, `tape_active`,
`hal_input_tape_byte` or `TAPE READY 1` may appear in a build with
`CONFIG_HOCUS_TAPE` off. The development outputs must contain them. Check a
fresh release configuration, since defaults do not override an existing
saved configuration.

Still to prove on a board: flashing and boot, native USB enumeration and
flow control, FreeRTOS queue hand-off, the absence of extra ticks during
long host pauses, physical buttons being ignored during replay, sound being
muted, NVS saves surviving replay, both sample tapes matching, the RGB565
capture matching the panel, and normal play after `end` or reset. Run the
commands above, pause a manual tape between repeated `@hash count` requests,
press buttons during the pause, and check an existing best score after exit.
Repeat the flash and comparisons on the other supported board before
claiming both have passed. These tests do not measure display frame rate,
update or draw budgets, audio quality, battery behaviour or SD streaming.

Documentation checked on 2026-12-01:

- Espressif's [build system guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/build-system.html#custom-sdkconfig-defaults)
  says, "Files listed first will be applied first." It also says defaults
  apply to a new configuration or values not yet set. The rig therefore uses
  a fresh configuration and lists its development defaults last.
- Espressif's [configuration reference](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/kconfig-reference.html)
  says, "option names are prefixed with `CONFIG_`". `HOCUS_TAPE` in the local
  Kconfig therefore guards the C path as `CONFIG_HOCUS_TAPE`.
- Those stable pages identified themselves as v6.1.1 when fetched. This
  starter and the installed toolchain used here remain on v6.0.2, as the
  earlier setup instructions specify. No toolchain version changed here.
