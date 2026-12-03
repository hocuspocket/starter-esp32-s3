#!/usr/bin/env node
/* Game data (tools/jsc/data.js): written the same every time, compiled to the same
   C as running the game, refused when it is not what this game's compiler takes,
   and compiled without running anything of the game's.

     node tools/data-check.js        part of npm test */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");
const carts = require("./carts.js");
const data = require("./jsc/data.js");
const { compile } = require("./jsc/cli.js");

const ROOT = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hocus-data-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const node = (args, cwd) => spawnSync(process.execPath, args, { cwd: cwd || ROOT, encoding: "utf8" });
const made = {};

// 1. The same game gives the same bytes, and the C from them is the C from running the game, plain and strict.
for (const id of carts.list()) {
  const a = node(["tools/jsc/data.js", id]).stdout, b = node(["tools/jsc/data.js", id]).stdout;
  assert(a.length > 100 && a === b, id + ": the same game data twice");
  made[id] = a;
  const file = path.join(tmp, id + ".json");
  fs.writeFileSync(file, a);
  let r = node(["tools/jsc/cli.js", id, "--data", file, "--check", "--strict"]);
  assert.strictEqual(r.status, 0, id + ": the C from game data is the committed C\n" + r.stdout + r.stderr);
  const strictData = node(["tools/jsc/data.js", id, "--strict-settings"]).stdout;
  fs.writeFileSync(file, strictData);
  const x = compile(id, { strictSettings: true, check: true }).files;
  const y = compile(id, { strictSettings: true, check: true, data: strictData }).files;
  assert.deepStrictEqual(y, x, id + ": strict, the C from game data is the C from running the game");
}

// 2. Hostile game data is refused, with a reason.
const id = "scarf-trick", good = JSON.parse(made[id]);
const variant = (fn) => { const d = JSON.parse(JSON.stringify(good)); fn(d); return JSON.stringify(d); };
const g0 = Object.keys(good.assets)[0], s0 = Object.keys(good.snapshot)[0];
const deep = (n) => n ? [deep(n - 1)] : 1;
for (const [what, text, pattern] of [
  ["not JSON", "{", /not JSON/],
  ["an extra key", variant((d) => { d.extra = 1; }), /must have format, id, assets and snapshot/],
  ["another format", variant((d) => { d.format = 2; }), /format 2/],
  ["another game", variant((d) => { d.id = "curtain-call"; }), /is for "curtain-call"/],
  ["another asset global", variant((d) => { d.assets.OTHER = 1; }), /this game has/],
  ["a snapshot name the compiler does not take", variant((d) => { d.snapshot["sneaky@module"] = 1; }), /does not take from a snapshot/],
  ["a snapshot name in no form jsc gives", variant((d) => { d.snapshot["a b"] = 1; }), /not a snapshot name/],
  ["a fraction", variant((d) => { d.snapshot[s0] = 1.5; }), /not a whole number/],
  ["an unsafe integer", variant((d) => { d.snapshot[s0] = 2 ** 60; }), /not a whole number/],
  ["a typed array of no known type", variant((d) => { d.assets[g0] = { $typed: "Float64Array", base64: "" }; }), /a typed array is/],
  ["a typed array with another key", variant((d) => { d.assets[g0] = { $typed: "Uint8Array", base64: "", x: 1 }; }), /a typed array is/],
  ["bytes that do not divide into elements", variant((d) => { d.assets[g0] = { $typed: "Uint16Array", base64: "AAAA" }; }), /do not divide/],
  ["a field named __proto__", variant((d) => { d.assets[g0] = JSON.parse('{"__proto__": 1}'); }), /not a name jsc can give a field/],
  ["nesting too deep", variant((d) => { d.assets[g0] = deep(20); }), /nested more than 12 deep/]
]) assert.throws(() => compile(id, { check: true, data: text }), pattern, what);

// encode refuses what has no form, rather than dropping it.
for (const [what, v] of [["a function", { f() {} }], ["a getter", Object.defineProperty({}, "g", { get: () => 1, enumerable: true })], ["a fraction", [0.5]], ["a Float32Array", new Float32Array(2)], ["a key named $typed", { $typed: "Uint8Array" }]])
  assert.throws(() => data.encode(v, "x"), data.DataError, what);

// 3. Nothing of the game's runs. With node's vm switched off, the compile from game data still gives the same C.
{
  const saved = {};
  const off = () => { throw new Error("something tried to run JavaScript in vm"); };
  for (const k of ["createContext", "runInContext", "runInNewContext", "runInThisContext", "compileFunction", "Script"]) { saved[k] = vm[k]; vm[k] = off; }
  try {
    for (const game of carts.list()) assert.strictEqual(compile(game, { check: true, strict: true, data: made[game] }).stale.length, 0, game + ": compiled from game data with vm off");
    assert.throws(() => compile(id, { check: true }), /tried to run JavaScript in vm/, "without game data jsc does run the game");
  } finally { Object.assign(vm, saved); }
}
// And in a copy whose asset scripts would throw if run, the compile from game data is unchanged.
{
  const copy = path.join(tmp, "copy");
  for (const rel of spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n").filter(Boolean)) {
    if (!fs.existsSync(path.join(ROOT, rel))) continue;
    fs.mkdirSync(path.dirname(path.join(copy, rel)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), path.join(copy, rel));
  }
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(copy, "node_modules"));
  fs.writeFileSync(path.join(copy, "games", id, "assets.js"), "throw new Error(\"the asset script ran\");\n");
  const file = path.join(tmp, id + "-plain.json");
  fs.writeFileSync(file, made[id]);
  let r = node(["tools/jsc/cli.js", id, "--data", file, "--check", "--strict"], copy);
  assert.strictEqual(r.status, 0, "compiled from game data in the copy\n" + r.stdout + r.stderr);
  r = node(["tools/jsc/cli.js", id, "--check"], copy);
  assert.match(r.stderr, /the asset script ran/, "without game data the asset script runs");
}
console.log("data-check: game data the same twice; the same C from data as from running, plain and strict; " +
  "14 kinds of hostile data refused; compiled with vm switched off and with an asset script that throws");
