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
| `fonts/` | the page | local WOFF2 typefaces, with their sources and conversion in `fonts/README.md` |
| `CREDITS.md` | everyone | who and what made it, models included |
| `LICENSE`, `NOTICE` | everyone | the licence of the console's code, and the notice that goes with it. A fork keeps both |
| `LICENSES/` | everyone | the texts of the other licences used in the repository, each under its short name |
| `package.json` | tools | `npm test` is the one command that proves the repository |
| `tools/build-site.js`, `docs/PUBLISHING.md` | publishers | build the playable site and board manifests, and explain the fork settings |
| `.github/workflows/pages.yml`, `publish.yml`, `firmware.yml`, `build.yml`, `build-image.yml` | automation | the reusable publisher and its caller, the upstream firmware release, the verified build the catalogue trusts, and the build image |
| `release-please-config.json`, `.release-please-manifest.json` | releases | version rules and the last released version |
| `_site/` | generated | the default Pages output, with a generated ignore file; never commit it |

## Community files

Starters carry `SECURITY.md`, `CODE_OF_CONDUCT.md`, `MAINTAINERS`, `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/*.yml` and `.github/pull_request_template.md`. They explain private reporting, conduct, human ownership and how to send a change. `CONTRIBUTING.md` states the contribution terms.

These files are optional in a fork. A fork may use its own maintainers and reporting routes. It does not need the organisation's `CODEOWNERS` to pass the layout check. Optional community paths, when present, must be files. Issue forms live in `.github/ISSUE_TEMPLATE/`.

The platform's own code has no fixed place, because platforms differ. In this starter it is `firmware/` and `runtime/`.

## Automation files

`.github/workflows/` holds GitHub Actions workflows. `.github/dependabot.yml`
sets dependency update rules. `.devcontainer/` holds the build image, which is also
the development container, and `.devcontainer/.nvmrc`, the Node version shared
with CI. These paths are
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
| `console_digest` | the lowercase SHA-256 recorded by `node tools/console-digest.js --write`, as defined below |

## Adding a game edits nothing else

A new game is a new folder and one more id in `carts`. `npm run carts` then writes three lists from `hocus.json`, and nobody edits them by hand:

| Written file | Read by |
|---|---|
| `games/cart-list.js` | the page, for its menu |
| `firmware/cartridges/cart_list.h` | the firmware, for its slot table |
| `firmware/cartridges/cart_list.cmake` | the firmware's build, for its source files |

So a fork that only adds games changes nothing outside `games/`, `firmware/cartridges/`, `hocus.json`, `README.md` and `CREDITS.md`. Two things follow. A fork can take a newer starter without conflicts. And a check can tell a game from a change to the console by looking at which files differ.

## The console digest

`node tools/console-digest.js` prints one lowercase SHA-256. `--list` prints the paths that count, one per line. `--write` records the digest in `hocus.json`. `--check` compares the recorded value with the current digest and exits 1 if it is missing or stale. `npm test` runs the digest's fixture tests and `--check`. The digest names the console as built and shipped. A game addition, release label or test-tool update does not need a refresh. A console change does: track any new files first, then run `node tools/console-digest.js --write` and commit the result with the change.

The file list comes from `git ls-files --stage -z` at the repository root. Untracked files, including ignored build output, never count. A tracked file still counts if an ignore rule later matches it. Every tracked file counts except these exact paths and directory prefixes:

| Excluded | Why |
|---|---|
| `games/` | source games, assets, tapes, goldens and the generated `games/cart-list.js` |
| `firmware/cartridges/` | compiled games and both generated `cart_list.h` and `cart_list.cmake` |
| `shots/` | game pictures, even if a fork tracks them |
| root `README.md` and `CREDITS.md` | adding a game edits both. Their whole contents are excluded, since game descriptions and credits have no fixed line format |
| root `CHANGELOG.md` and `.release-please-manifest.json` | release notes and version records describe a release without changing the console |

All other paths count, including `.github/`, `.gitignore`, `package-lock.json`, the tools, fonts, licences, hardware and documentation. Excluding the README and credits means the digest makes no claim about either file. The catalogue must read those and the games separately. It must compute the digest with a trusted copy of this tool and compare with a released starter; a fork's own claimed value is not evidence.

