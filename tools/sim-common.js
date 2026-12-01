// What every headless runner shares: the shim's tape order and feed, the state
// hash step, the shell's glyphs, PNG snapshots of the framebuffer, and a generic
// boot that loads the real console shim plus a cartridge's scripts into a node vm.
//
// tools/replay.js and a cartridge's tape tool (tools/tape-scarf-trick.js) use it.

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const KEYS = ["up", "down", "left", "right", "a", "b", "c", "start", "select", "d"];   // the tape order: D appended, so old tapes keep their meaning
const KEY = {};
KEYS.forEach(function (k, i) { KEY[k] = i; });
const SHIM = fs.readFileSync(path.join(ROOT, "runtime", "console-shim.js"), "utf8");

/* The shell's 5x7 glyphs, lifted out of index.html, so a headless frame can carry text. */
let GLYPHS = null;
function glyphs() {
  if (GLYPHS) return GLYPHS;
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const m = /const G = (\{[\s\S]*?\n  \});/.exec(html);
  GLYPHS = m ? vm.runInNewContext("(" + m[1] + ")") : {};
  return GLYPHS;
}

/* ===== PNG, for snapshots ===== */
const CRC = (function () {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; }
  return t;
})();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
/* An RGB PNG from a w x h buffer of 3 bytes a pixel. */
function writePNG(file, w, h, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy ? rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3) : raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1); }
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
/* The framebuffer through the palette the cartridge loaded, scaled up. */
function snapshot(inst, file, scale) {
  const sc = scale || 2, W = 320, H = 240, fb = inst.emu.fb(), pal = inst.palette();
  const rgb = Buffer.alloc(W * sc * H * sc * 3);
  for (let y = 0; y < H * sc; y++) {
    for (let x = 0; x < W * sc; x++) {
      const v = fb[((y / sc) | 0) * W + ((x / sc) | 0)], o = (y * W * sc + x) * 3;
      rgb[o] = pal[v * 3]; rgb[o + 1] = pal[v * 3 + 1]; rgb[o + 2] = pal[v * 3 + 2];
    }
  }
  writePNG(file, W * sc, H * sc, rgb);
}

function makeInput() {
  const held = {}, buf = {};
  KEYS.forEach(function (k) { held[k] = false; buf[k] = 0; });
  return {
    held: held, buf: buf,
    take: function (k) { if (buf[k] > 0) { buf[k] = 0; return true; } return false; },
    peek: function (k) { return buf[k] > 0; }
  };
}
/* One tape value: held in bits 0 to 9, presses in bits 16 to 25, the 8 tick press buffer. */
function feed(input, v) {
  const h = v & 1023, k = (v >>> 16) & 1023;
  for (let i = 0; i < KEYS.length; i++) {
    const name = KEYS[i];
    input.held[name] = (h & (1 << i)) !== 0;
    if (input.buf[name] > 0) input.buf[name]--;
    if (k & (1 << i)) input.buf[name] = 8;
  }
}
function fnvStep(h, v) {
  h = Math.imul(h ^ (v & 255), 0x01000193) >>> 0;
  h = Math.imul(h ^ ((v >>> 8) & 255), 0x01000193) >>> 0;
  h = Math.imul(h ^ ((v >>> 16) & 255), 0x01000193) >>> 0;
  h = Math.imul(h ^ ((v >>> 24) & 255), 0x01000193) >>> 0;
  return h >>> 0;
}
// The framebuffer's FNV-1a: the shim's own emu.hashFB(), worked out on this side.
// Inside the vm each Math.imul is a lookup through the sandbox, and a hash of the
// 76,800 bytes takes about 10 ms there against a tenth of one here.
function hashFB(inst) {
  const fb = inst.emu.fb();
  let h = 0x811c9dc5;
  for (let i = 0; i < fb.length; i++) h = Math.imul(h ^ fb[i], 0x01000193);
  return h >>> 0;
}

/* Boot one cartridge in a vm with the real shim.
   spec: { scripts: [paths relative to the repo, run in order], base, name }
   cfg: the dev arguments the cartridge reads through con.arg (dev is always on)
   opts: { text: draw text with the shell's glyphs, save: a save blob, sources: { path: text } to swap a script } */
