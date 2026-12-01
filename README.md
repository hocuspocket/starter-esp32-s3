# Hocus Pocket

An open pocket console on the ESP32-S3, and what it takes to make games for it:

- the console's runtime in C, with board support for two boards;
- a compiler that turns a game written in a small subset of JavaScript into C;
- a browser emulator that runs the same game file;
- one sample game, Scarf Trick.

A game is written once. The same `game.js` runs in the browser and, compiled, on the console, and a recording of the same button presses gives the same frames on both. The tests hold every cartridge to that.

**Status: early.** The emulator runs and the tests pass. The firmware builds for both boards, and this tree has not been flashed to one yet. No licence has been chosen, so nothing here may be copied or reused yet (see Licence).

## The console

| | |
|---|---|
| Screen | 320 by 240, 256 colours from a palette |
| Clock | 60 ticks a second, and no other clock |
| Sound | four chip channels and one music stream |
| Buttons | ten: a D-pad, A, B, C, D, Start and Select |
| Save | 256 bytes per cartridge |
| Numbers | whole numbers only, with 24.8 fixed point for positions |
| Chip | ESP32-S3 with 16 MB of flash and 8 MB of PSRAM |

`docs/CONSOLE-SPEC.md` is the contract between a cartridge and the console.

## Play it

```
npm install
npm start
```

`npm start` serves this folder at http://localhost:8080. Opening `index.html` straight from the disk works too.

| Key | Button |
|---|---|
| arrows or W A S D | D-pad |
| J K L ; or Z X C V | A B C D |
| Enter or Space | Start |
| Backspace or Tab | Select |
| Esc | back to the menu |
| M, F | mute, full screen |

## Change one number

1. Open `games/scarf-trick/game.js` and change `const LIVES = 3;` to `5`.
2. Reload the page. A show now starts with five lives.

That is the whole loop for working on a game. To carry the change to the console as well:

```
npm run jsc -- scarf-trick                 # write the C again from the JavaScript
node tools/tape-scarf-trick.js             # play the changed game with the bot and record the buttons
node tools/replay.js scarf-trick --write   # bless that recording as the new golden
npm test
```

Until the golden is blessed again, `node tools/replay.js scarf-trick` reports `state diverges at tick 0`. That is the check doing its job: the rules changed, so the old recording no longer describes the game.

## What is here

| Path | What it is |
|---|---|
| `index.html` | the web shell: the menu, the pad and the screen |
| `runtime/console-shim.js` | the console's API in the browser |
| `games/scarf-trick/` | the sample game: `game.js` and `assets.js` |
| `tools/jsc/` | the compiler, JavaScript to C |
| `firmware/console/` | the console's runtime in C: drawing, sound, the shell |
| `firmware/main/` | board support for ESP-IDF, and the main loop |
| `firmware/cartridges/` | the C the compiler writes. Never edited by hand |
| `firmware/host/` | the runtime built on a laptop, for tests |
| `tools/` | the checks, the replay tool, the firmware command and the serial tools |
| `docs/` | the console's contract, how to write a cartridge, how to build the firmware |

## Tests

`npm test` runs, in order:

| Check | What it holds |
|---|---|
| `tools/portlint.js` | a cartridge uses nothing that cannot become C |
| `tools/jsc/cli.js --check-all --strict` | every cartridge compiles, and its C on disk is current |
| `tools/jsc/test/run.js` | the compiler's own tests |
| `tools/golden/shim-check.js` | the emulator's drawing, sound schedule, replay and arithmetic |
| `tools/host-check.js` | the C console's menu and test screen, frame for frame |
| `tools/replay.js scarf-trick` | the game in JavaScript and in C against one recording, every tick |
| `tools/smoke.js` | the page in a real browser, and the same recording replayed there |

They need Node.js 20 or newer, a C compiler and `make`, and `npx playwright install chromium` once.

## Put it on a board

`docs/BUILDING-FIRMWARE.md` is the step-by-step guide, and `firmware/README.md` has the boards, the wiring and the measurements. The short form, with ESP-IDF v6.0.2 installed:

```
npm run firmware                       # compile, check and build for the LCDWIKI ES3N28P
npm run firmware -- --flash <port>     # and flash it
```

## Licence

No licence has been chosen yet. Until a `LICENSE` file is added, no permission to copy, change or reuse this code is given.

## Credits

See `CREDITS.md`.
