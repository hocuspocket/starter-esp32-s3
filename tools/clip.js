#!/usr/bin/env node
/* Clips of a game for posting: video, a looping GIF and a poster, made from its
   tape, so a post shows exactly what the game does.

     node tools/clip.js <id>                     12 seconds from the start of the tape
     node tools/clip.js <id> --from 600 --seconds 8
     node tools/clip.js <id> --poster 1800       the poster's tick (default: the middle)
     node tools/clip.js <id> --no-video          GIFs and posters only, without ffmpeg

   Files go to clips/, a folder git ignores:

     <id>-16x9.mp4  <id>-9x16.mp4   1920 by 1080 and 1080 by 1920, 30 frames a second
     <id>-16x9.gif  <id>-9x16.gif   960 by 540 and 720 by 1280, 20 frames a second
     <id>-16x9.png  <id>-9x16.png   the posters, at the video sizes
     <id>-card.png                  1200 by 630, for link previews

   Every clip opens with a title card: the game's name, what made it and who,
   from its cart.json. Each game pixel is a square of whole pixels, never
   smoothed. The same tape gives the same bytes every time; the sha256 of each
   file is printed so that can be checked. The video needs ffmpeg; the GIFs and
   pictures are made here, in the game's own colours. */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const SG = require("./sim-common.js");
const carts = require("./carts.js");

const W = 320, H = 240, TICKS_PER_SECOND = 60;
const BG = [22, 24, 26], INK = [247, 248, 245], DIM = [150, 156, 150];
const TITLE_SECONDS = 2;

/* Where the game sits and how big, for each output. */
const LAYOUTS = {
  "16x9": { w: 1920, h: 1080, scale: 4, gx: 320, gy: 60, text: 8 },
  "9x16": { w: 1080, h: 1920, scale: 3, gx: 60, gy: 600, text: 6, captions: true },
  "16x9-gif": { w: 960, h: 540, scale: 2, gx: 160, gy: 30, text: 4 },
  "9x16-gif": { w: 720, h: 1280, scale: 2, gx: 40, gy: 400, text: 4, captions: true },
  card: { w: 1200, h: 630, scale: 2, gx: 40, gy: 75, text: 4, side: true }
};

/* The console's 5 by 7 letters, and the two a credit needs that it lacks. */
const EXTRA = { "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"] };
let FONT = null;
function font() { return FONT || (FONT = Object.assign({}, SG.glyphs(), EXTRA)); }
const textOf = (value) => (Array.isArray(value) ? value.join(", ") : String(value || "")).toUpperCase();

/* The credit beside a share picture, in at most `rows` lines above the address. A credit
   too long for that names only the models ("Claude Opus (Anthropic), in Claude Code, for
   the walls" becomes "CLAUDE OPUS"); the game's page keeps the whole of it. */
function sideCredit(made, cols, rows) {
  const full = wrap("MADE WITH " + textOf(made), cols);
  if (full.length <= rows) return full;
  const names = [];
  for (const m of [].concat(made || [])) { const n = String(m).split(/ \(|, /)[0]; if (!names.includes(n)) names.push(n); }
  return wrap("MADE WITH " + textOf(names), cols).slice(0, Math.max(0, rows));
}

/* Lines of text no wider than `cols` letters, broken at spaces. */
function wrap(text, cols) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && (line + " " + word).length > cols) { lines.push(line); line = word; }
    else line = line ? line + " " + word : word;
  }
  if (line) lines.push(line);
  return lines;
}

/* A picture as one colour per pixel, each colour an index into `colours`. */
function canvas(w, h) { return { w: w, h: h, px: new Uint8Array(w * h) }; }
function fill(c, x, y, w, h, colour) {
  for (let j = Math.max(0, y); j < Math.min(c.h, y + h); j++) c.px.fill(colour, j * c.w + Math.max(0, x), j * c.w + Math.min(c.w, x + w));
}
function text(c, s, x, y, scale, colour) {
  const f = font();
  for (let i = 0; i < s.length; i++) {
    const g = f[s[i]];
    if (!g) continue;
    for (let r = 0; r < 7; r++) for (let k = 0; k < 5; k++) if (g[r][k] === "1") fill(c, x + (i * 6 + k) * scale, y + r * scale, scale, scale, colour);
  }
}
function centred(c, s, y, scale, colour) { text(c, s, ((c.w - (s.length * 6 - 1) * scale) / 2) | 0, y, scale, colour); }

