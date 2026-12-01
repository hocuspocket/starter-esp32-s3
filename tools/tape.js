#!/usr/bin/env node
/* Writes a game's tape from a short script of button presses.

     node tools/tape.js <id> "wait:60 start right:40 a right+a:20"
     node tools/tape.js <id> "wait:60 start" --random 7 --ticks 3600
     node tools/tape.js <id> "right:30 a wait:10" --repeat 20
     node tools/tape.js <id> --bot --ticks 5400

   A tape is the recording a game is held to (tools/replay.js): one number per
   tick, the buttons held in bits 0 to 9 and the presses in bits 16 to 25. The
   script is steps separated by spaces:

     wait:N        nothing held for N ticks
     right:N       a button held for N ticks; its first tick is also a press
     right+a:N     several at once
     start         a step with no count is a tap: 2 ticks held, then 2 ticks free

   Buttons: up down left right a b c d start select.

     --repeat N    the script N times over
     --random S    after the script, random holds and taps from seed S until --ticks
     --ticks N     the tape's length; the default is the script's own, and 600 at least
     --sample N    how often the replay compares the picture (default 10)

   The game is played while the tape is written, so a script that stops the
   game with an error says at which tick, and the last line gives the game's
   own stats where the recording ends. Then bless it:

     node tools/replay.js <id> --write

   A game that takes skill wants a player, and --bot uses the one in the
   game's own folder, games/<id>/bot.js, in place of a script:

     module.exports = function (see, t) { return { hold: "left+b", press: "a" }; };

   It is called once a tick, before that tick's update, with what the game
   shows a bot and the tick's number. What the game shows is the object its
   __bot hook returns (games/scarf-trick/game.js) or, in a game without that
   hook, the array its stateDigest returns. It answers with the buttons for
   that tick: hold is what input.held reads, press is what input.take and
   input.peek read, and either can be left out. Nothing, for no buttons. The
   same bot writes the same tape every time, as long as it keeps off the clock
   and Math.random. */
"use strict";
const fs = require("fs");
const path = require("path");
const SG = require("./sim-common.js");
const carts = require("./carts.js");

const argv = process.argv.slice(2);
function opt(name, dflt) { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt; }
const VALUED = ["--repeat", "--random", "--ticks", "--sample"];
const plain = argv.filter((a, i) => !a.startsWith("--") && VALUED.indexOf(argv[i - 1]) < 0);
const id = plain[0], BOT = argv.indexOf("--bot") >= 0, script = BOT ? "" : plain[1];
if (!id || script === undefined) { console.error("usage: node tools/tape.js <game id> \"<script>\" [--repeat N] [--random SEED] [--ticks N] [--sample N]\n       node tools/tape.js <game id> --bot [--ticks N] [--sample N]"); process.exit(2); }
if (BOT && plain[1] !== undefined) { console.error("tape: a tape is written by a script or by the game's bot, not by both"); process.exit(2); }
let cfg;
try { cfg = carts.config(id); } catch (e) { console.error("tape: " + e.message); process.exit(2); }

