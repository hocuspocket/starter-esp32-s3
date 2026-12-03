#!/usr/bin/env node
/* A cartridge held to its golden replay, twice: as JavaScript under the real
   console shim, and as the C tools/jsc wrote for the console.

     node tools/replay.js <id>            both against games/<id>/golden.json
     node tools/replay.js --all           every game listed in hocus.json (npm test)
     node tools/replay.js <id> --write    bless the golden from the JavaScript run, then check the C
     node tools/replay.js <id> --c=DIR    the C in DIR instead of firmware/cartridges/<id>/

   The tape is games/<id>/tape.json: { ticks, sample, drawEvery, query, tape }.
   tape holds one number per tick: the buttons held in bits 0 to 9 and the
   presses in bits 16 to 25, in the order up, down, left, right, A, B, C,
   Start, Select, D. Each tick both sides feed the tape, run update, draw
   (every tick when drawEvery is 1, else only the sampled ones) and hash the
   framebuffer, then hash the cartridge's digest with the generator's state.
   The golden keeps every sample-th hash of each list and a roll over all of
   them. The C is built with the laptop's compiler from firmware/cartridges/<id>/
   and tools/jsc/host/replay_main.c, plain and with -DJSC_CHECK, which stops on
   a number that does not fit an int32. The menu cover is compared as well.

   Every cartridge's settings name this as its "verify" command, so npm run firmware
   will not build a console whose C plays or draws differently from the browser.
   Skips the C half, with a note, on a machine with no cc. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const SG = require("./sim-common.js");
const carts = require("./carts.js");

const ROOT = path.resolve(__dirname, "..");
const CON = path.join(ROOT, "firmware", "console");
const argv = process.argv.slice(2);
const WRITE = argv.includes("--write");
const C_FROM = (argv.find((a) => a.startsWith("--c=")) || "").slice(4);   // replay the C in this folder instead
if (argv.includes("--all")) {
  /* one run per game, each in its own process, so one game's failure does not hide the next */
  let failed = 0;
  for (const one of carts.list()) if (spawnSync(process.execPath, [__filename, one], { stdio: "inherit" }).status !== 0) failed++;
  process.exit(failed ? 1 : 0);
}
const id = argv.filter((a) => !a.startsWith("--"))[0];
if (!id) { console.error("usage: node tools/replay.js <cartridge id> [--write] [--c=DIR] | --all"); process.exit(2); }
let cfg;
try { cfg = carts.config(id); } catch (e) { console.error("replay: " + e.message); process.exit(2); }
const tapePath = path.join(ROOT, cfg.tape);
const goldenPath = path.join(ROOT, cfg.golden);
if (!fs.existsSync(tapePath)) { console.error("replay: no tape at " + cfg.tape + "; write one with node tools/tape.js " + id + " \"<script>\""); process.exit(2); }
const T = JSON.parse(fs.readFileSync(tapePath, "utf8"));
const g = { ticks: T.ticks | 0, sample: (T.sample | 0) || 1, drawEvery: T.drawEvery ? 1 : 0, query: T.query || "", tape: T.tape || [] };
const spec = { scripts: cfg.assets.concat([cfg.source]), base: path.dirname(cfg.source) + "/", name: id };
const args = {};
g.query.split("&").forEach((kv) => { const m = /^([^=]+)=(.*)$/.exec(kv); if (m) args[m[1]] = m[2]; });
const COVER_TICKS = [0, 16, 37, 95, 160, 1234];
const COVER_W = 46, COVER_H = 40;
let bad = 0;