/* The colours of a clip: the three of the frame, then every colour the game shows. */
function palette() {
  const list = [BG, INK, DIM], index = new Map(list.map((rgb, i) => [rgb.join(","), i]));
  return {
    list: list,
    of: function (r, g, b) {
      const key = r + "," + g + "," + b;
      let i = index.get(key);
      if (i === undefined) {
        if (list.length === 256) throw new Error("the clip has more than 256 colours");
        i = list.length; list.push([r, g, b]); index.set(key, i);
      }
      return i;
    }
  };
}

/* The title card, in a layout. */
function titleCard(L, cart) {
  const c = canvas(L.w, L.h), s = L.text, cols = Math.floor((L.w * 0.85) / (6 * s));
  const lines = [[textOf(cart.title), s * 2, 1]];
  if (cart.made_with && cart.made_with.length) lines.push(["MADE WITH " + textOf(cart.made_with), s, 2]);
  if (cart.by && cart.by.length) lines.push(["BY " + textOf(cart.by), s, 2]);
  const rows = [];
  for (const [t, scale, colour] of lines) for (const l of wrap(t, Math.floor(cols * s / scale))) rows.push([l, scale, colour]);
  const height = rows.reduce((n, r) => n + r[1] * 12, 0);
  let y = ((L.h - height) / 2) | 0;
  for (const [l, scale, colour] of rows) { centred(c, l, y, scale, colour); y += scale * 12; }
  centred(c, "HOCUSPOCKET.COM", L.h - s * 7 - s * 8, s, 2);
  return c;
}

/* A frame of play: the game, its pixels scaled by whole numbers, on the layout. */
function playFrame(L, cart, frame, pal) {
  const c = canvas(L.w, L.h), s = L.scale, map = new Uint8Array(256);
  for (let v = 0; v < 256; v++) map[v] = pal.of(frame.pal[v * 3], frame.pal[v * 3 + 1], frame.pal[v * 3 + 2]);
  for (let y = 0; y < H * s; y++) {
    const row = (L.gy + y) * L.w + L.gx, src = ((y / s) | 0) * W;
    for (let x = 0; x < W * s; x++) c.px[row + x] = map[frame.fb[src + ((x / s) | 0)]];
  }
  if (L.captions) {
    for (const [i, l] of wrap(textOf(cart.title), Math.floor(L.w * 0.85 / (6 * L.text))).entries()) centred(c, l, L.gy - L.text * 30 + i * L.text * 10, L.text, 1);
    centred(c, "HOCUSPOCKET.COM", L.gy + H * s + L.text * 14, L.text, 2);
  }
  if (L.side) {
    const x = L.gx + W * s + 40, cols = Math.floor((L.w - x - 40) / (6 * L.text));
    let y = L.gy;
    for (const l of wrap(textOf(cart.title), Math.floor(cols / 2))) { text(c, l, x, y, L.text * 2, 1); y += L.text * 2 * 10; }
    y += L.text * 6;
    const foot = L.gy + H * s - L.text * 7;
    for (const l of sideCredit(cart.made_with, cols, Math.floor((foot - L.text * 6 - y) / (L.text * 10)))) { text(c, l, x, y, L.text, 2); y += L.text * 10; }
    text(c, "HOCUSPOCKET.COM", x, foot, L.text, 2);
  }
  return c;
}

function toRGB(c, list) {
  const out = Buffer.alloc(c.w * c.h * 3);
  for (let i = 0; i < c.px.length; i++) { const rgb = list[c.px[i]]; out[i * 3] = rgb[0]; out[i * 3 + 1] = rgb[1]; out[i * 3 + 2] = rgb[2]; }
  return out;
}

