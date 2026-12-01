#!/usr/bin/env node
/* Plays Scarf Trick with a small bot and writes the tape tools/replay.js
   replays: tools/replays/scarf-trick.tape.json.

     node tools/tape-scarf-trick.js

   Run it after a change to the game's rules, then bless the golden from the
   new tape: node tools/replay.js scarf-trick --write

   The bot reads the game through its __bot hook, finds the shortest way to
   the star (or to the hat, once the pot is worth banking) and holds the pad
   that way. Three times it stops steering until the scarf knots, so the
   tape also covers losing a life, the last life, the curtain and a second
   show. A tape is one number per tick: the buttons held in bits 0 to 9 and
   the presses in bits 16 to 25. */
"use strict";
const fs = require("fs");
const path = require("path");
const SG = require("./sim-common.js");

const TICKS = 5400;                          // a minute and a half
const BLUNDERS = [1500, 2600, 3600];         // the ticks at which the bot lets go of the pad
const BANK_AT = 60;                          // the pot that sends it to the hat
const DIRS = [["up", 0, -1], ["down", 0, 1], ["left", -1, 0], ["right", 1, 0]];
const TITLE = 0, PLAY = 1, KNOT = 2, OVER = 3;

const inst = SG.boot({ scripts: ["games/scarf-trick/assets.js", "games/scarf-trick/game.js"], base: "games/scarf-trick/", name: "scarf-trick" }, {}, { text: true });

/* The first step of the shortest way from the rabbit to (tx, ty), breadth first over the free cells. */
function wayTo(b, tx, ty) {
  const W = b.fw, H = b.fh, from = new Int16Array(W * H).fill(-1), queue = [];
  for (const d of DIRS) {
    if (d[1] === -b.dx && d[2] === -b.dy) continue;            // the rabbit cannot turn back on itself
    const x = b.x + d[1], y = b.y + d[2];
    if (x < 0 || x >= W || y < 0 || y >= H || b.grid[y * W + x]) continue;
    if (x === b.hatX && y === b.hatY && !(tx === b.hatX && ty === b.hatY)) continue;
    from[y * W + x] = DIRS.indexOf(d);
    queue.push(y * W + x);
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], x = i % W, y = (i - x) / W;
    if (x === tx && y === ty) return DIRS[from[i]];
    for (const d of DIRS) {
      const nx = x + d[1], ny = y + d[2], n = ny * W + nx;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H || from[n] >= 0 || b.grid[n]) continue;
      if (nx === b.hatX && ny === b.hatY && !(tx === b.hatX && ty === b.hatY)) continue;
      from[n] = from[i];
      queue.push(n);
    }
  }
  return queue.length ? DIRS[from[queue[0]]] : null;         // no way there: any step that is not a knot
}

const tape = [];
let blunder = false, knots = 0, shows = 0, was = TITLE;
for (let t = 0; t < TICKS; t++) {
  const b = inst.game.__bot();
  let v = 0;
  if (b.mode === KNOT && was !== KNOT) { knots++; blunder = false; }
  if (b.mode === PLAY && was !== PLAY && was !== KNOT) shows++;
  was = b.mode;
  if (BLUNDERS.indexOf(t) >= 0) blunder = true;
  if (b.mode === TITLE || b.mode === OVER) {
    if (t % 120 === 90) v |= 1 << (16 + SG.KEY.start);       // let the card show, then press Start
  } else if (b.mode === PLAY && !blunder) {
    const toHat = b.pot >= BANK_AT;
    const d = wayTo(b, toHat ? b.hatX : b.starX, toHat ? b.hatY : b.starY);
    if (d && !(d[1] === b.dx && d[2] === b.dy)) v |= 1 << SG.KEY[d[0]];
  }
  tape.push(v);
  SG.feed(inst.input, v);
  inst.game.update();
}
const s = inst.cap.stats();
const out = path.join(SG.ROOT, "tools", "replays", "scarf-trick.tape.json");
fs.writeFileSync(out, JSON.stringify({ id: "scarf-trick", ticks: TICKS, sample: 10, drawEvery: 1, query: "", tape: tape }) + "\n");
console.log("tape-scarf-trick: " + TICKS + " ticks -> " + path.relative(SG.ROOT, out) + "; " + shows + " shows, " + knots + " knots, " + s.stars + " stars and " + s.banks + " banks in the last show, score " + s.score + ", best " + s.best);