For `hocus.json`, parse its UTF-8 JSON object and remove the top-level keys `console_digest`, `carts` and `starter_version`. Hash the UTF-8 bytes of `JSON.stringify` of the remaining object, with no indentation or final newline. Key order follows JavaScript's JSON rules; it is not sorted. Changes to any other key count. Formatting and line endings in this JSON file do not count because it is re-serialised.

For `package.json`, remove the root `version` and the test-tool entries in `dependencies`, `devDependencies`, `optionalDependencies` and `peerDependencies`. The list is `TEST_TOOL_PACKAGES` in `tools/console-digest.js`, currently just `playwright`. A test checks that the list agrees with Dependabot's `test-and-lint` patterns and the dependency name in its auto-merge guard. Scripts and every other field still count. Acorn stays in `dependencies`: the compiler uses it to build games. Test tools must stay in `devDependencies`, outside the firmware and site build installs. The agreement test checks this split and the build jobs.

For `package-lock.json`, remove its root `version`. Use the root package entry to find dependencies, then remove that whole entry (`packages[""]`): it mirrors the already hashed `package.json`. npm can add mirrored fields such as `license` when rewriting a lockfile. `npm ci` rejects mismatched dependency requirements. Walk the lockfile's `packages` graph from each root dependency, following those four dependency fields and link targets. Resolve package names from the declaring package through its parent directories. Remove a package entry only if a test tool reaches it and no other root dependency does. This removes Playwright's own dependencies, including optional packages present in the lockfile. Shared packages, entries unreachable from either group and all other lockfile fields stay in. The `dev` flag alone never excludes a package.

Hash both package files as canonical UTF-8 JSON after those removals. Sort object keys recursively with JavaScript's default string sort, keep array order, encode keys and primitive values with `JSON.stringify`, and join them with JSON punctuation. Add no spaces or final newline. Key order, spacing and line endings alone then make no difference. A build dependency, script or other retained value still changes the digest.

For every other included file, hash its working-tree bytes unchanged. Line endings are not normalised, so LF and CRLF produce different digests. Use a checkout that preserves the released bytes. Sort paths by their raw bytes, not by locale or Git's display quoting. For each path, append these fields to a manifest, without headings or separators between records:

```
path bytes NUL lowercase file SHA-256 in ASCII NUL executable flag in ASCII
```

The flag is one byte: `1` for Git index mode `100755`, or `0` for `100644`. It comes from the index so filesystem permission behaviour does not change the result. Stage a mode change before refreshing. The console digest is the SHA-256 of that complete manifest. Empty manifests use SHA-256 of zero bytes. The machine format handles spaces, newlines and non-ASCII path bytes; `--list` is a human display, not the manifest.

An included missing file, unmerged index entry, symlink or submodule fails instead of giving a digest. A regular indexed file replaced by a symlink also fails. This avoids following paths outside the checkout or silently omitting a subtree. Excluded game paths are not inspected.

Git documentation checked on 2026-12-01: [git-ls-files](https://git-scm.com/docs/git-ls-files) says `--stage` shows "mode bits, object name and stage number". Its `-z` option uses NUL termination and leaves paths unquoted. These are the fields and path bytes this tool reads.

npm documentation checked on 2026-12-01: [package-lock.json](https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json/) says `packages` "maps package locations to an object containing the information about that package". It documents the empty root key, dependency fields and link targets used here. [Node's module documentation](https://nodejs.org/api/modules.html#loading-from-node_modules-folders), checked on the same date, says resolution moves to the parent directory "until the root of the file system is reached".

## Browser fonts

`index.html` loads Archivo Black 400, IBM Plex Mono 400 and 600, and IBM Plex Sans 400, 500 and 600 from `fonts/`. No font stylesheet or file comes from another origin. `tools/smoke.js` opens the page from disk and fails on any request outside this checkout, naming its URL. It blocks outside requests, including WebSockets, and has no font exception.

The page's prose uses Latin text. Its arrows and other symbols keep the original font fallback through the same Latin Unicode range in each `@font-face`. The files keep the upstream glyphs and metrics; `fonts/README.md` records the pinned sources, licences and conversion. The font licences are separate from the console and document licences.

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
