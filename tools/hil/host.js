/* Build the serial tape harness in a caller-owned temporary directory. */
"use strict";
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const carts = require("../carts.js");
const ROOT = path.resolve(__dirname, "../..");
function run(cmd, args, opts) {
  const r = cp.spawnSync(cmd, args, Object.assign({ encoding: "utf8", maxBuffer: 16 << 20 }, opts));
  if (r.error || r.status !== 0) throw new Error(cmd + ": " + (r.error || r.stderr || r.stdout));
  return r.stdout;
}
function build(dir) {
  const con = path.join(ROOT, "firmware/console");
  const inc = ["-I" + con, "-I" + path.join(ROOT, "firmware/cartridges")];
  const src = ["console.c", "snd.c", "shell.c", "jsc_rt.c", "tape.c"].map(f => path.join(con, f));
  for (const id of carts.list()) {
    const c = carts.config(id), out = path.join(ROOT, c.out);
    inc.push("-I" + out);
    src.push(path.join(out, c.game), ...Object.values(c.assetGlobals).map(f => path.join(out, f)));
  }
  const exe = path.join(dir, "tape-host");
  run(process.env.CC || "cc", ["-O2", "-std=c99", "-Wall", "-Wextra", "-Werror", "-Wno-unused-parameter", "-fwrapv", "-DCONFIG_HOCUS_TAPE=1",
    ...inc, "-o", exe, path.join(ROOT, "firmware/host/tape_main.c"), ...src]);
  return exe;
}
function tape(id) {
  const cfg = carts.config(id);
  const t = JSON.parse(fs.readFileSync(path.join(ROOT, cfg.tape)));
  const g = JSON.parse(fs.readFileSync(path.join(ROOT, cfg.golden)));
  if (!Number.isInteger(t.ticks) || t.ticks < 1 || !Number.isInteger(t.sample) || t.sample < 1 ||
      ![0, 1].includes(t.drawEvery) || !Array.isArray(t.tape) || t.tape.length > t.ticks ||
      t.tape.some(v => !Number.isInteger(v) || v < 0 || v > 0x03ff03ff || (v & ~0x03ff03ff)) ||
      /[^!-~]| /.test(t.query || "") || (t.query || "").length >= 128 ||
      ["ticks", "sample", "drawEvery"].some(k => t[k] !== g[k])) throw new Error(id + ": invalid tape or golden metadata");
  return { t, g };
}
function begin(id, t) { return "@begin " + id + " " + t.sample + " " + t.drawEvery + " " + (t.query || "-") + "\n"; }
function ticks(t) { return Array.from({ length: t.ticks }, (_, i) => "@tick " + i + " " + (t.tape[i] || 0).toString(16) + "\n").join(""); }
module.exports = { ROOT, build, run, tape, begin, ticks };
