#!/usr/bin/env node
/* Checks tools/clip.js without ffmpeg: the GIF it writes is read back with a
   decoder written here, and each frame's game pixels are compared with the
   game's own framebuffer and palette, played afresh. Run by npm test.

     node tools/clip-check.js */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const clip = require("./clip.js");

/* ===== A GIF reader: enough for what clip.js writes, and strict about the rest ===== */
function readGIF(buf) {
  assert.strictEqual(buf.toString("latin1", 0, 6), "GIF89a", "a GIF89a header");
  const w = buf.readUInt16LE(6), h = buf.readUInt16LE(8), flags = buf[10];
  assert(flags & 0x80, "a global colour table");
  const size = 2 << (flags & 7);
  const table = buf.subarray(13, 13 + size * 3);
  let at = 13 + size * 3, delay = 0;
  const screen = new Uint8Array(w * h), frames = [];
  for (;;) {
    const b = buf[at++];
    if (b === 0x3b) break;
    if (b === 0x21) {
      const label = buf[at++];
      if (label === 0xf9) delay = buf.readUInt16LE(at + 2);
      for (let n = buf[at++]; n; n = buf[at++]) at += n;
      continue;
    }
    assert.strictEqual(b, 0x2c, "an image descriptor at byte " + (at - 1));
    const x = buf.readUInt16LE(at), y = buf.readUInt16LE(at + 2), rw = buf.readUInt16LE(at + 4), rh = buf.readUInt16LE(at + 6);
    assert.strictEqual(buf[at + 8] & 0x80, 0, "no local colour table");
    at += 9;
    const min = buf[at++], data = [];
    for (let n = buf[at++]; n; n = buf[at++]) { for (let i = 0; i < n; i++) data.push(buf[at + i]); at += n; }
    const px = unlzw(data, min, rw * rh);
    for (let j = 0; j < rh; j++) screen.set(px.subarray(j * rw, (j + 1) * rw), (y + j) * w + x);
    frames.push({ px: Uint8Array.from(screen), delay: delay });
  }
  return { w: w, h: h, table: table, frames: frames };
}

function unlzw(data, min, count) {
  const CLEAR = 1 << min, END = CLEAR + 1, out = new Uint8Array(count);
  let size = min + 1, pos = 0, bit = 0, prev = -1, dict = [];
  const reset = () => { dict = []; for (let i = 0; i < CLEAR; i++) dict.push([i]); dict.push(null, null); size = min + 1; prev = -1; };
  reset();
  for (;;) {
    let code = 0;
    for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
    if (code === CLEAR) { reset(); continue; }
    if (code === END) break;
    let entry;
    if (code < dict.length) entry = dict[code];
    else { assert.strictEqual(code, dict.length, "a code past the table"); entry = dict[prev].concat(dict[prev][0]); }
    if (prev >= 0 && dict.length < 4096) dict.push(dict[prev].concat(entry[0]));
    for (const v of entry) out[pos++] = v;
    if (dict.length === 1 << size && size < 12) size++;
    prev = code;
  }
  assert.strictEqual(pos, count, "the frame has every pixel");
  return out;
}

/* ===== The checks ===== */
const id = "scarf-trick";
const run = clip.play(id, 300, 90);

// 1. LZW round trip on awkward input: one colour, all colours, past the 4096-code table.
for (const px of [new Uint8Array(5000), Uint8Array.from({ length: 70000 }, (_, i) => (i * 7919) % 256), Uint8Array.from({ length: 3 }, (_, i) => i)]) {
  const enc = clip.lzw(px), data = [];
  for (let at = 1, n = enc[at++]; n; n = enc[at++]) { for (let i = 0; i < n; i++) data.push(enc[at + i]); at += n; }
  assert.deepStrictEqual(unlzw(data, enc[0], px.length), px, "LZW round trip of " + px.length + " pixels");
}

