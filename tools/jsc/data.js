#!/usr/bin/env node
/* jsc: a game's data, written down so it can be compiled without running the game.

     node tools/jsc/data.js scarf-trick              print the game data as JSON
     node tools/jsc/data.js scarf-trick --out FILE   write it to FILE
     npm run jsc -- scarf-trick --data FILE         compile from it (tools/jsc/cli.js)

   jsc normally runs two things of the author's in node's vm: the asset scripts,
   for the asset globals, and the game itself, for the snapshot of its set-up
   constants (snapshot.js). Node's vm is not a security boundary. The verified
   build (catalogue docs/verified-build.md) does that running in one job and
   compiles in another that runs nothing of the author's. This is the file that
   crosses between them:

     { "format": 1, "id": "<id>",
       "assets":   { "<GLOBAL>": value, ... },
       "snapshot": { "<name>@module" or "<name>@create": value, ... } }

   A value is a whole number, a string, a boolean, null, an array or a plain
   object of values, or a typed array as { "$typed": "Uint8Array", "base64": ... }.
   Nothing else has a form here, so no function or getter can cross.

   read() treats the file as hostile: known types only, limits on depth and size,
   names in the forms jsc gives them, and only the snapshot names this game's
   compiler would ask for, found from the parsed program (wantedKeys in
   snapshot.js). A value can then only choose what a constant starts at; the
   compiler types it as it types a value it took by running the game. */
"use strict";
const fs = require("fs");
const path = require("path");

const FORMAT = 1;
const TYPED = ["Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array"];
const ASSET_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SNAP_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*@(module|create)$/;
const KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const LIMITS = { depth: 12, items: 1 << 20, bytes: 32 << 20, string: 1 << 16 };

class DataError extends Error {}

