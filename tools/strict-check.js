#!/usr/bin/env node
/* Strict settings (tools/carts.js): what they refuse, and that the sample games
   build and replay under them.

     node tools/strict-check.js        part of npm test

   Works in a copy of the repository, so no game here is changed. */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const copy = fs.mkdtempSync(path.join(os.tmpdir(), "hocus-strict-"));
process.on("exit", () => fs.rmSync(copy, { recursive: true, force: true }));
const listed = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
for (const rel of listed) {
  if (!fs.existsSync(path.join(ROOT, rel))) continue;
  fs.mkdirSync(path.dirname(path.join(copy, rel)), { recursive: true });
  fs.copyFileSync(path.join(ROOT, rel), path.join(copy, rel));
}
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(copy, "node_modules"));
const carts = require(path.join(copy, "tools", "carts.js"));
const node = (args) => spawnSync(process.execPath, args, { cwd: copy, encoding: "utf8" });
const cartFile = path.join(copy, "games", "scarf-trick", "cart.json");
const cart = JSON.parse(fs.readFileSync(cartFile, "utf8"));
function withBuild(build, fn) {
  fs.writeFileSync(cartFile, JSON.stringify(Object.assign({}, cart, { build: build })));
  try { return fn(); } finally { fs.writeFileSync(cartFile, JSON.stringify(cart)); }
}
const refused = (build, pattern, why) => withBuild(build, () => assert.throws(() => carts.config("scarf-trick", { strict: true }), pattern, why));

// 1. A key outside the tuning keys is refused, by name, whatever it would steer.
for (const key of ["prefix", "out", "source", "assets", "game", "header", "symbol", "noSnapshot", "manual", "verify", "__proto__"]) {
  const build = JSON.parse("{" + JSON.stringify(key) + ": \"x\"}");
  refused(build, new RegExp("may not set \"" + key + "\""), key);
  if (key !== "__proto__") withBuild(build, () => assert.doesNotThrow(() => carts.config("scarf-trick"), "without strict settings " + key + " is still read"));
}
// A path in a refused key never reaches the compiler: the escape is refused before anything is written.
withBuild({ out: "../../../tmp/escape" }, () => {
  const r = node(["tools/jsc/cli.js", "scarf-trick", "--strict-settings"]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /may not set "out"/);
});

// 2. Each tuning key is checked for its type and range.
for (const [build, pattern] of [
  [{ defaultCapacity: "16" }, /defaultCapacity must be a whole number from 1 to 4096/],
  [{ defaultCapacity: 4097 }, /defaultCapacity must be a whole number/],
  [{ objectRing: 0 }, /objectRing must be a whole number from 1 to 1024/],
  [{ bigArray: 1.5 }, /bigArray must be a whole number/],
  [{ screenSurface: 1 }, /screenSurface must be true or false/],
  [{ capacity: [] }, /capacity must be an object/],
  [{ capacity: { sparks: 0 } }, /capacity.sparks must be a whole number from 1 to 65536/],
  [{ capacity: { sparks: 70000 } }, /capacity.sparks must be a whole number/],
  [{ capacity: { "a-b": 4 } }, /not an array's name/],
  [{ capacity: JSON.parse('{"__proto__": 4}') }, /not an array's name/],
  ["16", /"build" must be an object/]
]) refused(build, pattern, JSON.stringify(build));
withBuild({ capacity: { sparks: 64 }, defaultCapacity: 32, objectRing: 8, bigArray: 8192, screenSurface: false }, () => {
  const cfg = carts.config("scarf-trick", { strict: true });
  assert.deepStrictEqual([cfg.capacity.sparks, cfg.defaultCapacity, cfg.objectRing, cfg.bigArray, cfg.screenSurface], [64, 32, 8, 8192, false]);
  assert.strictEqual(Object.getPrototypeOf(cfg.capacity), null, "capacity has no inherited names");
});

// 3. A capacity below an array's initial element count is refused, in every mode.
{
  const fixture = path.join(copy, "tools", "jsc", "test", "fixture");
  const game = path.join(fixture, "game.js");
  fs.writeFileSync(game, fs.readFileSync(game, "utf8").replace("const grow = [];", "const grow = [1, 2, 3];"));
  const cfg = JSON.parse(fs.readFileSync(path.join(fixture, "cart.json"), "utf8"));
  cfg.capacity = { grow: 2 };
  const file = path.join(copy, "small.json");
  fs.writeFileSync(file, JSON.stringify(cfg));
  const r = node(["tools/jsc/cli.js", file, "--check"]);
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /build.capacity.grow .* is 2, and the array starts with 3 elements/);
}

// 4. The prefix is the whole id: ids that share initials, or run into each other, get prefixes that no other starts.
assert.strictEqual(carts.prefixOf("super-mario"), carts.prefixOf("space-man"), "the short prefixes collide");
const ids = ["super-mario", "space-man", "a", "a-b", "ab", "a-b-c", "a-bc", "ab-c", "a1", "a-1", "g", "a-g", "a-k"];
for (const x of ids) for (const y of ids) {
  if (x === y) continue;
  assert(!carts.strictPrefixOf(y).startsWith(carts.strictPrefixOf(x)), carts.strictPrefixOf(x) + " starts " + carts.strictPrefixOf(y));
}

// 5. The sample games build under strict settings, and that C replays the same as the JavaScript.
const out = path.join(copy, "strict-out");
for (const id of carts.list()) {
  const dir = path.join(out, id);
  let r = node(["tools/jsc/cli.js", id, "--strict-settings", "--out", dir]);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const c = fs.readFileSync(path.join(dir, carts.config(id).game), "utf8");
  assert(c.includes(carts.strictPrefixOf(id)), id + ": the strict prefix is used");
  r = node(["tools/replay.js", id, "--c=" + dir]);
  assert.strictEqual(r.status, 0, id + ": the strict C replays\n" + r.stdout + r.stderr);
  if (/no cc on this machine/.test(r.stdout)) console.log("strict-check: no cc, the strict C of " + id + " was not replayed");
}
console.log("strict-check: refused keys, types, ranges and a capacity too small; whole-id prefixes; " + carts.list().join(" and ") + " built strict and replayed in C");
