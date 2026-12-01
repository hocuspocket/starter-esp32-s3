#!/usr/bin/env node
/* Pictures of a game, so that whoever is writing it, a person or an AI agent,
   can look at what it draws. A test says the game is the same everywhere; only
   a picture says whether it is right.

     node tools/shot.js <id>               five frames spread over the game's tape
     node tools/shot.js <id> 0 120 900     the frames at those ticks of the tape
     node tools/shot.js <id> --cover       the 46 by 40 menu card, six times its size

   The game is run under node with the real shim and fed games/<id>/tape.json
   (no buttons at all where there is no tape yet). Each picture is the screen at
   twice its size, written to shots/<id>-<tick>.png, a folder git ignores. */
"use strict";
const fs = require("fs");
const path = require("path");
const SG = require("./sim-common.js");
const carts = require("./carts.js");

const argv = process.argv.slice(2);
const id = argv.filter((a) => !a.startsWith("--") && !/^\d+$/.test(a))[0];
if (!id) { console.error("usage: node tools/shot.js <game id> [tick ...] [--cover]"); process.exit(2); }
let cfg;
try { cfg = carts.config(id); } catch (e) { console.error("shot: " + e.message); process.exit(2); }
const spec = { scripts: cfg.assets.concat([cfg.source]), base: path.dirname(cfg.source) + "/", name: id };
const dir = path.join(SG.ROOT, "shots");
fs.mkdirSync(dir, { recursive: true });

if (argv.indexOf("--cover") >= 0) {
  const W = 46, H = 40, SC = 6;
  const inst = SG.boot(spec, {}, { text: true });
  let img = null;
  const ctx = {
    createImageData: function (w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData: function (im) { img = im; }
  };
  inst.def.cover(ctx, 0, 0, W, H, 0, null);
  const rgb = Buffer.alloc(W * SC * H * SC * 3);
  for (let y = 0; y < H * SC; y++) for (let x = 0; x < W * SC; x++) {
    const s = (((y / SC) | 0) * W + ((x / SC) | 0)) * 4, o = (y * W * SC + x) * 3;
    rgb[o] = img.data[s]; rgb[o + 1] = img.data[s + 1]; rgb[o + 2] = img.data[s + 2];
  }
  const file = path.join(dir, id + "-cover.png");
  SG.writePNG(file, W * SC, H * SC, rgb);
  console.log("shot: the menu card -> " + path.relative(SG.ROOT, file));
  process.exit(0);
}

const tapeFile = path.join(SG.ROOT, cfg.tape);
const T = fs.existsSync(tapeFile) ? JSON.parse(fs.readFileSync(tapeFile, "utf8")) : { ticks: 600, tape: [] };
let ticks = argv.filter((a) => /^\d+$/.test(a)).map((a) => +a);
if (!ticks.length) { const n = Math.max(1, T.ticks | 0); ticks = [0, (n >> 2), (n >> 1), n - (n >> 2), n - 1]; }
ticks = Array.from(new Set(ticks)).sort((a, b) => a - b);
const inst = SG.boot(spec, {}, { text: true });
const last = ticks[ticks.length - 1];
const wrote = [];
for (let t = 0; t <= last; t++) {
  try {
    SG.feed(inst.input, t < T.tape.length ? T.tape[t] | 0 : 0);
    inst.game.update();
    if (ticks.indexOf(t) < 0) continue;
    inst.game.draw();
  } catch (e) {
    /* the game threw: say when and where, as a person would want it said */
    const at = /game\.js:(\d+)/.exec(String(e && e.stack));
    console.error("shot: " + id + " stopped at tick " + t + (at ? ", game.js line " + at[1] : "") + ": " + (e && e.message || e));
    process.exit(1);
  }
  const file = path.join(dir, id + "-" + t + ".png");
  SG.snapshot(inst, file, 2);
  wrote.push(path.relative(SG.ROOT, file));
}
console.log("shot: " + wrote.join(", ") + (fs.existsSync(tapeFile) ? "" : " (no tape yet, so no buttons were pressed)"));