/* A value as JSON. Refuses anything with no form, rather than dropping it. */
function encode(v, where, depth) {
  depth = depth || 0;
  if (depth > LIMITS.depth) throw new DataError(where + ": nested more than " + LIMITS.depth + " deep");
  if (v === null || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new DataError(where + ": " + v + " is not a whole number");
    return v;
  }
  if (ArrayBuffer.isView(v)) {
    const type = Object.prototype.toString.call(v).slice(8, -1);
    if (!TYPED.includes(type)) throw new DataError(where + ": a " + type + " has no form in game data");
    return { $typed: type, base64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") };
  }
  if (Array.isArray(v)) return v.map((x, i) => encode(x, where + "[" + i + "]", depth + 1));
  const proto = typeof v === "object" ? Object.getPrototypeOf(v) : undefined;
  if (typeof v === "object" && Object.prototype.toString.call(v) === "[object Object]" && (proto === null || Object.getPrototypeOf(proto) === null)) {
    const out = {};
    for (const k of Object.keys(v)) {
      if (k === "$typed") throw new DataError(where + ": a key named $typed has no form in game data");
      const d = Object.getOwnPropertyDescriptor(v, k);
      if (!("value" in d)) throw new DataError(where + "." + k + ": a getter has no form in game data");
      out[k] = encode(d.value, where + "." + k, depth + 1);
    }
    return out;
  }
  throw new DataError(where + ": a " + (typeof v) + " has no form in game data");
}

/* JSON back to a value, checking every part of it. count tracks the totals. */
function decode(j, where, depth, count) {
  if (depth > LIMITS.depth) throw new DataError(where + ": nested more than " + LIMITS.depth + " deep");
  if (++count.items > LIMITS.items) throw new DataError("the game data holds more than " + LIMITS.items + " values");
  if (j === null || typeof j === "boolean") return j;
  if (typeof j === "number") {
    if (!Number.isSafeInteger(j)) throw new DataError(where + ": " + j + " is not a whole number");
    return j;
  }
  if (typeof j === "string") {
    if (j.length > LIMITS.string) throw new DataError(where + ": a string longer than " + LIMITS.string);
    return j;
  }
  if (Array.isArray(j)) return j.map((x, i) => decode(x, where + "[" + i + "]", depth + 1, count));
  if (typeof j !== "object") throw new DataError(where + ": not a value game data can hold");
  if (Object.hasOwn(j, "$typed")) {
    const keys = Object.keys(j).sort().join(",");
    if (keys !== "$typed,base64" || !TYPED.includes(j.$typed) || typeof j.base64 !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(j.base64) || j.base64.length % 4)
      throw new DataError(where + ": a typed array is { \"$typed\": one of " + TYPED.join(", ") + ", \"base64\": its bytes }");
    const bytes = Buffer.from(j.base64, "base64");
    if ((count.bytes += bytes.length) > LIMITS.bytes) throw new DataError("the game data holds more than " + LIMITS.bytes + " bytes of typed arrays");
    const T = globalThis[j.$typed];
    if (bytes.length % T.BYTES_PER_ELEMENT) throw new DataError(where + ": " + bytes.length + " bytes do not divide into " + j.$typed + " elements");
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    return new T(copy.buffer);
  }
  const out = {};
  for (const k of Object.keys(j)) {
    if (!KEY.test(k) || k === "__proto__") throw new DataError(where + ": " + JSON.stringify(k).slice(0, 40) + " is not a name jsc can give a field");
    out[k] = decode(j[k], where + "." + k, depth + 1, count);
  }
  return out;
}

/* Run the game's set-up as jsc does, and write down what it produced. */
function make(cfg, src) {
  const assets = require("./assets.js");
  const { Compiler } = require("./compile.js");
  const values = assets.values(require("../carts.js").ROOT, cfg);
  const comp = new Compiler(cfg, src, assets.fromValues(cfg, values));
  comp.run();
  const out = { format: FORMAT, id: cfg.id, assets: {}, snapshot: {} };
  for (const g of Object.keys(values)) out.assets[g] = encode(values[g], g);
  for (const [k, v] of comp.snap) out.snapshot[k] = encode(v, k);
  return out;
}

/* Read game data for the game cfg names, as hostile input: the outer shape and
   the assets now, the snapshot once the compiler knows which names it takes. */
function read(text, cfg) {
  if (typeof text !== "string" || text.length > LIMITS.bytes * 2) throw new DataError("the game data file is too large");
  let json;
  try { json = JSON.parse(text); } catch (e) { throw new DataError("the game data is not JSON: " + e.message); }
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new DataError("the game data is not an object");
  const keys = Object.keys(json).sort().join(",");
  if (keys !== "assets,format,id,snapshot") throw new DataError("the game data has the keys " + keys + "; it must have format, id, assets and snapshot");
  if (json.format !== FORMAT) throw new DataError("game data format " + JSON.stringify(json.format) + "; this jsc reads format " + FORMAT);
  if (json.id !== cfg.id) throw new DataError("the game data is for " + JSON.stringify(json.id) + ", not " + cfg.id);
  const count = { items: 0, bytes: 0 };
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
  if (!isObj(json.assets)) throw new DataError("assets must be an object");
  if (!isObj(json.snapshot)) throw new DataError("snapshot must be an object");
  const expected = Object.keys(cfg.assetGlobals).sort().join(",");
  if (Object.keys(json.assets).sort().join(",") !== expected) throw new DataError("the game data's assets are " + Object.keys(json.assets).join(", ").slice(0, 200) + "; this game has " + expected);
  const assets = Object.create(null);
  for (const g of Object.keys(json.assets)) {
    if (!ASSET_NAME.test(g)) throw new DataError(JSON.stringify(g).slice(0, 40) + " is not an asset global's name");
    assets[g] = decode(json.assets[g], g, 0, count);
  }
  for (const k of Object.keys(json.snapshot)) if (!SNAP_NAME.test(k)) throw new DataError(JSON.stringify(k).slice(0, 60) + " is not a snapshot name (name@module or name@create)");
  /* given to the compiler (compile.js opts.snapshot) */
  function snapshot(wanted) {
    const snap = new Map();
    for (const k of Object.keys(json.snapshot)) {
      if (!wanted.has(k)) throw new DataError("the game data gives " + k + ", which this game's compiler does not take from a snapshot");
      snap.set(k, decode(json.snapshot[k], k, 0, count));
    }
    return snap;
  }
  return { assets, snapshot };
}

module.exports = { FORMAT, TYPED, LIMITS, DataError, encode, decode, make, read };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const oi = argv.indexOf("--out");
  const file = oi >= 0 ? argv[oi + 1] : null;
  const id = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--out")[0];
  if (!id) { console.error("usage: node tools/jsc/data.js <id> [--out FILE] [--strict-settings]"); process.exit(2); }
  try {
    const cfg = require("../carts.js").config(id, { strict: argv.includes("--strict-settings") });
    const src = fs.readFileSync(path.join(require("../carts.js").ROOT, cfg.source), "utf8");
    const text = JSON.stringify(make(cfg, src)) + "\n";
    if (file) { fs.writeFileSync(file, text); console.log("data " + id + ": wrote " + file + " (" + text.length + " bytes)"); }
    else process.stdout.write(text);
  } catch (e) {
    console.error("data " + id + ": " + e.message);
    process.exit(1);
  }
}