// 2. The GIFs: the same bytes twice, the title card first, then every third tick of play.
for (const name of ["16x9-gif", "9x16-gif"]) {
  const L = clip.LAYOUTS[name];
  const a = clip.gifOf(L, run), b = clip.gifOf(L, clip.play(id, 300, 90));
  assert.strictEqual(clip.sha256(a), clip.sha256(b), name + ": the same bytes from the same tape");
  const g = readGIF(a);
  assert.deepStrictEqual([g.w, g.h], [L.w, L.h], name + ": size");
  assert.strictEqual(g.frames.length, 1 + 30, name + ": the title card and 30 frames of play");
  assert.strictEqual(g.frames[0].delay, 200, name + ": the title card holds for two seconds");
  assert(g.frames.slice(1).every((f) => f.delay === 5), name + ": play at 20 frames a second");
  const ink = g.frames[0].px.some((v) => g.table[v * 3] === 247 && g.table[v * 3 + 1] === 248);
  assert(ink, name + ": the title card carries text");
  // Each game pixel is an s by s square of exactly its palette colour, read from the game itself.
  for (let k = 1; k < g.frames.length; k++) {
    const t = run.from + (k - 1) * 3, f = run.frames.get(t), px = g.frames[k].px, s = L.scale;
    for (let y = 0; y < 240; y++) for (let x = 0; x < 320; x++) {
      const v = f.fb[y * 320 + x], want = [f.pal[v * 3], f.pal[v * 3 + 1], f.pal[v * 3 + 2]];
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
        const c = px[(L.gy + y * s + j) * L.w + L.gx + x * s + i];
        if (g.table[c * 3] !== want[0] || g.table[c * 3 + 1] !== want[1] || g.table[c * 3 + 2] !== want[2]) {
          assert.fail(name + ": tick " + t + ", game pixel " + x + "," + y + " is not its own colour");
        }
      }
    }
  }
}

// 3. The posters: the same PNG bytes from the same tape, at every layout that has one.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clip-check-"));
  try {
    for (const name of ["16x9", "9x16", "card"]) {
      const a = path.join(dir, name + "-a.png"), b = path.join(dir, name + "-b.png");
      clip.poster(clip.LAYOUTS[name], run, 330, a);
      clip.poster(clip.LAYOUTS[name], clip.play(id, 330, 1), 330, b);
      assert(fs.readFileSync(a).equals(fs.readFileSync(b)), name + ": the same poster bytes from the same tape");
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// 4. The credit beside a share picture fits above the address: whole when it can, the models'
// names when it cannot, and never more lines than the room.
{
  const long = ["Claude Sonnet (Anthropic), in Claude Code, for Curtain Call, which it is built on", "Claude Opus (Anthropic), in Claude Code, for the chain bonus and the wall shapes"];
  assert.deepStrictEqual(clip.sideCredit(["Claude Sonnet (Anthropic), in Claude Code"], 26, 7), ["MADE WITH CLAUDE SONNET", "(ANTHROPIC), IN CLAUDE", "CODE"], "a credit that fits is whole");
  assert.deepStrictEqual(clip.sideCredit(long, 26, 7), ["MADE WITH CLAUDE SONNET,", "CLAUDE OPUS"], "a long credit names the models");
  assert(clip.sideCredit(long, 26, 1).length <= 1, "never more lines than the room");
  /* the card's own room beside a one-line title: 18 columns, 6 rows */
  for (const g of JSON.parse(fs.readFileSync(path.join(__dirname, "..", "hocus.json"), "utf8")).carts) {
    const cart = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "games", g, "cart.json"), "utf8"));
    const lines = clip.sideCredit(cart.made_with, 18, 6);
    assert(lines.length >= 1 && lines.length <= 6, g + ": its card credit fits");
  }
}

// 5. The run sampled the ticks the video and the GIF need, and no others.
assert.deepStrictEqual([...run.frames.keys()].filter((t) => (t - run.from) % 2 && (t - run.from) % 3), [], "only ticks the clips use");
console.log("clip-check: " + id + ", GIFs read back and every game pixel matched, at 16:9 and 9:16; LZW round trips; the same GIF and poster bytes twice");