function boot(spec, cfg, opts) {
  const o = opts || {};
  const ctx = { console: console, Math: Math, Uint8Array: Uint8Array, Int32Array: Int32Array, Int16Array: Int16Array, Uint16Array: Uint16Array,
    Uint32Array: Uint32Array, Int8Array: Int8Array, Error: Error, String: String, Array: Array, Object: Object, JSON: JSON, Number: Number };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(SHIM, ctx, { filename: "console-shim.js" });
  const REAL = ctx.HOCUS;
  if (o.text) ctx.window = { ROM: { font: { glyphs: glyphs() } } };
  const PALB = new Uint8Array(768);
  const cap = { digest: null, stats: null };
  const args = {};
  Object.keys(cfg || {}).forEach(function (k) { args[k] = String(cfg[k]); });
  function WRAP(api) {
    const c = REAL(api);
    const palSet = c.gfx.palSet;
    c.gfx.palSet = function (i, r, g, b) { PALB[(i & 255) * 3] = r & 255; PALB[(i & 255) * 3 + 1] = g & 255; PALB[(i & 255) * 3 + 2] = b & 255; palSet(i, r, g, b); };
    const palLoad = c.gfx.palLoad;
    c.gfx.palLoad = function (arr) {
      if (arr && arr.length === 768 && typeof arr[0] === "number") PALB.set(arr);
      else if (arr) for (let i = 0; i < arr.length; i++) { const e = arr[i]; PALB[(e[0] & 255) * 3] = e[1] & 255; PALB[(e[0] & 255) * 3 + 1] = e[2] & 255; PALB[(e[0] & 255) * 3 + 2] = e[3] & 255; }
      palLoad(arr);
    };
    c.dev = true;
    c.arg = function (name) { return Object.prototype.hasOwnProperty.call(args, name) ? args[name] : null; };
    if (o.save) c.save.write(o.save);
    cap.con = c;
    return c;
  }
  WRAP.cover = REAL.cover; WRAP.emu = REAL.emu;
  WRAP.run = function (g, d, s) { cap.digest = d; cap.stats = s; return g; };
  ctx.HOCUS = WRAP;
  const defs = [];
  ctx.ROM = { register: function (def) { defs.push(def); } };
  (spec.scripts || []).forEach(function (rel) {
    const src = (o.sources && o.sources[rel]) || fs.readFileSync(path.join(ROOT, rel), "utf8");
    vm.runInContext(src, ctx, { filename: rel });
  });
  if (defs.length !== 1) throw new Error((spec.name || "sim") + ": the scripts registered " + defs.length + " cartridges");
  const def = defs[0];
  const input = makeInput();
  const status = { text: "", homed: false };
  const api = { canvas: null, ctx: null, W: 320, H: 240, input: input, font: null, base: spec.base, muted: function () { return true; },
    setStatus: function (t) { status.text = t; }, home: function () { status.homed = true; } };
  const game = def.create(api);
  return { def: def, game: game, input: input, cap: cap, status: status, emu: REAL.emu, ctx: ctx, palette: function () { return PALB; } };
}

/* Run a booted cartridge for ticks, feeding the tape; draws every drawEvery ticks (0 never).
   The state roll is the shim's own: the digest and the generator's state hashed each tick. */
function run(inst, ticks, tape, drawEvery, onTick) {
  const t = tape || [];
  const dig = new Int32Array(256);
  let roll = 0x811c9dc5;
  for (let i = 0; i < ticks; i++) {
    feed(inst.input, i < t.length ? t[i] | 0 : 0);
    inst.game.update();
    if (drawEvery && (i % drawEvery) === 0) inst.game.draw();
    if (inst.cap.digest) {
      const r = inst.cap.digest(dig);
      const buf = (typeof r === "number") ? dig : r, n = (typeof r === "number") ? r : r.length;
      let h = 0x811c9dc5;
      for (let k = 0; k < n; k++) h = fnvStep(h, buf[k] | 0);
      h = fnvStep(h, inst.emu.rngState() >>> 0);
      roll = fnvStep(roll, h);
    }
    if (onTick && onTick(i, inst) === false) break;
  }
  return { stateRoll: roll >>> 0, stats: inst.cap.stats ? inst.cap.stats() : null };
}

module.exports = { ROOT: ROOT, KEYS: KEYS, KEY: KEY, glyphs: glyphs, writePNG: writePNG, snapshot: snapshot, makeInput: makeInput, feed: feed, fnvStep: fnvStep, hashFB: hashFB, boot: boot, run: run };