/* ===== GIF: LZW over 8-bit indices, as GIF89a describes it ===== */
function lzw(px) {
  const MIN = 8, CLEAR = 256, END = 257, out = [];
  let size = MIN + 1, next = END + 1, acc = 0, bits = 0;
  const dict = new Map();
  const emit = (code) => { acc |= code << bits; bits += size; while (bits >= 8) { out.push(acc & 255); acc >>>= 8; bits -= 8; } };
  emit(CLEAR);
  let prefix = px[0];
  for (let i = 1; i < px.length; i++) {
    const k = px[i], key = prefix * 256 + k, found = dict.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (next === 4096) { emit(CLEAR); dict.clear(); size = MIN + 1; next = END + 1; }
    else { if (next >= 1 << size) size++; dict.set(key, next++); }
    prefix = k;
  }
  emit(prefix);
  emit(END);
  if (bits > 0) out.push(acc & 255);
  const blocks = [];
  for (let i = 0; i < out.length; i += 255) { const part = out.slice(i, i + 255); blocks.push(part.length, ...part); }
  return Buffer.from([MIN, ...blocks, 0]);
}

/* frames: [{ c: canvas, delay: hundredths }]. Only the rectangle that changed is written. */
function gif(frames, list) {
  const w = frames[0].c.w, h = frames[0].c.h, parts = [];
  const u16 = (n) => [n & 255, n >> 8];
  const table = Buffer.alloc(768);
  list.forEach((rgb, i) => table.set(rgb, i * 3));
  parts.push(Buffer.from("GIF89a"), Buffer.from([...u16(w), ...u16(h), 0xf7, 0, 0]), table);
  parts.push(Buffer.from([0x21, 0xff, 11, ...Buffer.from("NETSCAPE2.0"), 3, 1, 0, 0, 0]));
  let prev = null;
  for (const f of frames) {
    let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1;
    if (prev) {
      x0 = w; y0 = h; x1 = -1; y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (f.c.px[y * w + x] === prev[y * w + x]) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; }
    }
    const rw = x1 - x0 + 1, rh = y1 - y0 + 1, sub = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++) sub.set(f.c.px.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + rw), y * rw);
    parts.push(Buffer.from([0x21, 0xf9, 4, 1 << 2, ...u16(f.delay), 0, 0]));
    parts.push(Buffer.from([0x2c, ...u16(x0), ...u16(y0), ...u16(rw), ...u16(rh), 0]), lzw(sub));
    prev = f.c.px;
  }
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}

/* ===== The game, played from its tape ===== */
function play(id, from, ticks) {
  const cfg = carts.config(id);
  const cart = JSON.parse(fs.readFileSync(path.join(SG.ROOT, "games", id, "cart.json"), "utf8"));
  const T = JSON.parse(fs.readFileSync(path.join(SG.ROOT, cfg.tape), "utf8"));
  const last = Math.min(from + ticks, T.ticks);
  if (from >= last) throw new Error(id + ": the tape is " + T.ticks + " ticks long, so nothing is left after tick " + from);
  const inst = SG.boot({ scripts: cfg.assets.concat([cfg.source]), base: path.dirname(cfg.source) + "/", name: id }, {}, { text: true });
  const every = T.drawEvery || 1, frames = new Map();
  for (let t = 0; t < last; t++) {
    SG.feed(inst.input, t < T.tape.length ? T.tape[t] | 0 : 0);
    inst.game.update();
    if (t % every === 0) inst.game.draw();
    if (t >= from && ((t - from) % 2 === 0 || (t - from) % 3 === 0)) frames.set(t, { fb: Uint8Array.from(inst.emu.fb()), pal: Uint8Array.from(inst.palette()) });
  }
  return { cart: cart, frames: frames, from: from, last: last };
}

