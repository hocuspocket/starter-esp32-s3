/* jsc: the types the compiler reasons in, shared by the asset walker and the code compiler.

     int    a number or a boolean, kept as int32 in storage
     str    a string: a literal, an asset's, or one built for the moment (jsc_fmt)
     null   null or undefined, until it meets a pointer type
     ta     a typed array or an array of numbers: a pointer to elements of `elem`
     st     a struct: one per object shape, `def` names its fields
     arr    an array of anything else (structs, strings, typed arrays): a C array or pointer
     surf   a surface from gfx.surface
     fn     a function, by name
     obj    a compile-time object: the console API, an alias, nothing at run time

   `cnst` marks data in flash (the assets): read only. */
"use strict";

const T = {
  unknown: { k: "unknown" },
  int: { k: "int" },
  str: { k: "str" },
  nul: { k: "null" },
  ta: (elem, cnst) => ({ k: "ta", elem: elem, cnst: !!cnst }),
  st: (def, cnst) => ({ k: "st", def: def, cnst: !!cnst }),
  arr: (of, cnst) => ({ k: "arr", of: of, cnst: !!cnst }),
  surf: { k: "surf" },
  obj: (what) => ({ k: "obj", what: what })
};

const ELEM_C = { u8: "uint8_t", i8: "int8_t", u16: "uint16_t", i16: "int16_t", i32: "int32_t", u32: "uint32_t" };
const ELEM_OF_CTOR = { Uint8Array: "u8", Int8Array: "i8", Uint16Array: "u16", Int16Array: "i16", Int32Array: "i32", Uint32Array: "u32", Uint8ClampedArray: "u8" };

class StructDef {
  constructor(name, sprite) {
    this.name = name;          // the C tag, without "struct"
    this.sprite = !!sprite;    // w, h, ax, ay, data first, as con_sprite_t
    this.fields = new Map();   // name -> type
    this.order = [];
  }
  field(name, t, where) {
    if (!this.fields.has(name)) { this.fields.set(name, t); this.order.push(name); return t; }
    const u = unify(this.fields.get(name), t, where || ("field " + this.name + "." + name));
    this.fields.set(name, u);
    return u;
  }
  /* fields in the order they are emitted: a sprite's con_sprite_t prefix first */
  emitOrder() {
    if (!this.sprite) return this.order.slice();
    const head = ["w", "h", "ax", "ay", "data"];
    return head.concat(this.order.filter((f) => head.indexOf(f) < 0));
  }
}

/* a JavaScript field name as a C member name: C's keywords get an underscore */
const C_KEYWORDS = new Set(("auto break case char const continue default do double else enum extern float for goto if inline int long " +
  "register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while bool").split(" "));
function fname(f) { const n = String(f).replace(/[^A-Za-z0-9_]/g, "_"); return C_KEYWORDS.has(n) ? n + "_" : n; }

function isPtrLike(t) { return t.k === "ta" || t.k === "st" || t.k === "arr" || t.k === "str" || t.k === "surf"; }

function same(a, b) {
  if (a.k !== b.k) return false;
  if (a.k === "ta") return a.elem === b.elem;
  if (a.k === "st") return a.def === b.def;
  if (a.k === "arr") return same(a.of, b.of);
  return true;
}

class TypeError_ extends Error {}

/* the least type holding both, or an error naming where they met */
function unify(a, b, where) {
  if (!a || a.k === "unknown") return b;
  if (!b || b.k === "unknown") return a;
  if (a.k === "null" && b.k === "null") return a;
  if (a.k === "null") return isPtrLike(b) ? b : fail(a, b, where);
  if (b.k === "null") return isPtrLike(a) ? a : fail(a, b, where);
  if (a.k === "int" && b.k === "int") return a;
  /* an empty constant array takes the element type of the other */
  if (a.empty && (b.k === "arr" || b.k === "ta")) return b.cnst ? b : Object.assign({}, b, { cnst: true });
  if (b.empty && (a.k === "arr" || a.k === "ta")) return a.cnst ? a : Object.assign({}, a, { cnst: true });
  if (a.k !== b.k) return fail(a, b, where);
  if (a.k === "ta") { if (a.elem !== b.elem) return fail(a, b, where); return a.cnst === b.cnst ? a : T.ta(a.elem, true); }
  if (a.k === "st") { if (a.def !== b.def) return fail(a, b, where); return a.cnst === b.cnst ? a : T.st(a.def, true); }
  if (a.k === "arr") { const of = unify(a.of, b.of, where); return T.arr(of, a.cnst || b.cnst); }
  return a;
}
function fail(a, b, where) { throw new TypeError_((where || "a value") + " is both " + show(a) + " and " + show(b)); }

function show(t) {
  if (!t) return "?";
  if (t.k === "ta") return (t.cnst ? "const " : "") + t.elem + "[]";
  if (t.k === "st") return "struct " + t.def.name;
  if (t.k === "arr") return show(t.of) + "[]";
  return t.k;
}

/* the C declaration of a value of type t named n; `field` for a struct member */
function cdecl(t, n, opts) {
  const o = opts || {};
  switch (t.k) {
    case "int": case "unknown": case "null": return "int32_t " + n;
    case "str": return "const char *" + n;
    case "ta": return (t.cnst ? "const " : "") + ELEM_C[t.elem] + " *" + n;
    case "st": return (o.value ? "" : "") + (t.cnst ? "const " : "") + "struct " + t.def.name + (o.value ? " " : " *") + n;
    case "arr":
      /* a pointer to constant structs is const once, before the struct */
      if (t.of.k === "st") return (t.cnst || t.of.cnst ? "const " : "") + "struct " + t.of.def.name + (t.ptrs ? " *const *" : " *") + n;
      return cdecl(t.of, (t.cnst ? "const *" : "*") + n, { value: true });
    case "surf": return "uint8_t *" + n;
    default: throw new Error("jsc: no C type for " + t.k);
  }
}

module.exports = { T, StructDef, unify, same, show, cdecl, isPtrLike, ELEM_C, ELEM_OF_CTOR, TypeError_, fname };
