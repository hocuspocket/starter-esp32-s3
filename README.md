# Hocus Pocket starter for ESP32-S3

Hocus Pocket is an open pocket console, and a way of making games for it with an AI model. This repository is the starting point for one platform, the ESP32-S3. Fork it, add a game, and the same game runs in a browser and on the console.

In it:

- the console's runtime in C, with board support for two boards;
- a compiler that turns a game written in a small subset of JavaScript into C;
- a browser emulator that runs the same game file;
- three games: Scarf Trick; Curtain Call, which an AI agent wrote from the Spellbook alone as a test of that document; and Encore, Curtain Call with a chain bonus and a new shape for every wall;
- documentation for people in `docs/`, and for AI agents in `AGENTS.md` and `spellbook/`.

A game is written once. The same `game.js` runs in the browser and, compiled, on the console, and a recording of the same button presses gives the same frames on both. The tests hold every game to that.

**Status: early.** The emulator runs and the tests pass. The firmware builds for both boards. This tree was first flashed to an ES3N28P on 5 December 2026, and its menu, Scarf Trick's title and Scarf Trick's whole tape matched the emulator there (`docs/BUILDING-FIRMWARE.md`). The DevKitC has not run it yet. There is no portal to share a game on yet.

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

To put your fork on GitHub Pages, follow [Publish your fork](docs/PUBLISHING.md).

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
npm run jsc -- scarf-trick                           # write the C again from the JavaScript
node tools/tape.js scarf-trick --bot --ticks 5400   # play the changed game with its bot and record the buttons
node tools/replay.js scarf-trick --write             # bless that recording as the new golden
npm test
```

Until the golden is blessed again, `node tools/replay.js scarf-trick` reports `state diverges at tick 0`. That is the check doing its job: the rules changed, so the old recording no longer describes the game.

## Make your own game

A game is one folder, `games/<id>/`, and one line in `hocus.json`.

**With an AI agent.** Open this repository in a coding agent and ask for a game. `AGENTS.md` tells the agent where everything is, and `spellbook/SPELLBOOK.md` is the whole machine in one file: the console, the language the compiler accepts, the commands and the checks.

**By hand.** `docs/CARTRIDGE-API.md` has a skeleton, and "Adding a cartridge" in `docs/BUILDING-FIRMWARE.md` has the steps.

Either way, `npm test` says whether the game is sound: it compiles, and it plays the same in JavaScript, in C and in a real browser.

## What is here

| Path | What it is |
|---|---|
| `hocus.json` | what this repository holds: the platform, the boards and the list of games |
| `games/<id>/` | a game, one folder: `game.js`, `assets.js`, `cart.json`, its tape and its golden, and `bot.js` where a player records the tape. Three are here, `scarf-trick`, `curtain-call` and `encore` |
| `index.html` | the web shell: the menu, the pad and the screen |
| `runtime/console-shim.js` | the console's API in the browser |
| `tools/jsc/` | the compiler, JavaScript to C |
| `firmware/console/` | the console's runtime in C: drawing, sound, the shell |
| `firmware/main/` | board support for ESP-IDF, and the main loop |
| `firmware/cartridges/` | the C the compiler writes. Never edited by hand |
| `firmware/host/` | the runtime built on a laptop, for tests |
| `tools/` | the checks, the cart list, the tape, replay and picture tools, the firmware command and the serial tools |
| `docs/` | for people: the console's contract, how to write a cartridge, how to build the firmware, the starter standard |
| `AGENTS.md`, `spellbook/` | for AI agents: the briefing, and the whole machine in one file |
| `hardware/` | where the case models, the wiring and the parts list go |

`docs/STANDARD.md` says which of these places are the same in every Hocus Pocket starter.

## Tests

`npm test` runs, in order:

| Check | What it holds |
|---|---|
| `tools/check-layout.js` | everything is where the starter standard says |
| `tools/carts.js --check` | the menu and the firmware's slot table match `hocus.json` |
| `tools/portlint.js` | a cartridge uses nothing that cannot become C |
| `tools/jsc/cli.js --check-all --strict` | every cartridge compiles, and its C on disk is current |
| `tools/jsc/test/run.js` | the compiler's own tests |
| `tools/golden/shim-check.js` | the emulator's drawing, sound schedule, replay and arithmetic |
| `tools/host-check.js` | the C console's menu and test screen, frame for frame |
| `tools/replay.js --all` | every game in JavaScript and in C against its recording, every tick |
| `tools/check-spellbook.js` | the sample game in the Spellbook and its player, built from the document's own code and replayed in both forms |
| `tools/smoke.js` | the page in a real browser, and the same recordings replayed there |

They need Node.js 20 or newer, a C compiler and `make`, and `npx playwright install chromium` once.

## Put it on a board

`docs/BUILDING-FIRMWARE.md` is the step-by-step guide, and `firmware/README.md` has the boards, the wiring and the measurements. The short form, with ESP-IDF v6.0.2 installed:

```
npm run firmware                       # compile, check and build for the LCDWIKI ES3N28P
npm run firmware -- --flash <port>     # and flash it
```

## Made with AI

Hocus Pocket is made with AI models, and says so. People decide what gets made, test it and answer for it. Models write a great deal of the code, the documents and the games. Every game's `cart.json` says what made it, and `CREDITS.md` names models beside people.

## Licence

| What | Licence | Its text |
|---|---|---|
| Everything not named in a row below: the console's runtime, the compiler, the emulator, the firmware and the tools | Apache-2.0 | `LICENSE`, with `NOTICE` |
| The documents: every Markdown file outside `hardware/` | CC BY 4.0 | `LICENSES/CC-BY-4.0.txt` |
| The sample games in `games/` with their C in `firmware/cartridges/`, and the code samples inside the documents | MIT-0 | `LICENSES/MIT-0.txt` |
| Everything in `hardware/` | CERN-OHL-W v2 | `LICENSES/CERN-OHL-W-2.0.txt` |
| The fonts in `fonts/` | SIL Open Font License 1.1 | `LICENSES/OFL-ArchivoBlack.txt`, `LICENSES/OFL-IBMPlexMono.txt`, `LICENSES/OFL-IBMPlexSans.txt` |

`CODE_OF_CONDUCT.md` adapts Contributor Covenant 3.0 under CC BY-SA 4.0, as its attribution states. That text is outside the documents licence above.

**Your game is yours.** A game you add to a fork is your own work, and so is the C that the compiler writes from it. The project claims nothing in either. You choose the game's licence and name it with `license` in its `cart.json` (`docs/STANDARD.md`, Licences). You may keep a game closed, and you may sell it.

**What the console's licence asks.** A copy of the console that you pass on keeps `LICENSE` and `NOTICE`, and a file of the console that you changed says that you changed it. A fork has both files already. A firmware file is a copy too, so publish it beside the repository it was built from.

**The name is not in the licences.** Hocus Pocket, as a name and a logo, belongs to the project. `TRADEMARKS.md` says what you may do with it without asking, and calling your game a Hocus Pocket game is one of those things.

**Crediting the documents.** Name Hocus Pocket and link to the starter they came from.

**Sending a change** to the console or its documents: `CONTRIBUTING.md`.

## Credits

See `CREDITS.md`.
