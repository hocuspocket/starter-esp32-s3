#!/usr/bin/env node
/* Golden frames for the console core in C. Builds firmware/host with the
   laptop's C compiler, runs the shell and the test cartridge for 300 ticks
   with the harness's scripted input (boot, menu, Start, the cartridge
   driven), and compares the menu frame's and the last frame's hashes with
   the blessed ones in tools/replays/console-host.golden.json. The same
   console.c, shell.c and testcart.c go onto the device, so a frame that
   changes here changes there. After a deliberate change, re-bless with
   --write.

     node tools/host-check.js [--write]

   Skips, with a note, on a machine with no make or cc; the device build is
   the one that matters and it is checked by hand with idf.py. */
"use strict";
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const hostDir = path.join(root, "firmware", "host");
const golden = path.join(root, "tools", "replays", "console-host.golden.json");
const WRITE = process.argv.includes("--write");
const TICKS = 300;

function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, Object.assign({ encoding: "utf8" }, opts || {}));
  return { ok: r.status === 0 && !r.error, out: (r.stdout || "") + (r.stderr || ""), err: r.error };
}

const make = run("make", ["-s", "-C", hostDir, "console-host"]);
if (make.err && make.err.code === "ENOENT") { console.log("host-check skipped: no make on this machine"); process.exit(0); }
if (!make.ok) {
  if (/cc: not found|command not found|No such file/.test(make.out) && /cc|gcc/.test(make.out)) { console.log("host-check skipped: no C compiler on this machine"); process.exit(0); }
  console.error("host-check: the host build failed\n" + make.out); process.exit(2);
}
const bin = run(path.join(hostDir, "console-host"), [String(TICKS), hostDir]);
if (!bin.ok) { console.error("host-check: console-host failed\n" + bin.out); process.exit(2); }
const m = bin.out.match(/menu hash ([0-9a-f]{8}), frame hash ([0-9a-f]{8}), rng ([0-9a-f]{8}), cartridge started at tick (\d+), mode (\d+)/);
if (!m) { console.error("host-check: no hashes in the output\n" + bin.out); process.exit(2); }
const got = { ticks: TICKS, menu: m[1], hash: m[2], rng: m[3], started: parseInt(m[4], 10), mode: parseInt(m[5], 10) };
if (got.mode !== 3 || got.started < 0) { console.error("host-check: the shell never launched the cartridge\n" + bin.out); process.exit(1); }
const draw = bin.out.match(/draw ([\d.]+) us per frame/);

if (WRITE) {
  fs.writeFileSync(golden, JSON.stringify(got, null, 2) + "\n");
  console.log("host-check: blessed " + path.relative(root, golden) + " menu " + got.menu + " frame " + got.hash + " rng " + got.rng);
  process.exit(0);
}
if (!fs.existsSync(golden)) { console.error("host-check: no golden yet; run with --write once the frame looks right"); process.exit(2); }
const want = JSON.parse(fs.readFileSync(golden, "utf8"));
const same = want.menu === got.menu && want.hash === got.hash && want.rng === got.rng && want.ticks === got.ticks && want.started === got.started;
console.log("host-check " + (same ? "ok" : "FAILED") + ": " + TICKS + " ticks, menu " + got.menu + " frame " + got.hash + " rng " + got.rng + ", cartridge from tick " + got.started +
  (same ? "" : " (golden " + want.menu + " / " + want.hash + " / " + want.rng + " / " + want.started + ")") + (draw ? ", draw " + draw[1] + " us a frame on this machine" : ""));
if (!same) { console.error("host-check: the C console's frame moved; if that was deliberate, re-bless with --write"); process.exit(1); }