/* ---------- the JavaScript, under node with the real shim ---------- */
function runJS() {
  const inst = SG.boot(spec, args, { text: true });
  const dig = new Int32Array(256);
  const out = { state: [], pix: [], stateRoll: 0x811c9dc5, pixRoll: 0x811c9dc5 };
  for (let t = 0; t < g.ticks; t++) {
    SG.feed(inst.input, t < g.tape.length ? g.tape[t] | 0 : 0);
    inst.game.update();
    const sample = (t % g.sample) === 0;
    if (g.drawEvery || sample) {
      inst.game.draw();
      const ph = SG.hashFB(inst);
      out.pixRoll = SG.fnvStep(out.pixRoll, ph);
      if (sample) out.pix.push(ph);
    }
    const r = inst.cap.digest(dig);
    const buf = typeof r === "number" ? dig : r, n = typeof r === "number" ? r : r.length;
    let h = 0x811c9dc5;
    for (let k = 0; k < n; k++) h = SG.fnvStep(h, buf[k] | 0);
    h = SG.fnvStep(h, inst.emu.rngState() >>> 0) >>> 0;
    out.stateRoll = SG.fnvStep(out.stateRoll, h);
    if (sample) out.state.push(h);
  }
  out.stateRoll >>>= 0; out.pixRoll >>>= 0;
  out.stats = inst.cap.stats ? inst.cap.stats() : null;
  return out;
}
/* The menu card as the shim's cover wrapper puts it on the page, as hex RGB. */
function coverJS(tick) {
  const inst = SG.boot(spec, args, { text: true });
  let img = null;
  const ctx = {
    createImageData: function (w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData: function (im) { img = im; }
  };
  inst.def.cover(ctx, 0, 0, COVER_W, COVER_H, tick, null);
  const out = Buffer.alloc(COVER_W * COVER_H * 3);
  for (let i = 0; i < COVER_W * COVER_H; i++) { out[i * 3] = img.data[i * 4]; out[i * 3 + 1] = img.data[i * 4 + 1]; out[i * 3 + 2] = img.data[i * 4 + 2]; }
  return out.toString("hex");
}

/* ---------- the C, through the generic harness ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "replay-" + id + "-"));
function buildC(check) {
  const dir = C_FROM ? path.resolve(C_FROM) : path.join(ROOT, cfg.out);
  const header = fs.readFileSync(path.join(dir, cfg.header), "utf8");
  const stats = /\bint (\w+_stats)\(/.exec(header);
  const src = [path.join(ROOT, "tools", "jsc", "host", "replay_main.c"), path.join(dir, cfg.game)]
    .concat(Object.keys(cfg.assetGlobals).map((k) => path.join(dir, cfg.assetGlobals[k])))
    .concat(["console.c", "snd.c", "jsc_rt.c"].map((f) => path.join(CON, f)));
  const exe = path.join(tmp, id + (check ? "-check" : ""));
  const cc = ["-O1", "-std=c99", "-Wall", "-Wextra", "-Werror=trigraphs", "-fwrapv", "-I" + CON, "-I" + dir, "-DCART=" + cfg.symbol, "-DCART_H=\"" + cfg.header + "\""]
    .concat(stats ? ["-DSTATS=" + stats[1]] : [], check ? ["-DJSC_CHECK"] : [], ["-o", exe], src);
  const r = spawnSync("cc", cc, { encoding: "utf8" });
  if (r.error && r.error.code === "ENOENT") return null;
  if (r.status !== 0 || /warning/.test(r.stderr)) { console.error("replay " + id + ": the C does not build clean\n" + r.stderr); bad++; return false; }
  return exe;
}
function runC(exe, covers) {
  const b = Buffer.alloc(g.ticks * 4);
  for (let t = 0; t < g.ticks; t++) b.writeUInt32LE((t < g.tape.length ? g.tape[t] : 0) >>> 0, t * 4);
  const tf = path.join(tmp, id + ".tape");
  fs.writeFileSync(tf, b);
  const a = [tf, g.query, String(g.ticks), String(g.sample), String(g.drawEvery)].concat(covers ? ["covers=" + COVER_TICKS.join(",")] : []);
  const r = spawnSync(exe, a, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) { console.error("replay " + id + ": the C stopped\n" + (r.stderr || "").slice(0, 2000)); bad++; return null; }
  try { return JSON.parse(r.stdout); } catch (e) { console.error("replay " + id + ": no JSON from the harness\n" + r.stdout.slice(0, 1000)); bad++; return null; }
}

function firstDiff(want, got) {
  const n = Math.min(want.length, got.length);
  for (let i = 0; i < n; i++) if (want[i] !== got[i]) return i * g.sample;
  return want.length === got.length ? -1 : n * g.sample;
}
/* got held to want: both lists sample by sample, then both rolls, which cover the ticks between. */
function judge(label, want, got) {
  const st = firstDiff(want.state, got.state), px = firstDiff(want.pix, got.pix);
  const ok = st < 0 && px < 0 && want.stateRoll === got.stateRoll && want.pixRoll === got.pixRoll;
  if (!ok) bad++;
  console.log("replay " + id + " " + label + ": " + (ok ? "ok" : "FAILED") + " over " + g.ticks + " ticks, state " +
    (st >= 0 ? "diverges at tick " + st : "roll " + got.stateRoll + (want.stateRoll === got.stateRoll ? "" : " (golden " + want.stateRoll + ")")) + ", pixels " +
    (px >= 0 ? "diverge at tick " + px : "roll " + got.pixRoll + (want.pixRoll === got.pixRoll ? "" : " (golden " + want.pixRoll + ")")));
}

const js = runJS();
if (WRITE) {
  const golden = { id: id, ticks: g.ticks, sample: g.sample, drawEvery: g.drawEvery, stateRoll: js.stateRoll, pixRoll: js.pixRoll, stats: js.stats, state: js.state, pix: js.pix };
  fs.writeFileSync(goldenPath, JSON.stringify(golden) + "\n");
  console.log("replay " + id + ": blessed " + path.relative(ROOT, goldenPath) + ", state roll " + js.stateRoll + ", pixel roll " + js.pixRoll + (js.stats ? ", " + JSON.stringify(js.stats) : ""));
}
if (!fs.existsSync(goldenPath)) { console.error("replay " + id + ": no golden yet; run with --write once the game plays as it should"); process.exit(2); }
const want = JSON.parse(fs.readFileSync(goldenPath, "utf8"));
if (want.ticks !== g.ticks || want.sample !== g.sample || want.drawEvery !== g.drawEvery) { console.error("replay " + id + ": the golden was made from another tape; re-bless with --write"); process.exit(1); }
judge("emulator", want, js);

for (const check of [false, true]) {
  const exe = buildC(check);
  if (exe === null) { console.log("replay " + id + ": no cc on this machine, the C half is skipped"); break; }
  if (!exe) continue;
  const c = runC(exe, !check);
  if (!c) continue;
  judge(check ? "C with JSC_CHECK" : "C", want, c);
  if (!check) {
    let worst = null;
    COVER_TICKS.forEach((t) => { if (worst === null && (!c.covers || c.covers[String(t)] !== coverJS(t))) worst = t; });
    if (worst !== null) bad++;
    console.log("replay " + id + " cover: " + (worst === null ? "ok at shell ticks " + COVER_TICKS.join(", ") : "FAILED at shell tick " + worst));
  }
}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
process.exit(bad ? 1 : 0);
