#!/usr/bin/env node
/* tools/jsc's own tests.

     node tools/jsc/test/run.js

   1. The fixture cartridge (fixture/game.js) runs under node with the real shim and,
      compiled by jsc, in C through the generic harness, on a random tape: the digest
      (every integer rule, folded each tick) and the frame must match on every tick, in a
      plain build and in one with -DJSC_CHECK.
   2. Each snippet in ERRORS, put inside a cartridge, must be refused with its message.
   Skips the C half, with a note, on a machine with no cc. Part of npm test. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const SG = require("../../sim-common.js");
const { compile } = require("../cli.js");
const { Compiler, CompileError } = require("../compile.js");
const assets = require("../assets.js");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const FIX = path.join(__dirname, "fixture");
const CON = path.join(ROOT, "firmware", "console");
let bad = 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsc-test-"));

/* ---------- 1. node against C ---------- */
const TICKS = 4000;
function tape() {
  let s = 99;
  const out = [];
  for (let t = 0; t < TICKS; t++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; out.push((s & 1023) | (((s >>> 12) & 1023) << 16)); }
  return out;
}
function runJS(tp) {
  const inst = SG.boot({ scripts: ["tools/jsc/test/fixture/assets.js", "tools/jsc/test/fixture/game.js"], base: "", name: "jsc-test" }, {}, { text: true });
  const dig = new Int32Array(64), state = [], pix = [];
  for (let t = 0; t < TICKS; t++) {
    SG.feed(inst.input, tp[t]);
    inst.game.update();
    inst.game.draw();
    pix.push(SG.hashFB(inst));
    const d = inst.cap.digest(dig);
    let h = 0x811c9dc5;
    for (let k = 0; k < d.length; k++) h = SG.fnvStep(h, d[k] | 0);
    h = SG.fnvStep(h, inst.emu.rngState() >>> 0);
    state.push(h >>> 0);
  }
  return { state, pix };
}
function buildC(check) {
  const exe = path.join(tmp, check ? "fixture-check" : "fixture");
  const src = [path.join(__dirname, "..", "host", "replay_main.c"), path.join(tmp, "jsc_test.c"), path.join(tmp, "assets.c"),
    path.join(CON, "console.c"), path.join(CON, "snd.c"), path.join(CON, "jsc_rt.c")];
  const args = ["-O1", "-std=c99", "-Wall", "-Wextra", "-Werror=trigraphs", "-fwrapv", "-I" + CON, "-I" + tmp, "-DCART=JSC_TEST_CART", "-DCART_H=\"jsc_test.h\"",
    "-DSTATS=jsc_test_stats", "-o", exe].concat(check ? ["-DJSC_CHECK"] : [], src);
  const r = spawnSync("cc", args, { encoding: "utf8" });
  if (r.error && r.error.code === "ENOENT") return null;
  if (r.status !== 0 || /warning/.test(r.stderr)) { console.error("jsc test: the fixture's C does not build clean\n" + r.stderr); bad++; return null; }
  return exe;
}
function runC(exe, tp) {
  const b = Buffer.alloc(tp.length * 4);
  tp.forEach((v, i) => b.writeUInt32LE(v >>> 0, i * 4));
  const tf = path.join(tmp, "t.tape");
  fs.writeFileSync(tf, b);
  const r = spawnSync(exe, [tf, "", String(TICKS), "1", "1"], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) { console.error("jsc test: the fixture's C stopped\n" + r.stderr.slice(0, 1000)); bad++; return null; }
  return JSON.parse(r.stdout);
}
function first(a, b) { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return i; return a.length === b.length ? -1 : Math.min(a.length, b.length); }

try {
  compile(path.join(FIX, "cart.json"), { out: tmp });
  const tp = tape();
  const js = runJS(tp);
  for (const check of [false, true]) {
    const exe = buildC(check);
    if (!exe) { if (!bad) console.log("jsc test: no cc here, the C half is skipped"); break; }
    const c = runC(exe, tp);
    if (!c) continue;
    const s = first(js.state, c.state), p = first(js.pix, c.pix);
    if (s >= 0 || p >= 0) { bad++; console.error("jsc test: the fixture" + (check ? " (JSC_CHECK)" : "") + " parts from node at tick " + (s >= 0 ? s + " in state" : p + " in pixels")); }
    else console.log("jsc test: fixture" + (check ? " under JSC_CHECK" : "") + " matches node in state and pixels on all " + TICKS + " ticks");
  }
} catch (e) {
  bad++;
  console.error("jsc test: the fixture did not compile: " + (e instanceof CompileError ? e.message : e.stack));
}

/* ---------- 2. what the compiler refuses ---------- */
const ERRORS = [
  ["const x = S.t / 2;", /bare division/],
  ["const x = 1.5;", /float literal/],
  ["const f = function () { return 1; };", /functions as values/],
  ["const x = `a${S.t}`;", /template strings/],
  ["switch (S.t) { case 1: break; }", /switch is not in the subset/],
  ["try { S.t = 1; } catch (e) { S.t = 2; }", /try is not in the subset/],
  ["for (const k in S) S.t = 1;", /for\.\.in and for\.\.of/],
  ["const o = {}; o.a = 1; const q = o.missing.length;", /./],
  ["gfx.nothing(1);", /not in the console API/],
  ["const v = Math.floor(3);", /unknown name Math/],
  ["const [p, q] = [1, 2];", /destructuring/],
  ["S.t++; const w = S.t.missing;", /./]
];
const model = assets.load(ROOT, JSON.parse(fs.readFileSync(path.join(FIX, "cart.json"), "utf8")));
for (const [snippet, want] of ERRORS) {
  const src = "(function () {\n  ROM.register({ id: \"e\", title: \"E\", tagline: \"\", blurb: \"\", create: function (api) {\n" +
    "    const con = HOCUS(api), gfx = con.gfx;\n    const S = { t: 0 };\n    let keep = \"\";\n    const D = new Int32Array(1);\n" +
    "    function update() {\n      " + snippet + "\n    }\n    function draw() { gfx.clear(0); }\n    function dig() { D[0] = S.t; return D; }\n" +
    "    return HOCUS.run({ update: update, draw: draw }, dig, null);\n  } });\n})();\n";
  try {
    new Compiler({ id: "e", source: "error-fixture.js", prefix: "e", header: "e.h", symbol: "E_CART", noSnapshot: true }, src, model).run();
    bad++; console.error("jsc test: accepted what it must refuse: " + snippet);
  } catch (e) {
    if (!(e instanceof CompileError) || !want.test(e.message)) { bad++; console.error("jsc test: " + snippet + " was refused, but with: " + (e.message || e).toString().split("\n")[0]); }
  }
}
if (!bad) console.log("jsc test: " + ERRORS.length + " constructs outside the subset are refused with their messages");
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
