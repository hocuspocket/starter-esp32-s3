#!/usr/bin/env node
/* Holds the Spellbook to its word. spellbook/SPELLBOOK.md carries a complete
   small game as three code blocks, and a player for it as a fourth, and tells
   an AI agent to copy them. This takes those blocks out of the document as
   they are, puts them where the document says (games/my-game/), and walks the
   document's own loop: compile, have the player record a tape, write the
   scripted tape, bless the golden, and replay the JavaScript and the C against
   each other. So a change to the compiler or the console that the document has
   not kept up with fails here, and not in front of somebody's agent.

     node tools/check-spellbook.js          what npm test runs
     node tools/check-spellbook.js --keep   leave games/my-game/ in place afterwards, to look at

   It makes games/my-game/ and firmware/cartridges/my-game/ and removes both
   when it is done. A repository that has a game of its own called my-game is
   left alone, with a note. */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const ID = "my-game";
const KEEP = process.argv.indexOf("--keep") >= 0;
const BOOK = path.join(ROOT, "spellbook", "SPELLBOOK.md");
const GAME = path.join(ROOT, "games", ID);
const OUT = path.join(ROOT, "firmware", "cartridges", ID);
const FILES = ["cart.json", "assets.js", "game.js", "bot.js"];
/* A start, some play, and then random buttons: enough to catch stars, miss three and start again. */
const TAPE = ["wait:30 start right:60 left:90", "--random", "2", "--ticks", "1800"];
/* The document's player, which has to do far better than the random buttons' two stars. */
const BOT = ["--bot", "--ticks", "3600"], BOT_MUST_CATCH = 20;

function fail(msg) { console.error("spellbook: " + msg); process.exit(1); }
if (!fs.existsSync(BOOK)) fail("no spellbook/SPELLBOOK.md");
if (fs.existsSync(GAME)) {
  console.log("spellbook: games/" + ID + "/ exists here, so the Spellbook's sample was not rebuilt (rename your game to check it)");
  process.exit(0);
}

/* The block that follows a line naming the file: `games/my-game/<file>`, then a fenced block. */
const text = fs.readFileSync(BOOK, "utf8").replace(/\r\n/g, "\n");
const blocks = {};
for (const f of FILES) {
  const mark = "`games/" + ID + "/" + f + "`\n\n```";
  const at = text.indexOf(mark);
  if (at < 0) fail("no code block for games/" + ID + "/" + f + " (a line naming the file, a blank line, then the block)");
  const start = text.indexOf("\n", at + mark.length) + 1, end = text.indexOf("\n```", start);
  if (end < 0) fail("the block for " + f + " is not closed");
  blocks[f] = text.slice(start, end) + "\n";
}

function run(args) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
  return { ok: r.status === 0, out: ((r.stdout || "") + (r.stderr || "")).trim() };
}
function tidy() {
  if (KEEP) return;
  for (const d of [GAME, OUT]) try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {}
}
process.on("SIGINT", () => { tidy(); process.exit(130); });

let bad = null, last = "", botCaught = 0;
try {
  fs.mkdirSync(GAME, { recursive: true });
  for (const f of FILES) fs.writeFileSync(path.join(GAME, f), blocks[f]);
  const steps = [
    ["compile", ["tools/jsc/cli.js", ID]],
    ["the player's tape", ["tools/tape.js", ID].concat(BOT)],
    ["tape", ["tools/tape.js", ID].concat(TAPE)],
    ["replay", ["tools/replay.js", ID, "--write"]]
  ];
  for (const [name, args] of steps) {
    const r = run(args);
    last = r.out;
    if (!r.ok) { bad = "the sample game in the Spellbook failed at " + name + ":\n" + r.out; break; }
    if (args[2] === "--bot") {
      const m = /where it ends: (\{.*?\})\./.exec(r.out);
      const st = m ? JSON.parse(m[1]) : {};
      botCaught = st.caught | 0;
      if (KEEP) console.log(r.out);
      if (!(botCaught >= BOT_MUST_CATCH) || !(st.shows > 1)) { bad = "the Spellbook's bot.js no longer plays its game: " + r.out; break; }
    }
  }
  /* the tape must have reached the game, or the replay proved nothing */
  if (!bad) {
    const g = JSON.parse(fs.readFileSync(path.join(GAME, "golden.json"), "utf8"));
    if (!g.stats || !(g.stats.shows > 1) || !(g.stats.caught > 0)) bad = "the sample's tape no longer reaches the game: " + JSON.stringify(g.stats);
    else last = "state roll " + g.stateRoll + ", pixel roll " + g.pixRoll + ", " + JSON.stringify(g.stats) + "; its bot.js catches " + botCaught + " stars";
  }
} finally { tidy(); }
if (bad) fail(bad);
console.log("spellbook ok: its sample game compiles and plays the same in JavaScript and in C (" + last + ")");