function gifOf(L, run) {
  const pal = palette(), frames = [{ c: titleCard(L, run.cart), delay: TITLE_SECONDS * 100 }];
  for (let t = run.from; t < run.last; t += 3) frames.push({ c: playFrame(L, run.cart, run.frames.get(t), pal), delay: 5 });
  return gif(frames, pal.list);
}

function poster(L, run, tick, file) {
  const pal = palette(), c = playFrame(L, run.cart, run.frames.get(tick), pal);
  SG.writePNG(file, c.w, c.h, toRGB(c, pal.list));
}

/* The video, through ffmpeg, with every setting that would vary between runs pinned. */
function video(L, run, file) {
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", L.w + "x" + L.h, "-r", "30", "-i", "-",
      "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-tune", "animation", "-pix_fmt", "yuv420p", "-g", "60", "-threads", "1",
      "-fflags", "+bitexact", "-flags:v", "+bitexact", "-map_metadata", "-1", "-movflags", "+faststart", file];
    const ff = spawn("ffmpeg", args, { stdio: ["pipe", "inherit", "inherit"] });
    ff.on("error", reject);
    ff.on("close", (code) => code === 0 ? resolve() : reject(new Error("ffmpeg stopped with code " + code)));
    (async () => {
      const pal = palette(), card = toRGB(titleCard(L, run.cart), pal.list);
      const write = (buf) => ff.stdin.write(buf) ? null : new Promise((r) => ff.stdin.once("drain", r));
      for (let i = 0; i < TITLE_SECONDS * 30; i++) await write(card);
      for (let t = run.from; t < run.last; t += 2) { const c = playFrame(L, run.cart, run.frames.get(t), pal); await write(toRGB(c, pal.list)); }
      ff.stdin.end();
    })().catch(reject);
  });
}

const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

async function main(argv) {
  const opt = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 ? +argv[i + 1] : fallback; };
  const id = argv.filter((a, i) => !a.startsWith("--") && !["--from", "--seconds", "--poster"].includes(argv[i - 1]))[0];
  if (!id) { console.error("usage: node tools/clip.js <game id> [--from TICK] [--seconds N] [--poster TICK] [--no-video]"); return 2; }
  const from = opt("--from", 0), ticks = Math.round(opt("--seconds", 12) * TICKS_PER_SECOND);
  let run;
  try { run = play(id, from, ticks); } catch (e) { console.error("clip: " + e.message); return 1; }
  let at = opt("--poster", run.from + (((run.last - run.from) / 2) | 0));
  at -= (at - run.from) % 2;
  if (!run.frames.has(at)) { console.error("clip: the poster's tick must be inside the clip, from " + run.from + " to " + (run.last - 1)); return 1; }
  const dir = path.join(SG.ROOT, "clips");
  fs.mkdirSync(dir, { recursive: true });
  const made = [];
  for (const name of ["16x9", "9x16"]) { fs.writeFileSync(path.join(dir, id + "-" + name + ".gif"), gifOf(LAYOUTS[name + "-gif"], run)); made.push(id + "-" + name + ".gif"); }
  for (const name of ["16x9", "9x16", "card"]) { poster(LAYOUTS[name], run, at, path.join(dir, id + "-" + name + ".png")); made.push(id + "-" + name + ".png"); }
  if (!argv.includes("--no-video")) {
    for (const name of ["16x9", "9x16"]) { await video(LAYOUTS[name], run, path.join(dir, id + "-" + name + ".mp4")); made.push(id + "-" + name + ".mp4"); }
  }
  for (const name of made.sort()) console.log(sha256(fs.readFileSync(path.join(dir, name))) + "  clips/" + name);
  console.log("clip: " + id + ", ticks " + run.from + " to " + (run.last - 1) + ", poster at tick " + at);
  return 0;
}

module.exports = { LAYOUTS, lzw, gif, play, gifOf, poster, titleCard, playFrame, palette, toRGB, wrap, sideCredit, sha256 };
if (require.main === module) main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error("clip: " + e.message); process.exit(1); });
