/* jsc: run a cartridge's set-up at compile time and keep what it built.

   A constant a cartridge computes once (a music table unrolled by a helper, a list
   built with concat or an inline function, a table filled in a loop) does not need
   compiling: it needs its value. This boots the cartridge in node with the real shim,
   exactly as tools/sim-*.js do, with a probe slipped in just before ROM.register (for
   module constants) and just before create's return (for create's), and hands back
   the value of every constant that
     - is declared const and never written afterwards (no member store, push, set, fill
       or splice on its name),
     - is computed only from constants, the assets and the cartridge's own functions,
       none of which reaches the console (con, api, gfx, snd, rng, input, save, arg)
       or a binding that changes, and
     - came out as plain data: numbers, strings, booleans, null, arrays and objects of
       those, typed arrays.
   So set-up code may use any JavaScript; only what runs per tick has to be in jsc's
   subset. */
"use strict";
const path = require("path");
const SG = require("../sim-common.js");

const CONSOLE = new Set(["con", "api", "gfx", "snd", "rng", "input", "save", "HOCUS", "ROM"]);

function walk(node, fn) {
  if (!node || typeof node.type !== "string") return;
  fn(node);
  for (const k of Object.keys(node)) {
    if (k === "parent" || k === "loc") continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach((x) => walk(x, fn));
    else if (v && typeof v.type === "string") walk(v, fn);
  }
}

function isPlain(v, depth) {
  if (depth > 12) return false;
  if (v === null || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return typeof v !== "number" || Number.isInteger(v);
  if (ArrayBuffer.isView(v)) return true;
  if (Array.isArray(v)) return v.every((x) => isPlain(x, depth + 1));
  /* made in the vm, so its Object.prototype is the vm's: test the shape, not the identity */
  const proto = typeof v === "object" ? Object.getPrototypeOf(v) : undefined;
  if (typeof v === "object" && Object.prototype.toString.call(v) === "[object Object]" && (proto === null || Object.getPrototypeOf(proto) === null)) return Object.keys(v).every((k) => isPlain(v[k], depth + 1));
  return false;
}

/* The constants a snapshot would take, found from the parsed program alone: nothing
   runs. comp is a Compiler after skeleton() and declareStatics(). */
function wanted(comp) {
  const decls = new Map();     // name -> { D, level }
  const fnByName = new Map();
  const consider = (scope) => {
    for (const [name, b] of scope) {
      if (b.kind === "fn") fnByName.set(name, b.fn.node);
      else if (b.node && b.node.type === "VariableDeclarator") decls.set(name + "@" + b.level, b);
    }
  };
  consider(comp.moduleScope);
  consider(comp.createScope);
  const written = (D) => comp.isWritten(D, {});
  const mutable = new Set();
  for (const b of decls.values()) if (b.kind !== "const" || written(b)) mutable.add(b.name);

  /* does this node reach the console or something that changes, through the functions it calls */
  const memo = new Map();
  function tainted(node, seen) {
    let bad = false;
    const local = new Set();
    walk(node, (n) => {
      if (n.type === "VariableDeclarator" && n.id.type === "Identifier") local.add(n.id.name);
      if ((n.type === "FunctionExpression" || n.type === "FunctionDeclaration") && n.params) n.params.forEach((p) => p.type === "Identifier" && local.add(p.name));
    });
    walk(node, (n) => {
      if (bad || n.type !== "Identifier") return;
      const p = n.parent;
      if (p && p.type === "MemberExpression" && p.property === n && !p.computed) return;
      if (p && p.type === "Property" && p.key === n) return;
      if (local.has(n.name)) return;
      if (CONSOLE.has(n.name) || mutable.has(n.name)) { bad = true; return; }
      if (fnByName.has(n.name)) {
        const f = fnByName.get(n.name);
        if (seen.has(f)) return;
        seen.add(f);
        if (!memo.has(f)) memo.set(f, tainted(f.body, seen));
        if (memo.get(f)) bad = true;
      }
    });
    return bad;
  }

  const want = { module: [], create: [] };
  for (const b of decls.values()) {
    if (mutable.has(b.name) || !b.init) continue;
    const t = b.init.type;
    if (t === "Literal" || t === "NewExpression" && b.init.arguments.length === 1 && b.init.arguments[0].type !== "ArrayExpression") continue;
    if (tainted(b.init, new Set())) continue;
    want[b.level].push(b.name);
  }
  return want;
}
/* The same, as the keys a snapshot's values carry: name@module, name@create. */
function wantedKeys(comp) {
  const want = wanted(comp);
  return new Set(want.module.map((n) => n + "@module").concat(want.create.map((n) => n + "@create")));
}

/* Run the game and take the values: comp is a Compiler after skeleton() and declareStatics(). */
function snapshot(comp) {
  const want = wanted(comp);
  if (!want.module.length && !want.create.length) return new Map();

  /* the probe: a global the vm can see, called from inside the closures */
  const src = comp.src;
  const probe = (names, tag) => "__jscSnap(" + JSON.stringify(tag) + ", {" + names.map((n) => JSON.stringify(n) + ": (typeof " + n + " === 'undefined' ? undefined : " + n + ")").join(", ") + "});\n";
  const regStmt = comp.moduleFn.body.body.find((s) => s.type === "ExpressionStatement" && comp.isCall(s.expression, "ROM", "register"));
  const edits = [];
  if (want.module.length) edits.push([regStmt.start, probe(want.module, "module")]);
  if (want.create.length) edits.push([comp.runReturn.start, probe(want.create, "create")]);
  edits.sort((a, b) => b[0] - a[0]);
  let text = src;
  for (const [at, ins] of edits) text = text.slice(0, at) + ins + text.slice(at);
  text = "var __jscOut = {}; function __jscSnap(tag, o) { __jscOut[tag] = o; }\n" + text;

  const rel = comp.cfg.source;
  const sources = {};
  sources[rel] = text;
  const inst = SG.boot({ scripts: comp.cfg.assets.concat([rel]), base: path.dirname(rel) + "/", name: comp.cfg.id }, {}, { sources: sources });
  const out = inst.ctx.__jscOut || {};
  const values = new Map();
  for (const level of ["module", "create"]) {
    const got = out[level] || {};
    for (const name of want[level]) {
      const v = got[name];
      if (v === undefined || !isPlain(v, 0)) continue;
      values.set(name + "@" + level, v);
    }
  }
  return values;
}

module.exports = { snapshot, wanted, wantedKeys, isPlain };
