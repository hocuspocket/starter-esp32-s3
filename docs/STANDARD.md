# The starter standard, version 1

A Hocus Pocket starter is a repository for one platform that a person forks to make a game. Every starter, and every fork of one, keeps the same things in the same places, so that a person, an AI agent and the portal all know where to look without being told.

`node tools/check-layout.js` holds a repository to this page, and `npm test` runs it.

## Where things are

| Path | For | What is there |
|---|---|---|
| `README.md` | people | what the repository is, how to play, build and share |
| `docs/` | people | the documentation written for people |
| `AGENTS.md` | AI agents | the briefing an agent reads first. It points at the Spellbook |
| `spellbook/SPELLBOOK.md` | AI agents | the whole machine in one file: the console, the language, the commands, the checks |
| `spellbook/` | AI agents | anything else written for agents |
| `games/<id>/` | both | one folder per game (below) |
| `hardware/` | people | models to print, wiring, the parts list. Optional. If the folder exists, its `README.md` lists what is in it |
| `hocus.json` | tools and the portal | what the repository holds (below) |
| `index.html` | players | the page that plays the games in a browser |
| `CREDITS.md` | everyone | who and what made it, models included |
| `LICENSE`, `NOTICE` | everyone | the licence of the console's code, and the notice that goes with it. A fork keeps both |
| `LICENSES/` | everyone | the texts of the other licences used in the repository, each under its short name |
| `package.json` | tools | `npm test` is the one command that proves the repository |
| `tools/build-site.js`, `docs/PUBLISHING.md` | publishers | build the playable site and board manifests, and explain the fork settings |
| `.github/workflows/build.yml`, `publish.yml`, `firmware.yml` | automation | the reusable publisher, its caller and the upstream firmware release |
| `release-please-config.json`, `.release-please-manifest.json` | releases | version rules and the last released version |
| `_site/` | generated | the default Pages output, with a generated ignore file; never commit it |

## Community files

Starters carry `SECURITY.md`, `CODE_OF_CONDUCT.md`, `MAINTAINERS`, `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/*.yml` and `.github/pull_request_template.md`. They explain private reporting, conduct, human ownership and how to send a change. `CONTRIBUTING.md` states the contribution terms.

These files are optional in a fork. A fork may use its own maintainers and reporting routes. It does not need the organisation's `CODEOWNERS` to pass the layout check. Optional community paths, when present, must be files. Issue forms live in `.github/ISSUE_TEMPLATE/`.

The platform's own code has no fixed place, because platforms differ. In this starter it is `firmware/` and `runtime/`.

## Automation files

`.github/workflows/` holds GitHub Actions workflows. `.github/dependabot.yml`
sets dependency update rules. `.devcontainer/` holds the development container
and `.devcontainer/.nvmrc`, the Node version shared with CI. These paths are
optional in a fork. When present, the two folders must be directories and the
configuration paths must be files. A fork that keeps `test.yml` must also keep
its Node version file.

## A game is one folder

| File | What it is |
|---|---|
| `cart.json` | the game's card: its id, title, tagline, who made it and what it was made with |
| `assets.js` | the palette, the sprites and the tables. It defines one global and registers nothing |
| `game.js` | the game |
| `bot.js` | optional: a player that records the tape, for a game that random buttons cannot play. `node tools/tape.js <id> --bot` asks it for the buttons |
| `tape.json` | a recording of button presses. It is the proof that the game plays the same everywhere, and the moving preview |
| `golden.json` | what that recording must produce, in state and in pixels, on every tick |

Anything else in the folder is ignored by the builds.

```json
{
  "id": "scarf-trick",
  "title": "SCARF TRICK",
  "tagline": "The rabbit runs, the scarf follows",
  "by": ["komsky"],
  "made_with": ["Claude (Anthropic), in Claude Code"],
  "license": "MIT-0",
  "console_spec": 1
}
```

| Key | Meaning |
|---|---|
| `id` | the folder's name: lower case words joined by dashes |
| `title`, `tagline` | what the menu shows. They equal what `game.js` registers, because the portal reads this file without running the game |
| `by` | who made it: names or handles |
| `made_with` | the models and tools that made it. An empty list means it was made by hand. The key is required, so that every game says |
| `console_spec` | the console spec the game is written for |
| `license` | the game's licence, by its short name in the SPDX list, with the key spelled as in `package.json`. The game's owner chooses it. Needed before the game is shared (Licences, below) |
| `build` | optional settings for the compiler (`tools/jsc/README.md`) |

## hocus.json

```json
{
  "standard": 1,
  "platform": "esp32-s3",
  "boards": ["es3n28p", "devkitc"],
  "console_spec": 1,
  "starter_version": "0.1.0",
  "carts": ["scarf-trick", "curtain-call"]
}
```

| Key | Meaning |
|---|---|
| `standard` | the version of this page |
| `platform` | the platform the starter is for |
| `boards` | the boards its builds cover |
| `console_spec` | the console spec its runtime implements (`docs/CONSOLE-SPEC.md`) |
| `starter_version` | the version of the starter this repository is, or was forked from |
| `carts` | the games, in menu order |

## Adding a game edits nothing else

A new game is a new folder and one more id in `carts`. `npm run carts` then writes three lists from `hocus.json`, and nobody edits them by hand:

| Written file | Read by |
|---|---|
| `games/cart-list.js` | the page, for its menu |
| `firmware/cartridges/cart_list.h` | the firmware, for its slot table |
| `firmware/cartridges/cart_list.cmake` | the firmware's build, for its source files |

So a fork that only adds games changes nothing outside `games/`, `firmware/cartridges/`, `hocus.json`, `README.md` and `CREDITS.md`. Two things follow. A fork can take a newer starter without conflicts. And a check can tell a game from a change to the console by looking at which files differ.

## Made with AI, and saying so

Hocus Pocket is built with AI models and is proud of it. That is why `made_with` is required on every game and `CREDITS.md` names models beside people. A game made by hand says so with an empty list.

## Licences

The console's code is under Apache-2.0. `LICENSE` is its text, and `NOTICE` goes with it. A fork carries that code, so it keeps both files.

A game belongs to whoever made it, and so does the C that the compiler writes from it. `license` in the game's `cart.json` names the licence its owner chose, and covers everything in the game's folder. The choice is the owner's. An AI agent asks, and leaves the key out until it has an answer.

A game is not shared without a licence. One that is shared in the open carries one of three, and the text of the licence is in the repository:

| `license` | What it asks of a copy | Where its text is |
|---|---|---|
| `MIT-0` | nothing | `LICENSES/MIT-0.txt`, which the starter has |
| `MIT` | that the notice stays | `games/<id>/LICENSE`, with the owner's name in it |
| `Apache-2.0` | that the licence and the notices stay, and that a changed file says so | `LICENSE` |

The sample games here carry `MIT-0`, so that a game which began as a copy of one has no conditions on it.

Nothing here stops an owner keeping a game closed, or selling it: the console's licence allows both. Such a game is not shared in the open, and the check below is not for it.

## Checking

```
node tools/check-layout.js            the places, the manifest, every game's folder and card
node tools/check-layout.js --share    also LICENSE and NOTICE, and for each game a licence and its text
node tools/check-spellbook.js         the sample game in the Spellbook, built from the document and replayed
```

The second of those matters for the documents written for agents. An agent copies what the Spellbook shows, so the Spellbook's code is compiled and replayed on every test run, and a document that has fallen behind the compiler fails the tests.
