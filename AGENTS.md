# For AI agents

This is a Hocus Pocket starter: the repository a person forks to make a game for a pocket console built on an ESP32-S3. One JavaScript file is the game. It runs in the browser as it is, and a compiler in this repository turns the same file into C for the console.

**Read `spellbook/SPELLBOOK.md` before you write anything.** It is the whole machine in one file: the console, the language the compiler accepts, every call a game can make, the commands, and what each failure means. A game written from memory of ordinary JavaScript will not compile here.

## What you are most likely here to do

Make a game, or change one. A game is one folder, `games/<id>/`, and one id in `hocus.json`. The Spellbook has a complete small game to copy (section 4) and the steps in order (section 5).

A new game is these files and no others:

| File | You |
|---|---|
| `games/<id>/cart.json`, `assets.js`, `game.js`, and `bot.js` if the game needs a player | write |
| `hocus.json` | add the id to `carts` by hand, then run `npm run carts` |
| `CREDITS.md`, `README.md` | add the game |
| `games/<id>/tape.json`, `golden.json`, `firmware/cartridges/<id>/`, the three cart lists | made by the tools |

## What to leave alone

`runtime/`, `firmware/console/`, `firmware/main/`, `tools/`, `index.html`, `docs/` and `spellbook/` are the console, its tools and its documents. A game does not need them changed. Files written by a tool (`firmware/cartridges/`, `games/cart-list.js`, each game's `tape.json` and `golden.json`) are made again by that tool and never edited. The other games in `games/` are somebody's finished work: read them, and change them only when asked.

Change the console itself only when the person asks for that, and say so plainly when you do.

## Commands

Run them from the repository's root.

```
npm install                          once
npx playwright install chromium      once, for the browser test
npm run carts                        after changing hocus.json
npm run jsc -- <id>                  compile a game to C. After every change to it
node tools/shot.js <id>              pictures of the game, in shots/. Look at them
node tools/clip.js <id>              a video, a GIF and posters for a post, in clips/
node tools/tape.js <id> "<script>"   record button presses from a script
node tools/tape.js <id> --bot        or from the game's own player, games/<id>/bot.js
node tools/replay.js <id> --write    bless the recording, and hold the C to the JavaScript
npm test                             everything. The one command that proves the repository
npm start                            play in a browser at http://localhost:8080
```

The same commands, as tools over MCP, for an agent that would rather not use a shell: `node tools/mcp.js` serves `compile`, `replay`, `shot` (it returns the pictures), `tape` and `check` over stdio. It finds the repository from its own path, so it can be started from anywhere. In Claude Code, from this folder: `claude mcp add hocus -- node tools/mcp.js`. In Codex: `codex mcp add hocus -- node /path/to/this/repository/tools/mcp.js`.

## How to work here

- **Prove it.** A game is done when `npm test` exits 0 and you have looked at pictures of it. Paste the last lines of the test run in your report. If a step could not run on this machine, say which.
- **Look at it.** The tests prove that a game plays the same in JavaScript and in C. They cannot tell whether it is any good, whether the text fits the screen, or whether the score is right: a sum that is wrong in both passes them all.
- **Say what made it.** Hocus Pocket is built with AI models and is proud of it. Put your model and tool in `made_with` in the game's `cart.json`, and add the game to `CREDITS.md`. If you commit, keep the co-author line your tool adds.
- **Stay local.** Do not push, publish or open a pull request unless the person asks. Sharing is not open yet (Spellbook, section 18).
- **The licence is the person's.** A game's licence is its owner's choice. Do not add `license` to a `cart.json`, or change one, unless the person says which. `LICENSE`, `NOTICE`, `LICENSES/` and `TRADEMARKS.md` stay as they are.
- **Write plainly.** No long dashes in any text file: the lint fails on them. Use a comma, a colon or a full stop.

## Where else to look

| For | Read |
|---|---|
| where everything is, and why | `docs/STANDARD.md` |
| the console's contract | `docs/CONSOLE-SPEC.md` |
| the compiler | `tools/jsc/README.md` |
| building for a board | `docs/BUILDING-FIRMWARE.md`, `firmware/README.md` |
| a complete game | `games/scarf-trick/`, and `games/curtain-call/`, which an agent wrote from the Spellbook alone |