/* the script, as tape values */
function bitsOf(names, step) {
  let b = 0;
  names.split("+").forEach((n) => {
    if (SG.KEY[n] === undefined) { console.error("tape: \"" + step + "\" names no button; the buttons are " + SG.KEYS.join(" ")); process.exit(2); }
    b |= 1 << SG.KEY[n];
  });
  return b;
}
function hold(out, bits, n) { for (let i = 0; i < n; i++) out.push(i === 0 ? bits | (bits << 16) : bits); }
const once = [];
script.split(/\s+/).filter(Boolean).forEach((step) => {
  const m = /^([a-z+]+)(?::(\d+))?$/.exec(step);
  if (!m) { console.error("tape: cannot read the step \"" + step + "\"; write wait:N, a button, or buttons with a count, such as right+a:20"); process.exit(2); }
  if (m[1] === "wait") { for (let i = 0; i < (m[2] === undefined ? 2 : +m[2]); i++) once.push(0); return; }
  const bits = bitsOf(m[1], step);
  if (m[2] === undefined) { hold(once, bits, 2); once.push(0, 0); } else hold(once, bits, +m[2]);
});
const repeat = Math.max(1, +opt("--repeat", 1) | 0);
let tape = [];
for (let r = 0; r < repeat; r++) tape = tape.concat(once);
const seed = opt("--random", null);
let ticks = opt("--ticks", null);
ticks = ticks === null ? (BOT ? 3600 : Math.max(600, tape.length)) : Math.max(1, +ticks | 0);
if (seed !== null && !BOT) {
  /* the console's own generator, so the same seed writes the same tape on every machine */
  let s = (+seed | 0) || 1;
  const rnd = (n) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % n); };
  const PAD = ["up", "down", "left", "right"], ACT = ["a", "b", "c", "d"];
  while (tape.length < ticks) {
    const roll = rnd(10);
    if (roll < 5) hold(tape, 1 << SG.KEY[PAD[rnd(4)]], 4 + rnd(40));
    else if (roll < 8) { hold(tape, 1 << SG.KEY[ACT[rnd(4)]], 2); tape.push(0, 0); }
    else if (roll < 9) hold(tape, (1 << SG.KEY[PAD[rnd(4)]]) | (1 << SG.KEY[ACT[rnd(4)]]), 4 + rnd(20));
    else { hold(tape, 1 << SG.KEY.start, 2); for (let i = 0; i < 20; i++) tape.push(0); }
  }
}
if (!BOT) { while (tape.length < ticks) tape.push(0); tape = tape.slice(0, ticks); }

/* the game's own player, asked once a tick */
let bot = null;
const botFile = path.dirname(cfg.source) + "/bot.js";
if (BOT) {
  try { bot = require(path.join(SG.ROOT, botFile)); } catch (e) { console.error("tape: --bot needs " + botFile + " (" + e.message.split("\n")[0] + ")"); process.exit(2); }
  if (typeof bot !== "function") { console.error("tape: " + botFile + " must set module.exports to a function (see, t)"); process.exit(2); }
}
function botBits(names, t) {
  let b = 0;
  String(names || "").split("+").filter(Boolean).forEach((n) => {
    if (SG.KEY[n] === undefined) { console.error("tape: " + botFile + " answered \"" + n + "\" at tick " + t + ", which names no button; the buttons are " + SG.KEYS.join(" ")); process.exit(2); }
    b |= 1 << SG.KEY[n];
  });
  return b;
}
const DIG = new Int32Array(256);
function seen(inst) {
  if (typeof inst.game.__bot === "function") return inst.game.__bot();
  if (!inst.cap.digest) return null;
  const r = inst.cap.digest(DIG);
  return typeof r === "number" ? DIG.subarray(0, r) : r;
}

/* play it, so a tape that breaks the game is not written */
const inst = SG.boot({ scripts: cfg.assets.concat([cfg.source]), base: path.dirname(cfg.source) + "/", name: id }, {}, { text: true });
for (let t = 0; t < ticks; t++) {
  if (bot) {
    let r;
    try { r = bot(seen(inst), t) || {}; }
    catch (e) { console.error("tape: " + botFile + " stopped at tick " + t + ": " + e.message); process.exit(1); }
    if (typeof r !== "object") { console.error("tape: " + botFile + " answered " + JSON.stringify(r) + " at tick " + t + "; the answer is { hold: \"left+b\", press: \"a\" }, either part or neither, or null"); process.exit(2); }
    tape.push(botBits(r.hold, t) | (botBits(r.press, t) << 16));
  }
  SG.feed(inst.input, tape[t]);
  try { inst.game.update(); inst.game.draw(); }
  catch (e) { console.error("tape: " + id + " stopped at tick " + t + ": " + e.message); process.exit(1); }
}
const sample = Math.max(1, +opt("--sample", 10) | 0);
const file = path.join(SG.ROOT, cfg.tape);
fs.writeFileSync(file, JSON.stringify({ id: id, ticks: ticks, sample: sample, drawEvery: 1, query: "", tape: tape }) + "\n");
let stats = "";
try { if (inst.cap.stats) stats = "; where it ends: " + JSON.stringify(inst.cap.stats()); } catch (e) { stats = ""; }
console.log("tape: " + ticks + " ticks" + (bot ? " played by " + botFile : "") + " -> " + cfg.tape + stats + ". Now: node tools/replay.js " + id + " --write");
