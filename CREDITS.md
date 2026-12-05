# Credits

## People

The engine in this repository was written before the repository began, in a private one whose history is not published. This file is where that work is credited. By GitHub handle, in alphabetical order, with the parts the old history shows for each:

- graemejob: the battery gauge and its indicator, power and deep sleep, the I2C bus and the MCP23017 button expander (`firmware/main/hal_batt.c`, `batt_ui.c`, `hal_power.c`, `hal_i2c.c`, `hal_mcp.c`).
- komsky: the console's runtime in C, the display, sound, keyboard, SD card and save drivers, the browser shim, the console's contract and the golden tests.
- socreative: the JavaScript to C compiler (`tools/jsc/`, `firmware/console/jsc_rt.c`), the web shell (`index.html`), the one-command firmware build (`tools/firmware.js`) and the simulator the tests share (`tools/sim-common.js`).

Each person decides how they are named here and what is said about their part. Until they have, the handle stands in.

## Models

Hocus Pocket is made with AI models, and says so. People decide what gets made, test it and answer for it. Models write a great deal of the code, the documents and the games.

- Scarf Trick (`games/scarf-trick/`) was written by Claude (Anthropic) in Claude Code, directed by komsky.
- Curtain Call (`games/curtain-call/`) was written by Claude Sonnet (Anthropic) in Claude Code, in one pass and from the Spellbook alone, as the first test of that document. Its `game.js` and `assets.js` are as that agent left them, and so is its `cart.json` apart from the licence line, which was added afterwards. Its player, `bot.js`, was written afterwards by Claude (Anthropic) in Claude Code. Both were directed by komsky.
- Encore (`games/encore/`) is Curtain Call with a chain bonus and a new shape for every wall. Those changes, the blue curtain and the renaming were made by Claude Opus (Anthropic) in Claude Code, directed by komsky; the rest is Curtain Call's. Its player is Curtain Call's.
- The replay, tape, picture, cart list and layout tools, the starter standard (`docs/STANDARD.md`), `AGENTS.md` and the Spellbook (`spellbook/`) were written by Claude (Anthropic) in Claude Code, directed by komsky.
- The security policy, the maintainers file, `CODEOWNERS`, the issue forms and the pull request template were written by GPT-6 Astra (OpenAI) in Codex, briefed and checked by Claude (Anthropic) in Claude Code, directed by komsky. `CODE_OF_CONDUCT.md` is the Contributor Covenant, adapted as its last lines say.

Every game says what made it in its `cart.json`, under `made_with`.
