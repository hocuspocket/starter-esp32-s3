/* jsc: a cartridge's game.js to C.

   The cartridge is a singleton, so the closure flattens: every module const and
   every `create` local becomes a file-scope static, `create`'s body becomes
   init(), and functions nested in functions are lifted beside the others with
   the locals they capture promoted to statics. Types come from a fixpoint over
   the whole program (each binding, field, parameter and return gets one type),
   then one more pass writes C. Anything outside the subset stops the compile
   with the line and what to do instead; tools/jsc/README.md lists the subset. */
"use strict";
const acorn = require("acorn");
const API = require("./api.js");
const { snapshot, wantedKeys } = require("./snapshot.js");
const { T, StructDef, unify, same, show, cdecl, ELEM_C, ELEM_OF_CTOR, TypeError_, fname } = require("./types.js");

const RESERVED = new Set(("auto break case char const continue default do double else enum extern float for goto if inline int long " +
  "register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while _Bool _Complex " +
  "abs div exit free malloc calloc memcpy memset memmove strlen strcmp printf snprintf sprintf time floor ceil sin cos tan round " +
  "index rand random log exp pow sqrt fabs main jc jcx jcy NULL bool true false errno signal raise abort assert").split(/\s+/));
const BIG_ARRAY = 4096;   // a typed array of this many bytes or more lives in big memory

class CompileError extends Error {}

function walk(node, fn, parent) {
  if (!node || typeof node.type !== "string") return;
  node.parent = parent || null;
  fn(node);
  for (const k of Object.keys(node)) {
    if (k === "parent" || k === "loc") continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach((x) => walk(x, fn, node));
    else if (v && typeof v.type === "string") walk(v, fn, node);
  }
}

function cstr(s) {
  return "\"" + String(s).replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n") + "\"";
}
function cnum(v) {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v >= -2147483648 && v <= 2147483647) return v < 0 ? "(" + v + ")" : String(v);
  return "INT64_C(" + v + ")";
}
function isInt32(v) { return Number.isInteger(v) && v >= -2147483648 && v <= 2147483647; }

class Compiler {
  /* opts.snapshot, if given, supplies the snapshot instead of running the game: it is
     called with the keys the program would take (snapshot.js wantedKeys) and returns
     the values as a Map (game data, tools/jsc/data.js). */
  constructor(cfg, src, model, opts) {
    this.given = opts && opts.snapshot;
    this.cfg = cfg;
    this.src = src;
    this.model = model;
    this.ast = acorn.parse(src, { ecmaVersion: 2020, locations: true });
    walk(this.ast, () => {});
    this.info = new Map();       // declaration node -> D
    this.fns = new Map();        // function node -> F
    this.structs = [];           // StructDefs of the game's own objects
    this.cnames = new Set();
    this.changed = false;
    this.mode = "type";
    this.rows = new Map();       // D -> name of its snd_row_t table
    this.dataGlobals = [];       // constant tables the game declares, emitted as const data
    this.rowTables = new Map();  // content -> name of a snd_row_t table made from constant data
    this.helpers = new Map();    // name -> C of a small function the code needs (array searches)
    this.tmpN = 0;
  }

  /* ---------------------------------------------------------------- errors */
  err(node, msg) {
    const line = node && node.loc ? node.loc.start.line : 0;
    const text = line ? this.src.split("\n")[line - 1].trim() : "";
    throw new CompileError(this.cfg.source + ":" + line + ": " + msg + (text ? "\n    " + text.slice(0, 120) : ""));
  }
  line(node) { return node && node.loc ? node.loc.start.line : 0; }

  cname(want) {
    let n = want.replace(/[^A-Za-z0-9_]/g, "_");
    if (RESERVED.has(n) || /^(con_|snd_|fx_|jsc_|BTN_|CON_)/.test(n)) n = n + "_";
    let k = n, i = 2;
    while (this.cnames.has(k)) k = n + "_" + (i++);
    this.cnames.add(k);
    return k;
  }

  /* ---------------------------------------------------------------- skeleton */
  skeleton() {
    const prog = this.ast.body;
    const iife = prog.find((s) => s.type === "ExpressionStatement" && s.expression.type === "CallExpression" &&
      s.expression.callee.type === "FunctionExpression");
    if (!iife) this.err(prog[0], "a cartridge is one (function () { ... })() around everything");
    this.moduleFn = iife.expression.callee;
    this.moduleStmts = [];
    for (const s of this.moduleFn.body.body) {
      if (s.type === "ExpressionStatement" && s.directive) continue;
      if (this.isGuard(s)) continue;
      if (s.type === "ExpressionStatement" && this.isCall(s.expression, "ROM", "register")) { this.register = s.expression.arguments[0]; continue; }
      this.moduleStmts.push(s);
    }
    if (!this.register || this.register.type !== "ObjectExpression") this.err(this.moduleFn, "no ROM.register({ ... }) found");
    this.reg = {};
    for (const p of this.register.properties) this.reg[p.key.name || p.key.value] = p.value;
    const create = this.reg.create;
    if (!create || create.type !== "FunctionExpression") this.err(this.register, "the registration has no create: function (api) { ... }");
    this.createFn = create;
    this.createStmts = [];
    for (const s of create.body.body) {
      if (s.type === "ExpressionStatement" && s.directive) continue;
      if (s.type === "ReturnStatement") { this.runReturn = s; continue; }
      this.createStmts.push(s);
    }
    if (!this.runReturn || !this.isCall(this.runReturn.argument, "HOCUS", "run")) this.err(create, "create must end with return HOCUS.run({ update, draw, ... }, stateDigest, stats)");
    const ra = this.runReturn.argument.arguments;
    this.hooks = {};
    for (const p of ra[0].properties) this.hooks[p.key.name] = p.value;
    this.digestRef = ra[1];
    this.statsRef = ra[2];
  }
  isCall(e, obj, prop) {
    return e && e.type === "CallExpression" && e.callee.type === "MemberExpression" && e.callee.object.type === "Identifier" &&
      e.callee.object.name === obj && e.callee.property.name === prop;
  }
  /* `if (typeof HOCUS !== "function" || ...) return;` */
  isGuard(s) {
    if (s.type !== "IfStatement" || !s.consequent || s.consequent.type !== "ReturnStatement" || s.consequent.argument) return false;
    let typeofSeen = false;
    walk(s.test, (n) => { if (n.type === "UnaryExpression" && n.operator === "typeof") typeofSeen = true; }, s);
    return typeofSeen;
  }

  /* ---------------------------------------------------------------- declarations */
  decl(node, name, level, kind, init) {
    let D = this.info.get(node);
    if (!D) {
      D = { node, name, level, kind, init, t: T.unknown, cname: null, written: false, needsLen: false, used: false };
      this.info.set(node, D);
    }
    return D;
  }
  setT(D, t, where) {
    let u;
    try { u = unify(D.t, t, where || D.name); } catch (e) { if (e instanceof TypeError_) this.err(D.node, e.message); throw e; }
    if (!same(u, D.t) || u.cnst !== D.t.cnst || (u.k === "arr" && u.of && D.t.of && u.of.cnst !== D.t.of.cnst)) { D.t = u; this.changed = true; }
    return D.t;
  }
  fnInfo(node, name, level) {
    let F = this.fns.get(node);
    if (!F) {
      F = { node, name, level, cname: null, params: [], ret: T.unknown, retValue: false, pure: true, sawReturnValue: false, liftedFrom: null };
      node.params.forEach((p) => {
        if (p.type !== "Identifier") this.err(p, "parameters are plain names");
        F.params.push(this.decl(p, p.name, "param", "param", null));
      });
      this.fns.set(node, F);
    }
    return F;
  }

  /* Statics: everything declared at module level and in create, and the locals a
     nested function captures. They are found once, by walking the declarations. */
  declareStatics() {
    this.statics = [];
    this.moduleScope = new Map();
    this.createScope = new Map();
    const declareIn = (stmts, scope, level) => {
      for (const s of stmts) {
        if (s.type === "VariableDeclaration") {
          for (const d of s.declarations) {
            const D = this.decl(d, d.id.name, level, s.kind, d.init);
            if (!D.cname) D.cname = this.cname(d.id.name);
            scope.set(d.id.name, D);
            this.statics.push(D);
          }
        } else if (s.type === "FunctionDeclaration") {
          const F = this.fnInfo(s, s.id.name, level);
          if (!F.cname) F.cname = this.cname(s.id.name);
          scope.set(s.id.name, { fn: F, name: s.id.name, kind: "fn", level });
        }
      }
    };
    declareIn(this.moduleStmts, this.moduleScope, "module");
    declareIn(this.createStmts, this.createScope, "create");
    this.createFn.params.forEach((p) => this.createScope.set(p.name, { name: p.name, kind: "obj", obj: { kind: "api" } }));
    /* nested functions anywhere: lifted, and their captures promoted */
    for (const F of Array.from(this.fns.values())) this.liftNested(F.node, F.cname);
  }
  liftNested(fnNode, owner) {
    const locals = new Map();
    const nested = [];
    const scan = (n, depth) => {
      if (!n || typeof n.type !== "string") return;
      if (n !== fnNode && (n.type === "FunctionDeclaration")) { nested.push(n); return; }
      if (n !== fnNode && (n.type === "FunctionExpression")) return;
      if (n.type === "VariableDeclarator" && n.id.type === "Identifier") locals.set(n.id.name, n);
      for (const k of Object.keys(n)) {
        if (k === "parent" || k === "loc") continue;
        const v = n[k];
        if (Array.isArray(v)) v.forEach((x) => scan(x, depth));
        else if (v && typeof v.type === "string") scan(v, depth);
      }
    };
    scan(fnNode.body, 0);
    fnNode.params.forEach((p) => locals.set(p.name, p));
    for (const nf of nested) {
      const F = this.fnInfo(nf, nf.id.name, "lifted");
      F.liftedFrom = fnNode;
      if (!F.cname) F.cname = this.cname(owner + "__" + nf.id.name);
      /* what it reads of its owner's locals */
      const own = new Set(nf.params.map((p) => p.name));
      walk(nf.body, (n) => { if (n.type === "VariableDeclarator") own.add(n.id.name); }, nf);
      walk(nf.body, (n) => {
        if (n.type !== "Identifier" || own.has(n.name)) return;
        const p = n.parent;
        if (p && p.type === "MemberExpression" && p.property === n && !p.computed) return;
        if (p && p.type === "Property" && p.key === n) return;
        const decl = locals.get(n.name);
        if (!decl) return;
        const D = this.decl(decl, n.name, "promoted", "let", decl.init || null);
        if (decl.type === "Identifier") this.err(n, "a nested function reads its owner's parameter " + n.name + "; pass it in instead");
        D.level = "promoted";
        if (!D.cname) D.cname = this.cname(owner + "__" + n.name);
      }, nf);
      this.liftNested(nf, F.cname);
    }
  }

  /* ---------------------------------------------------------------- scopes */
  lookup(ctx, name) {
    for (let i = ctx.scopes.length - 1; i >= 0; i--) { const v = ctx.scopes[i].get(name); if (v) return v; }
    if (this.createScope.has(name) && ctx.inCreate) return this.createScope.get(name);
    if (this.moduleScope.has(name)) return this.moduleScope.get(name);
    if (this.model.globals[name]) return { kind: "asset", name };
    if (name === "HOCUS") return { kind: "obj", obj: { kind: "HOCUS" } };
    if (name === "undefined") return { kind: "undef" };
    return null;
  }

  /* ---------------------------------------------------------------- the program */
  run() {
    this.skeleton();
    this.declareStatics();
    this.snap = this.given ? this.given(wantedKeys(this)) : this.cfg.noSnapshot ? new Map() : snapshot(this);
    for (let pass = 0; pass < 16; pass++) {
      this.changed = false;
      this.mode = "type";
      this.compileAll();
      if (!this.changed) break;
      if (pass === 15) throw new CompileError("jsc: the types did not settle after 16 passes");
    }
    this.mode = "emit";
    this.compileAll();
    return this.assemble();
  }

  compileAll() {
    this.out = { fns: new Map(), moduleInit: [], init: [] };
    this.queue = [];
    this.seen = new Set();
    this.statics.forEach((D) => { D.used = false; });
    /* module code, then create's body, then the hooks */
    this.out.moduleInit = this.body(this.moduleStmts, { inCreate: false, fn: null, level: "module" });
    this.out.init = this.body(this.createStmts, { inCreate: true, fn: null, level: "create" });
    const need = (ref, what) => {
      if (!ref) return null;
      if (ref.type !== "Identifier") this.err(ref, what + " must name a function declared in create");
      const b = this.createScope.get(ref.name) || this.moduleScope.get(ref.name);
      if (!b || b.kind !== "fn") this.err(ref, what + " must name a function");
      this.enqueue(b.fn);
      return b.fn;
    };
    this.updateF = need(this.hooks.update, "update");
    this.drawF = need(this.hooks.draw, "draw");
    this.digestF = need(this.digestRef, "the digest");
    this.statsF = this.statsRef && !(this.statsRef.type === "Literal" && this.statsRef.value === null) ? need(this.statsRef, "stats") : null;
    const cov = this.reg.cover;
    if (cov) {
      if (!(cov.type === "CallExpression" && this.isCall(cov, "HOCUS", "cover") && cov.arguments[0].type === "Identifier")) this.err(cov, "cover: HOCUS.cover(drawCover)");
      const b = this.moduleScope.get(cov.arguments[0].name);
      if (!b || b.kind !== "fn") this.err(cov, "the cover must be a module function");
      this.coverF = b.fn;
      this.coverF.isCover = true;
      this.enqueue(b.fn);
    }
    while (this.queue.length) this.compileFn(this.queue.shift());
  }
  enqueue(F) { if (!this.seen.has(F)) { this.seen.add(F); this.queue.push(F); } }

  compileFn(F) {
    const node = F.node;
    const inCreate = F.level !== "module" && !(F.liftedFrom && this.fns.get(F.liftedFrom) && this.fns.get(F.liftedFrom).level === "module");
    const scope = new Map();
    F.params.forEach((D, i) => {
      if (!D.cname) D.cname = this.cname(node.params[i].name);
      scope.set(D.name, D);
      if (F.isCover) {
        if (i === 0) { D.t = T.obj({ kind: "gfx", offset: true }); D.obj = D.t.what; }
        else this.setT(D, T.int);
      }
    });
    /* a function sees the functions nested in it, and a lifted one also sees its owner's */
    const outer = new Map();
    const addNested = (fnNode, into) => {
      const visit = (n) => {
        if (!n || typeof n.type !== "string") return;
        if (n.type === "FunctionDeclaration" && n !== fnNode) { const G = this.fns.get(n); if (G) into.set(n.id.name, { fn: G, name: n.id.name, kind: "fn" }); return; }
        if (n.type === "FunctionExpression") return;
        if (n.type === "VariableDeclarator") { const D = this.info.get(n); if (D && D.level === "promoted") into.set(D.name, D); }
        for (const k of Object.keys(n)) {
          if (k === "parent" || k === "loc") continue;
          const v = n[k];
          if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v.type === "string") visit(v);
        }
      };
      visit(fnNode.body);
    };
    for (let o = F.liftedFrom; o; o = this.fns.get(o) && this.fns.get(o).liftedFrom) addNested(o, outer);
    addNested(node, outer);
    const ctx = { fn: F, scopes: [outer, scope], inCreate, level: "fn", cond: 0 };
    F.sawReturnValue = false;
    F.lines = this.blockBody(node.body.body, ctx);
  }

  /* ---------------------------------------------------------------- statements */
  body(stmts, ctx) {
    const lines = [];
    ctx.scopes = ctx.scopes || [];
    ctx.cond = 0;
    for (const s of stmts) {
      if (s.type === "FunctionDeclaration") continue;
      this.stmt(s, ctx, lines, 1);
    }
    return lines;
  }
  blockBody(stmts, ctx) {
    const lines = [];
    for (const s of stmts) this.stmt(s, ctx, lines, 1);
    return lines;
  }
  ind(n) { return "    ".repeat(n); }

  stmt(s, ctx, out, depth) {
    const I = this.ind(depth);
    const pre = [];
    ctx.pre = pre;
    const flush = () => { pre.forEach((l) => out.push(I + l)); pre.length = 0; };
    switch (s.type) {
      case "EmptyStatement": return;
      case "FunctionDeclaration":
        if (ctx.level === "fn") return;          // lifted
        return;
      case "ExpressionStatement": {
        if (s.directive) return;
        const e = s.expression;
        if (this.isDropped(e, ctx)) return;
        const c = this.exprStmt(e, ctx);
        flush();
        if (c) out.push(I + c + ";");
        return;
      }
      case "VariableDeclaration": {
        for (const d of s.declarations) {
          const lines = this.varDecl(s.kind, d, ctx);
          flush();
          lines.forEach((l) => out.push(I + l));
        }
        return;
      }
      case "IfStatement": {
        const tc = this.constTruth(s.test, ctx);
        if (tc === true) { this.stmtBlock(s.consequent, ctx, out, depth); return; }
        if (tc === false) { if (s.alternate) this.stmtBlock(s.alternate, ctx, out, depth); return; }
        const c = this.cond(s.test, ctx);
        flush();
        out.push(I + "if (" + this.strip(c) + ") {");
        this.stmtBlock(s.consequent, ctx, out, depth + 1);
        if (s.alternate) {
          if (s.alternate.type === "IfStatement") {
            const sub = [];
            this.stmt(s.alternate, ctx, sub, depth);
            out.push(I + "} else " + sub[0].trim());
            for (let i = 1; i < sub.length; i++) out.push(sub[i]);
            return;
          }
          out.push(I + "} else {");
          this.stmtBlock(s.alternate, ctx, out, depth + 1);
        }
        out.push(I + "}");
        return;
      }
      case "ForStatement": {
        ctx.scopes.push(new Map());
        let init = "";
        if (s.init) {
          if (s.init.type === "VariableDeclaration") {
            const parts = s.init.declarations.map((d) => this.varDecl(s.init.kind, d, ctx, true));
            const decls = parts.map((p) => p.join(" "));
            /* one C declaration may hold several names only when they share a type */
            const types = parts.map((p) => p[0].split(" ")[0]);
            init = types.every((t) => t === types[0]) && decls.length > 1
              ? types[0] + " " + decls.map((x) => x.slice(types[0].length + 1).replace(/;$/, "")).join(", ")
              : decls.map((x) => x.replace(/;$/, "")).join("; ");
            init = init.replace(/;$/, "");
          } else init = this.exprStmt(s.init, ctx);
        }
        const test = s.test ? this.strip(this.cond(s.test, ctx)) : "";
        const upd = s.update ? this.exprStmt(s.update, ctx) : "";
        if (pre.length) this.err(s, "a for loop's head cannot hold two calls whose order matters; take them into locals");
        out.push(I + "for (" + init + "; " + test + "; " + upd + ") {");
        this.stmtBlock(s.body, ctx, out, depth + 1);
        out.push(I + "}");
        ctx.scopes.pop();
        return;
      }
      case "WhileStatement": {
        const c = this.cond(s.test, ctx);
        if (pre.length) this.err(s, "a while test cannot hold two calls whose order matters");
        out.push(I + "while (" + this.strip(c) + ") {");
        this.stmtBlock(s.body, ctx, out, depth + 1);
        out.push(I + "}");
        return;
      }
      case "DoWhileStatement": {
        out.push(I + "do {");
        this.stmtBlock(s.body, ctx, out, depth + 1);
        const c = this.cond(s.test, ctx);
        if (pre.length) this.err(s, "a do-while test cannot hold two calls whose order matters");
        out.push(I + "} while (" + this.strip(c) + ");");
        return;
      }
      case "BlockStatement": {
        out.push(I + "{");
        this.stmtBlock(s, ctx, out, depth + 1);
        out.push(I + "}");
        return;
      }
      case "BreakStatement": if (s.label) this.err(s, "labelled break is not in the subset"); out.push(I + "break;"); return;
      case "ContinueStatement": if (s.label) this.err(s, "labelled continue is not in the subset"); out.push(I + "continue;"); return;
      case "ReturnStatement": {
        const F = ctx.fn;
        if (!F) this.err(s, "return outside a function");
        if (!s.argument || (s.argument.type === "Identifier" && s.argument.name === "undefined")) {
          if (s.argument) { F.undefReturn = true; }
          out.push(I + (F.ret.k === "unknown" || F.ret.k === "null" || !F.sawReturnValueEver ? "return;" : "return " + this.zeroOf(F.ret) + ";"));
          return;
        }
        F.sawReturnValue = true;
        F.sawReturnValueEver = true;
        const e = this.ex(s.argument, ctx);
        let c;
        if (e.t.k === "st") {
          if (s.argument.type === "ObjectExpression" || (e.value && !e.lval)) {
            /* a new object: one instance for this return, handed back by pointer; a caller that keeps
               it in a declared name copies it, so two results can be held at once */
            F.retFresh = true;
            /* a ring of instances for this return, in big memory: a result kept in a field or a local stays
               itself for the next K calls (objectRing, 16 by default); one pushed into an array moves there */
            const K = this.cfg.objectRing || 16;
            const r = "jsc_ret" + this.line(s), sn = "struct " + e.t.def.name;
            flush();
            out.push(I + "static " + sn + " *" + r + ";");
            out.push(I + "static int32_t " + r + "_i;");
            out.push(I + "if (!" + r + ") " + r + " = (" + sn + " *)jsc_alloc_zero(" + K + " * sizeof(" + sn + "));");
            out.push(I + sn + " *" + r + "_p = &" + r + "[" + r + "_i];");
            out.push(I + r + "_i = (" + r + "_i + 1) % " + K + ";");
            out.push(I + "*" + r + "_p = " + (e.isPtr ? "*" + e.c : e.c) + ";");
            this.setFnRet(F, e.t, s);
            out.push(I + "return " + r + "_p;");
            return;
          }
          c = this.toPtr(e, s);
        } else if (e.t.k === "ta" || e.t.k === "arr") {
          /* an array goes back with its length beside it, in <function>__retlen */
          F.retArr = true;
          const ln = this.lenOf(e, s);
          flush();
          out.push(I + F.cname + "__retlen = " + ln + ";");
          this.setFnRet(F, e.t, s);
          out.push(I + "return " + e.c + ";");
          return;
        } else c = this.coerceTo(e, F.ret.k === "unknown" ? e.t : F.ret, s);
        this.setFnRet(F, e.t, s);
        flush();
        out.push(I + "return " + c + ";");
        return;
      }
      case "ThrowStatement": {
        const a = s.argument;
        let msg = "error";
        if (a.type === "NewExpression" && a.arguments[0]) { const v = this.constVal(a.arguments[0], ctx); if (typeof v === "string") msg = v; else msg = "error at line " + this.line(s); }
        out.push(I + "jsc_abort(" + cstr(msg) + ");");
        return;
      }
      case "SwitchStatement": this.err(s, "switch is not in the subset yet (jsc v3)"); return;
      case "TryStatement": this.err(s, "try is not in the subset"); return;
      case "ForInStatement": case "ForOfStatement": this.err(s, "for..in and for..of are not in the subset; loop over an index"); return;
      case "LabeledStatement": this.err(s, "labels are not in the subset"); return;
      default: this.err(s, "a " + s.type + " is not in the subset");
    }
  }
  stmtBlock(s, ctx, out, depth) {
    if (s.type === "BlockStatement") {
      ctx.scopes.push(new Map());
      for (const x of s.body) this.stmt(x, ctx, out, depth);
      ctx.scopes.pop();
    } else this.stmt(s, ctx, out, depth);
  }
  isDropped(e, ctx) {
    if (e.type !== "CallExpression" || e.callee.type !== "MemberExpression") return false;
    const o = this.exNoEmit(e.callee.object, ctx);
    if (o && o.t.k === "obj" && o.obj.kind === "api") return true;     // api.setStatus and the rest of the page
    if (o && o.t.k === "obj") {
      const ns = o.obj.kind, name = e.callee.property.name;
      const tab = API[ns];
      if (tab && tab[name] && tab[name].drop) return true;
    }
    return false;
  }
  exNoEmit(node, ctx) {
    try { return this.ex(node, Object.assign({}, ctx, { pre: [] })); } catch (e) { return null; }
  }
  zeroOf(t) { return t.k === "int" ? "0" : "NULL"; }

  /* a declaration: statics become assignments in init (or module_init), locals become C locals */
  varDecl(kind, d, ctx, inFor) {
    if (d.id.type !== "Identifier") this.err(d, "destructuring is not in the subset");
    let D = this.info.get(d);
    const isStatic = !!D && (D.level === "module" || D.level === "create");
    if (!isStatic && (!D || D.level !== "promoted")) {
      D = this.decl(d, d.id.name, "local", kind, d.init);
      D.cname = d.id.name.replace(/[^A-Za-z0-9_]/g, "_");
      if (RESERVED.has(D.cname)) D.cname += "_";
      ctx.scopes[ctx.scopes.length - 1].set(d.id.name, D);
    } else if (D && D.level === "promoted") {
      ctx.scopes[ctx.scopes.length - 1].set(d.id.name, D);
      if (this.statics.indexOf(D) < 0) this.statics.push(D);
    }
    D.kind = kind;
    const init = d.init;
    const lines = [];
    if (!init) {
      if (D.t.k === "unknown") this.setT(D, T.int);
      D.storage = D.storage || "scalar";
      if (isStatic || D.level === "promoted") { lines.push(D.cname + (D.t.k === "str" ? " = jsc_str(NULL);" : " = " + this.zeroOf(D.t) + ";")); return lines; }
      return [cdecl(D.t, D.cname) + " = " + this.zeroOf(D.t) + ";"];
    }
    /* compile-time things: aliases of the console, of assets, constants */
    const alias = kind === "const" ? this.aliasOf(init, ctx) : null;
    if (alias) { D.alias = alias; D.storage = "alias"; D.t = alias.t; return []; }
    if (kind === "const") {
      const v = this.constVal(init, ctx);
      if (v !== undefined && (typeof v === "number" || typeof v === "boolean" || typeof v === "string")) {
        D.cv = typeof v === "boolean" ? (v ? 1 : 0) : v;
        D.storage = "const";
        this.setT(D, typeof v === "string" ? T.str : T.int);
        if (isStatic || D.level === "promoted") return [];
        return inFor ? [cdecl(D.t, D.cname) + " = " + (typeof v === "string" ? cstr(v) : cnum(D.cv)) + ";"] : [];
      }
    }
    /* what the set-up computed, taken from running it (snapshot.js) */
    if (isStatic && this.snap && this.snap.has(D.name + "@" + D.level)) {
      const v = this.snap.get(D.name + "@" + D.level);
      if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") {
        D.cv = typeof v === "boolean" ? (v ? 1 : 0) : v; D.storage = "const"; this.setT(D, typeof v === "string" ? T.str : T.int);
        return [];
      }
      if (v === null) { D.storage = "null"; D.t = T.nul; return []; }
      if (v !== null && (!Array.isArray(v) || v.length) && (Array.isArray(v) || ArrayBuffer.isView(v) || Object.keys(v).length)) {
        D.alias = this.constData(D, v); D.storage = "alias"; D.t = D.alias.t;
        return [];
      }
    }
    /* constant tables: an object, or an array of arrays or objects, all constants and never written */
    if (kind === "const" && (init.type === "ObjectExpression" || (init.type === "ArrayExpression" && init.elements.some((x) => x && (x.type === "ArrayExpression" || x.type === "ObjectExpression")))) &&
        !this.isWritten(D, ctx) && !(init.type === "ArrayExpression" && init.elements.length && init.elements.every((x) => x && x.type === "ArrayExpression" && x.elements.length === 6))) {
      const v = this.deepConst(init, ctx);
      if (v !== undefined && (Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0)) {
        D.alias = this.constData(D, v); D.storage = "alias"; D.t = D.alias.t;
        return [];
      }
    }
    /* storage that is an array */
    if (init.type === "ArrayExpression") return this.arrayDecl(D, init, ctx, isStatic);
    if (init.type === "NewExpression" && init.callee.type === "Identifier" && ELEM_OF_CTOR[init.callee.name]) return this.typedDecl(D, init, ctx, isStatic);
    if (init.type === "CallExpression" && init.callee.type === "MemberExpression" && init.callee.property.name === "fill" &&
        init.callee.object.type === "NewExpression" && init.callee.object.callee.type === "Identifier" && ELEM_OF_CTOR[init.callee.object.callee.name]) {
      const lines = this.typedDecl(D, init.callee.object, ctx, isStatic);
      const v = this.ex(init.arguments[0], ctx);
      const k = "jsc_k" + (this.tmpN++);
      const n = D.lenCv !== undefined ? D.lenCv : D.cname + "__len";
      lines.push("for (int32_t " + k + " = 0; " + k + " < " + n + "; " + k + "++) " + D.cname + "[" + k + "] = " + this.coerceElem(v, D.t, init) + ";");
      return lines;
    }
    if (init.type === "ObjectExpression") {
      const def = this.structOf(D, init, ctx);
      D.storage = "value";
      this.setT(D, T.st(def, false));
      const lit = this.objLit(init, def, ctx);
      if (isStatic || D.level === "promoted") return [D.cname + " = " + lit + ";"];
      return ["struct " + def.name + " " + D.cname + " = " + lit + ";"];
    }
    if (init.type === "CallExpression" && init.callee.type === "MemberExpression" && init.callee.property.name === "surface") {
      const o = this.exNoEmit(init.callee.object, ctx);
      if (o && o.t.k === "obj" && o.obj.kind === "gfx") return this.surfaceDecl(D, init, ctx);
    }
    const e = this.ex(init, ctx);
    if (kind === "const" && e.lenLv && (init.type === "Identifier" || init.type === "MemberExpression")) {
      /* another name for the same array: the same C, so it shares as JavaScript does */
      D.alias = e; D.storage = "alias"; D.t = e.t;
      return [];
    }
    if (e.t.k === "st") {
      /* a literal is held in place. A new object a function returned is one instance per return site that
         lives for good: a local points at it (and may be NULL, as JavaScript's may be null); a static keeps
         its own copy, so two calls' results can be kept at once. Anything else is pointed at. */
      D.storage = (e.value && !e.lval) || (e.fresh && (isStatic || D.level === "promoted")) ? "value" : "ptr";
      if (e.fresh && D.storage === "ptr") { if (!D.fresh) this.changed = true; D.fresh = true; }   // pushing it copies it
      this.setT(D, e.t);
    } else this.setT(D, e.t.k === "null" ? T.unknown : e.t, D.name);
    if (D.t.k === "ta" && e.len !== undefined) D.lenInit = e.len;
    if (D.t.k === "str" && (isStatic || D.level === "promoted")) {
      const v = e.t.k === "null" ? "NULL" : (e.t.k === "str" ? e.c : this.toStr(e).c);
      return [D.cname + " = jsc_str(" + v + ");"];
    }
    const val = this.store(D, e, init);
    const lenLine = (D.needsLen && (D.t.k === "ta" || D.t.k === "arr")) ? this.lenOf(e, init) : null;
    if (isStatic || D.level === "promoted") {
      const l = [D.cname + " = " + val + ";"];
      if (lenLine) l.push(D.cname + "__len = " + lenLine + ";");
      return l;
    }
    const l = [this.localDecl(D) + " = " + val + ";"];
    if (lenLine) l.push("int32_t " + D.cname + "__len = " + lenLine + ";");
    return l;
  }
  localDecl(D) {
    if (D.t.k === "st") return D.storage === "value" ? (D.t.cnst ? "const " : "") + "struct " + D.t.def.name + " " + D.cname
      : (D.t.cnst ? "const " : "") + "struct " + D.t.def.name + " *" + D.cname;
    return cdecl(D.t.k === "unknown" ? T.int : D.t, D.cname);
  }
  /* the C of storing e into D */
  store(D, e, node) {
    if (D.t.k === "st") {
      if (D.storage === "value") return e.isPtr ? "*" + e.c : e.c;
      return this.toPtr(e, node);
    }
    return this.coerceTo(e, D.t, node);
  }

  aliasOf(init, ctx) {
    /* typeof X !== "undefined" ? X : null, for a bank the shell loaded */
    if (init.type === "ConditionalExpression" && init.test.type === "BinaryExpression" && init.test.left.type === "UnaryExpression" &&
        init.test.left.operator === "typeof" && init.consequent.type === "Identifier" && this.model.globals[init.consequent.name])
      return this.assetRoot(init.consequent.name);
    if (init.type === "LogicalExpression" || init.type === "ConditionalExpression") {
      const e = this.exNoEmit(init, ctx);
      if (e && e.apath && e.av !== undefined && typeof e.av === "object" && e.av !== null) return e;
      return null;
    }
    if (init.type === "Identifier" || init.type === "MemberExpression" || init.type === "CallExpression") {
      if (init.type === "CallExpression" && !(init.callee.type === "Identifier" && init.callee.name === "HOCUS")) return null;
      if (init.type === "CallExpression") return { t: T.obj({ kind: "con" }), obj: { kind: "con" }, c: "", pure: true };
      const e = this.exNoEmit(init, ctx);
      if (!e) return null;
      if (e.t.k === "obj") return e;
      if (e.apath && e.av !== undefined && typeof e.av === "object" && e.av !== null) return e;
    }
    return null;
  }

  arrayDecl(D, init, ctx, isStatic) {
    const els = init.elements;
    const consts = els.map((x) => this.constVal(x, ctx));
    const allNum = els.length && consts.every((v) => typeof v === "number" || typeof v === "boolean");
    const allStr = els.length && consts.every((v) => typeof v === "string");
    const rows = els.length && els.every((x) => x && x.type === "ArrayExpression" && x.elements.length === 6) &&
      els.every((x) => x.elements.every((y) => typeof this.constVal(y, ctx) === "number"));
    const cap = this.capacityOf(D, els.length, ctx);
    if (rows) {
      D.storage = "rows";
      D.t = { k: "rows" };
      if (!this.rows.has(D)) this.rows.set(D, { name: D.cname || this.cname(D.name), rows: els.map((x) => x.elements.map((y) => this.constVal(y, ctx))) });
      return [];
    }
    const written = this.isWritten(D, ctx);
    if (allNum && !written && cap === els.length) {
      D.storage = "constarr";
      D.cap = els.length;
      this.setT(D, T.ta("i32", true));
      D.t.plain = true;
      D.values = consts.map((v) => (typeof v === "boolean" ? (v ? 1 : 0) : v));
      D.lenCv = els.length;
      if (!isStatic && D.level !== "promoted") return ["static const int32_t " + D.cname + "[" + els.length + "] = { " + D.values.join(", ") + " };"];
      return [];
    }
    if (allStr && !written && cap === els.length) {
      D.storage = "conststrs";
      D.cap = els.length;
      this.setT(D, T.arr(T.str, true));
      D.values = consts;
      D.lenCv = els.length;
      if (!isStatic && D.level !== "promoted") return ["static const char *const " + D.cname + "[" + els.length + "] = { " + consts.map(cstr).join(", ") + " };"];
      return [];
    }
    if (!isStatic && D.level !== "promoted") {
      /* a local array: C array of its room, and a length beside it */
      const pushes = this.countPushes(D, ctx);
      D.storage = "localarray";
      D.cap = pushes ? Math.max(els.length, this.cfg.defaultCapacity || 16) : Math.max(1, els.length);
      D.capGuessed = pushes > 0;
      const es = els.map((x) => this.ex(x, ctx));
      es.forEach((e, i) => this.setElemT(D, e, els[i]));
      /* static: one buffer for this place in the code, since the array may be returned */
      const lines = ["static " + this.arrDecl(D) + ";", "int32_t " + D.cname + "_len = " + els.length + ";"];
      es.forEach((e, i) => lines.push(D.cname + "[" + i + "] = " + this.storeElem(D, e, els[i]) + ";"));
      return lines;
    }
    /* a growable array: a static C array of its capacity and a length */
    D.storage = "array";
    D.cap = cap;
    const lines = [D.cname + "_len = 0;"];
    els.forEach((x, i) => {
      const e = this.ex(x, ctx);
      this.setElemT(D, e, x);
      lines.push(D.cname + "[" + i + "] = " + this.storeElem(D, e, x) + ";");
      lines.push(D.cname + "_len = " + (i + 1) + ";");
    });
    return lines;
  }
  /* the C declaration of an array binding's storage */
  arrDecl(D) {
    const t = D.t;
    if (t.k === "arr" && t.of.k === "st" && t.ptrs) return "struct " + t.of.def.name + " *" + D.cname + "[" + D.cap + "]";
    if (t.k === "ta") return ELEM_C[t.elem] + " " + D.cname + "[" + D.cap + "]";
    if (t.k === "arr" && t.of.k === "st") return "struct " + t.of.def.name + " " + D.cname + "[" + D.cap + "]";
    if (t.k === "arr") return cdecl(t.of, D.cname + "[" + D.cap + "]");
    return "int32_t " + D.cname + "[" + D.cap + "]";
  }
  countPushes(D, ctx) {
    let n = 0;
    const fn = ctx.fn ? ctx.fn.node : this.moduleFn;
    walk(fn, (x) => {
      if (x.type === "CallExpression" && x.callee.type === "MemberExpression" && x.callee.object.type === "Identifier" &&
          x.callee.object.name === D.name && x.callee.property.name === "push") n++;
    }, fn.parent);
    return n;
  }
  setElemT(D, e, node) {
    if (e.t.k === "unknown") return;           // learnt on a later pass
    if (e.t.k === "st" && (e.isPtr || e.arrE || e.field) && !e.fresh) {
      /* an existing object goes in: the array holds references, as JavaScript's does */
      if (!D.refs) { D.refs = true; this.changed = true; }
    }
    if (e.t.k === "int" || e.t.k === "null" && D.t.k === "ta") { const t = T.ta("i32", false); t.plain = true; this.setT(D, t); if (D.t.k === "ta") D.t.plain = true; return; }
    if (e.t.k === "st") {
      this.setT(D, T.arr(T.st(e.t.def, false), false));
      if (D.refs) D.t.ptrs = true;
      return;
    }
    this.setT(D, T.arr(e.t, false));
    void node;
  }
  storeElem(D, e, node) {
    if (D.t.k === "ta") return this.coerceElem(e, D.t, node);
    if (D.t.k === "arr" && D.t.of.k === "st" && D.t.ptrs) return this.toPtr(e, node);
    if (D.t.k === "arr" && D.t.of.k === "st") return e.isPtr ? "*" + e.c : e.c;
    return e.c;
  }
  /* how many elements a growable array can hold: its literal plus every push, in loops of a fixed count */
  capacityOf(D, initial, ctx) {
    if (this.cfg.capacity && Object.hasOwn(this.cfg.capacity, D.name)) {
      const set = this.cfg.capacity[D.name];
      if (set < initial) throw new CompileError("build.capacity." + D.name + " in games/" + this.cfg.id + "/cart.json is " + set + ", and the array starts with " + initial + " elements");
      return set;
    }
    let cap = initial;
    let unknown = null;
    walk(this.moduleFn, (n) => {
      if (n.type !== "CallExpression" || n.callee.type !== "MemberExpression" || n.callee.property.name !== "push") return;
      if (n.callee.object.type !== "Identifier" || n.callee.object.name !== D.name) return;
      let mult = 1;
      for (let p = n.parent; p && p !== this.moduleFn; p = p.parent) {
        if (p.type === "ForStatement") {
          const k = this.tripCount(p, ctx);
          if (k === null) { unknown = n; return; }
          mult *= k;
        } else if (p.type === "WhileStatement" || p.type === "DoWhileStatement") { unknown = n; return; }
        else if (p.type === "FunctionDeclaration" || p.type === "FunctionExpression") {
          if (p !== this.createFn) { unknown = n; return; }
          break;
        }
      }
      cap += mult;
    });
    if (unknown) {
      /* jsc cannot count it: a default room, every push checked against it in every build */
      D.capGuessed = true;
      return Math.max(cap, this.cfg.defaultCapacity || 16);
    }
    return cap;
  }
  tripCount(f, ctx) {
    if (!f.init || f.init.type !== "VariableDeclaration" || f.init.declarations.length !== 1 || !f.test || !f.update) return null;
    const d = f.init.declarations[0], name = d.id.name;
    let v = this.constVal(d.init, ctx);
    if (typeof v !== "number") return null;
    const t = f.test, u = f.update;
    if (t.type !== "BinaryExpression" || t.left.type !== "Identifier" || t.left.name !== name) return null;
    const lim = this.constVal(t.right, ctx);
    if (typeof lim !== "number") return null;
    let step;
    if (u.type === "UpdateExpression" && u.argument.name === name) step = u.operator === "++" ? 1 : -1;
    else if (u.type === "AssignmentExpression" && u.left.name === name && (u.operator === "+=" || u.operator === "-=")) {
      const s = this.constVal(u.right, ctx);
      if (typeof s !== "number") return null;
      step = u.operator === "+=" ? s : -s;
    } else return null;
    const test = { "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b, "!==": (a, b) => a !== b }[t.operator];
    if (!test) return null;
    let n = 0;
    while (test(v, lim) && n < 1e6) { v += step; n++; }
    return n;
  }
  isWritten(D, ctx) {
    if (D._written !== undefined) return D._written;
    let w = false;
    walk(this.moduleFn, (n) => {
      if (n.type === "AssignmentExpression" || n.type === "UpdateExpression") {
        const tgt = n.type === "AssignmentExpression" ? n.left : n.argument;
        if (tgt.type === "MemberExpression" && tgt.object.type === "Identifier" && tgt.object.name === D.name) w = true;
      }
      if (n.type === "CallExpression" && n.callee.type === "MemberExpression" && n.callee.object.type === "Identifier" &&
          n.callee.object.name === D.name && ["push", "set", "fill", "splice"].indexOf(n.callee.property.name) >= 0) w = true;
    });
    void ctx;
    D._written = w;
    return w;
  }

  typedDecl(D, init, ctx, isStatic) {
    const elem = ELEM_OF_CTOR[init.callee.name];
    const a = init.arguments[0];
    this.setT(D, T.ta(elem, false));
    if (a && a.type === "ArrayExpression") {
      const vals = a.elements.map((x) => this.constVal(x, ctx));
      if (!vals.every((v) => typeof v === "number")) this.err(a, "a typed array from a literal takes constants");
      const written = this.isWritten(D, ctx);
      D.cap = vals.length; D.lenCv = vals.length; D.values = vals;
      D.storage = written ? "typed" : "consttyped";
      if (!written) { D.t = T.ta(elem, true); }
      if (written && (isStatic || D.level === "promoted")) return vals.map((v, i) => D.cname + "[" + i + "] = " + v + ";");
      if (!isStatic && D.level !== "promoted") return ["static const " + ELEM_C[elem] + " " + D.cname + "[" + vals.length + "] = { " + vals.join(", ") + " };"];
      return [];
    }
    const n = this.constVal(a, ctx);
    if (typeof n === "number") {
      D.cap = n; D.lenCv = n;
      const bytes = n * ({ u8: 1, i8: 1, u16: 2, i16: 2, i32: 4, u32: 4 })[elem];
      if (isStatic || D.level === "promoted") {
        if (bytes >= (this.cfg.bigArray || BIG_ARRAY)) {
          D.storage = "big";
          return ["if (!" + D.cname + ") " + D.cname + " = (" + ELEM_C[elem] + " *)jsc_alloc_zero(" + bytes + ");", "memset(" + D.cname + ", 0, " + bytes + ");"];
        }
        D.storage = "typed";
        return ["memset(" + D.cname + ", 0, sizeof " + D.cname + ");"];
      }
      /* made inside a function: one buffer for this place in the code, cleared each time it runs.
         With no collector it cannot be a fresh array per call, and a C local would die with the
         call while the array may live on in what the function returns. */
      if (bytes >= (this.cfg.bigArray || BIG_ARRAY)) {
        D.storage = "localbig";
        return ["static " + ELEM_C[elem] + " *" + D.cname + ";", "if (!" + D.cname + ") " + D.cname + " = (" + ELEM_C[elem] + " *)jsc_alloc_zero(" + bytes + ");", "memset(" + D.cname + ", 0, " + bytes + ");"];
      }
      D.storage = "localarr";
      return ["static " + ELEM_C[elem] + " " + D.cname + "[" + n + "];", "memset(" + D.cname + ", 0, sizeof " + D.cname + ");"];
    }
    /* sized at run time: big memory, taken when it runs; for setup code only */
    const e = this.ex(a, ctx);
    D.storage = isStatic || D.level === "promoted" ? "ptrstatic" : "ptr";
    D.needsLen = true;
    const sz = ({ u8: 1, i8: 1, u16: 2, i16: 2, i32: 4, u32: 4 })[elem];
    const nC = this.n32(e, a);
    if (isStatic || D.level === "promoted") return [D.cname + "__len = " + nC + ";", D.cname + " = (" + ELEM_C[elem] + " *)jsc_alloc_zero((size_t)" + D.cname + "__len * " + sz + ");"];
    return ["int32_t " + D.cname + "__len = " + nC + ";", ELEM_C[elem] + " *" + D.cname + " = (" + ELEM_C[elem] + " *)jsc_alloc_zero((size_t)" + D.cname + "__len * " + sz + ");"];
  }

  surfaceDecl(D, init, ctx) {
    const a = init.arguments.map((x) => this.constVal(x, ctx));
    if (!(typeof a[0] === "number" && typeof a[1] === "number")) this.err(init, "gfx.surface takes constant sizes");
    D.storage = "surface";
    D.t = T.surf;
    D.surf = { w: a[0], h: a[1], screen: !!this.cfg.screenSurface && a[0] === 320 && a[1] === 240 };
    if (D.surf.screen) return [D.cname + " = jc->fb;"];
    return ["if (!" + D.cname + ") " + D.cname + " = (uint8_t *)jsc_alloc_zero(" + (a[0] * a[1]) + ");", "memset(" + D.cname + ", 0, " + (a[0] * a[1]) + ");"];
  }

  /* ---------------------------------------------------------------- structs */
  structOf(D, lit, ctx) {
    const keys = lit.properties.map((p) => p.key.name || p.key.value);
    if (["w", "h", "ax", "ay", "data"].every((k) => keys.indexOf(k) >= 0)) return this.model.sprite;
    if (!D.def) {
      D.def = new StructDef(this.cfg.prefix + "g_" + D.name.replace(/[^A-Za-z0-9_]/g, "_"), false);
      this.structs.push(D.def);
    }
    void ctx;
    return D.def;
  }
  objLit(lit, def, ctx) {
    const parts = [];
    for (const p of lit.properties) {
      if (p.type !== "Property" || p.computed || p.kind !== "init" || p.method) this.err(p, "object literals are plain fields");
      const k = p.key.name || p.key.value;
      if (p.value.type === "ArrayExpression" && !def.sprite) {
        /* an array kept in the struct: its room, its length */
        def.inline = def.inline || new Map();
        if (!def.inline.has(k)) { def.inline.set(k, Math.max(p.value.elements.length, this.cfg.defaultCapacity || 16)); this.changed = true; }
        const es = p.value.elements.map((x) => this.ex(x, ctx));
        es.forEach((x, i) => {
          const et = x.t.k === "st" ? T.arr(T.st(x.t.def, false), false) : (x.t.k === "int" ? Object.assign(T.ta("i32", false), { plain: true }) : T.arr(x.t, false));
          this.fieldT(def, k, et, p.value.elements[i]);
        });
        if (!def.fields.has(k)) this.fieldT(def, k, T.unknown, p);
        if (es.length) parts.push("." + fname(k) + " = { " + es.map((x) => this.n32(x, p.value)).join(", ") + " }");
        parts.push("." + fname(k) + "_len = " + es.length);
        continue;
      }
      const e = this.ex(p.value, ctx);
      let ft;
      if (e.t.k === "st" && !e.value) ft = T.st(e.t.def, e.t.cnst);
      else ft = e.t.k === "null" ? T.unknown : e.t;
      const fk = fname(k);
      if (def.sprite && ["w", "h", "ax", "ay"].indexOf(k) >= 0) { parts.push("." + fk + " = " + this.n32(e, p.value)); continue; }
      const t = def.sprite && def.fields.has(k) ? def.fields.get(k) : this.fieldT(def, k, ft, p);
      if (e.t.k === "null") { parts.push("." + fk + " = " + (t.k === "str" && this.structs.indexOf(def) >= 0 ? "jsc_str(NULL)" : this.zeroOf(t))); continue; }
      if (t.k === "str" && !def.sprite && this.structs.indexOf(def) >= 0) { parts.push("." + fk + " = jsc_str(" + (e.t.k === "str" ? e.c : this.toStr(e).c) + ")"); continue; }
      parts.push("." + fk + " = " + this.coerceTo(e, t, p.value));
      if (t.k === "ta" || t.k === "arr") {
        const ln = this.lenOf(e, p.value, true);
        if (ln !== null) parts.push("." + fk + "_len = " + ln);
      }
    }
    return "(struct " + def.name + "){ " + parts.join(", ") + " }";
  }
  fieldT(def, k, t, node) {
    try {
      const before = def.fields.get(k);
      const u = def.field(k, t, def.name + "." + k);
      if (!before || !same(before, u)) this.changed = true;
      return u;
    } catch (e) { if (e instanceof TypeError_) this.err(node, e.message); throw e; }
  }

  /* ---------------------------------------------------------------- expressions */
  /* E: { c, t, w ("i32" | "i64"), bool, cv, pure, isPtr, value, lval, len, apath, av, obj, tmp } */
  E(c, t, o) { return Object.assign({ c, t, w: "i32", pure: true }, o || {}); }
  cvE(v) {
    if (typeof v === "string") return this.E(cstr(v), T.str, { cv: v });
    if (typeof v === "boolean") return this.E(v ? "1" : "0", T.int, { cv: v ? 1 : 0, bool: true });
    if (v === null || v === undefined) return this.E("0", T.nul, { cv: null });
    if (!Number.isInteger(v)) throw new CompileError("jsc: a constant " + v + " is not an integer");
    return this.E(cnum(v), T.int, { cv: v, w: isInt32(v) ? "i32" : "i64" });
  }
  n32(e, node) { if (e.cv !== undefined && typeof e.cv === "number") return cnum(e.cv | 0) === cnum(e.cv) ? cnum(e.cv) : this.err(node, "the constant " + e.cv + " does not fit int32"); return e.w === "i64" ? "JSC_N(" + e.c + ", " + this.line(node) + ")" : e.c; }
  w32(e) { if (e.cv !== undefined && typeof e.cv === "number") return cnum(e.cv | 0); return e.w === "i64" ? "JSC_I32(" + e.c + ")" : e.c; }

  coerceTo(e, t, node) {
    if (t.k === "int" || t.k === "unknown") {
      if (e.t.k === "str" || e.t.k === "ta" || e.t.k === "st") { if (t.k === "unknown") return e.c; this.err(node, "a " + show(e.t) + " where a number goes"); }
      return this.n32(e, node);
    }
    if (t.k === "st") return this.toPtr(e, node);
    if (t.k === "str" && e.t.k === "int") return this.toStr(e).c;
    return e.c;
  }
  coerceElem(e, t, node) {
    if (t.plain) return this.n32(e, node);
    const v = this.w32(e);
    switch (t.elem) {
      case "u8": return "(uint8_t)(" + v + ")";
      case "i8": return "(int8_t)(uint8_t)(" + v + ")";
      case "u16": return "(uint16_t)(" + v + ")";
      case "i16": return "(int16_t)(uint16_t)(" + v + ")";
      case "u32": return "(uint32_t)(" + v + ")";
      default: return v;
    }
  }
  toPtr(e, node) {
    if (e.t.k === "null") return "NULL";
    if (e.t.k !== "st") return e.c;
    if (e.isPtr) return e.c;
    if (!e.lval) this.err(node, "a struct made by a call can only be stored, not passed on");
    return "(&" + e.c + ")";
  }
  member(e, f) { return e.isPtr ? e.c + "->" + fname(f) : e.c + "." + fname(f); }

  lenOf(e, node, soft) {
    if (e.len !== undefined && e.len !== null) return typeof e.len === "number" ? String(e.len) : e.len;
    if (e.apath && e.av && e.av.length !== undefined) return String(e.av.length);
    if (e.D && (e.D.kind === "param" || e.D.level === "local" || e.D.level === "promoted") && (e.t.k === "ta" || e.t.k === "arr" || e.t.k === "unknown")) {
      /* a parameter or a pointer local carries its length beside it */
      if (!e.D.needsLen) { e.D.needsLen = true; this.changed = true; }
      return e.D.cname + "__len";
    }
    if (soft) return null;
    this.err(node, "jsc cannot tell this array's length here");
  }

  constTruth(node, ctx) {
    const v = this.constVal(node, ctx);
    if (v !== undefined) return !!v;
    if (node.type === "UnaryExpression" && node.operator === "!") { const t = this.constTruth(node.argument, ctx); return t === undefined ? undefined : !t; }
    if (node.type === "Identifier") {
      const b = this.lookup(ctx, node.name);
      if (b && b.storage === "alias" && b.alias.apath) return true;
      if (b && b.kind === "asset") return true;
    }
    if (node.type === "MemberExpression") {
      /* a path into the assets that is known: an object or array there is always there */
      const e = this.exNoEmit(node, ctx);
      if (e && e.apath && e.av !== undefined && e.av !== null && typeof e.av === "object") return true;
      if (e && e.cv === null && e.t.k !== "unknown") return false;
    }
    if (node.type === "LogicalExpression") {
      const a = this.constTruth(node.left, ctx);
      if (a === undefined) return undefined;
      if (node.operator === "&&") return a ? this.constTruth(node.right, ctx) : false;
      if (node.operator === "||") return a ? true : this.constTruth(node.right, ctx);
    }
    return undefined;
  }
  /* the compile-time value of an object or array literal made only of constants, or undefined */
  deepConst(node, ctx) {
    if (!node) return undefined;
    if (node.type === "ArrayExpression") {
      const out = [];
      for (const x of node.elements) { const v = this.deepConst(x, ctx); if (v === undefined) return undefined; out.push(v); }
      return out;
    }
    if (node.type === "ObjectExpression") {
      const out = {};
      for (const p of node.properties) {
        if (p.type !== "Property" || p.computed || p.method || p.kind !== "init") return undefined;
        const v = this.deepConst(p.value, ctx);
        if (v === undefined) return undefined;
        out[p.key.name || p.key.value] = v;
      }
      return out;
    }
    if (node.type === "Literal" && node.value === null) return null;
    const v = this.constVal(node, ctx);
    return typeof v === "number" || typeof v === "string" || typeof v === "boolean" ? v : undefined;
  }
  /* constant data the cartridge declares: kept like an asset, as const C data in the game's file */
  constData(D, value) {
    if (!D.dataName) {
      D.dataName = this.cname(this.cfg.prefix + "_K_" + D.name);
      this.model.addData(D.dataName, value);
      this.dataGlobals.push(D.dataName);
    }
    return this.assetRoot(D.dataName);     // a list comes back as its items
  }

  /* the compile-time value of a node, or undefined */
  constVal(node, ctx) {
    if (!node) return undefined;
    switch (node.type) {
      case "Literal":
        if (typeof node.value === "number" && !Number.isInteger(node.value)) this.err(node, "a float literal; cartridges are integer");
        return node.value === null ? undefined : node.value;
      case "Identifier": {
        const b = this.lookup(ctx || { scopes: [], inCreate: true }, node.name);
        if (!b) return undefined;
        if (b.storage === "const" && b.cv !== undefined) return b.cv;
        if (b.kind === "const" && b.init && b.level !== "local" && b.storage === undefined) {
          if (b._evaluating) return undefined;
          b._evaluating = true;
          const v = this.constVal(b.init, ctx);
          b._evaluating = false;
          if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
        }
        return undefined;
      }
      case "UnaryExpression": {
        const a = this.constVal(node.argument, ctx);
        if (a === undefined || typeof a === "object") return undefined;
        switch (node.operator) { case "-": return -a; case "+": return +a; case "~": return ~a; case "!": return !a; default: return undefined; }
      }
      case "BinaryExpression": {
        const a = this.constVal(node.left, ctx), b = this.constVal(node.right, ctx);
        if (a === undefined || b === undefined || typeof a === "object" || typeof b === "object") return undefined;
        const r = BIN[node.operator] ? BIN[node.operator](a, b) : undefined;
        if (typeof r === "number" && !Number.isInteger(r)) return undefined;
        return r;
      }
      case "LogicalExpression": {
        const a = this.constVal(node.left, ctx);
        if (a === undefined) return undefined;
        if (node.operator === "&&") return a ? this.constVal(node.right, ctx) : a;
        if (node.operator === "||") return a ? a : this.constVal(node.right, ctx);
        return undefined;
      }
      case "ConditionalExpression": {
        const t = this.constVal(node.test, ctx);
        if (t === undefined) return undefined;
        return t ? this.constVal(node.consequent, ctx) : this.constVal(node.alternate, ctx);
      }
      case "MemberExpression": {
        const e = this.exNoEmit(node, ctx || { scopes: [], inCreate: true, pre: [] });
        if (e && e.cv !== undefined && e.cv !== null) return e.cv;
        return undefined;
      }
      default: return undefined;
    }
  }

  assetRoot(name) {
    const g = this.model.globals[name];
    if (g.wrapped) {
      /* a list kept as its wrapper's items */
      const ft = g.type.def.fields.get("items");
      const e = this.E(name + ".items", ft, { apath: true, av: g.value.items, lval: true, len: g.value.items.length });
      if (ft.k === "st") { e.value = true; e.isPtr = false; }
      return e;
    }
    return this.E(name, g.type, { apath: true, av: g.value, lval: true, value: true });
  }

  /* an expression as a statement */
  exprStmt(e, ctx) {
    if (e.type === "UpdateExpression" || e.type === "AssignmentExpression") return this.assign(e, ctx, true).c;
    if (e.type === "SequenceExpression") return e.expressions.map((x) => this.exprStmt(x, ctx)).join(", ");
    const r = this.ex(e, ctx);
    return r.c;
  }

  ex(node, ctx) {
    switch (node.type) {
      case "Literal": {
        if (node.regex) this.err(node, "regular expressions are not in the subset");
        if (node.value === null) return this.cvE(null);
        if (typeof node.value === "number" && !Number.isInteger(node.value)) this.err(node, "a float literal; cartridges are integer");
        return this.cvE(node.value);
      }
      case "Identifier": return this.ident(node, ctx);
      case "MemberExpression": return this.memberEx(node, ctx);
      case "CallExpression": return this.call(node, ctx);
      case "NewExpression": this.err(node, "new is only for typed arrays declared with a name"); break;
      case "BinaryExpression": return this.binary(node, ctx);
      case "LogicalExpression": return this.logical(node, ctx);
      case "UnaryExpression": return this.unary(node, ctx);
      case "ConditionalExpression": return this.conditional(node, ctx);
      case "AssignmentExpression": case "UpdateExpression": return this.assign(node, ctx, false);
      case "ObjectExpression": {
        const def = this.litStruct(node, ctx);
        return this.E(this.objLit(node, def, ctx), T.st(def, false), { value: true, isPtr: false, lval: false, pure: false });
      }
      case "SequenceExpression": this.err(node, "the comma operator is only allowed in a for loop's update"); break;
      case "ArrayExpression": {
        /* an array made on the spot, passed or read where it stands: a C compound literal */
        const es = node.elements.map((x) => this.ex(x, ctx));
        if (!es.length) this.err(node, "an empty array literal here has no type; declare it with a name");
        const t0 = es[0].t;
        if (es.every((e) => e.t.k === "int" || e.t.k === "unknown")) {
          const t = Object.assign(T.ta("i32", true), { plain: true });
          return this.E("((const int32_t[" + es.length + "]){ " + es.map((e, i) => this.n32(e, node.elements[i])).join(", ") + " })", t, { len: es.length, pure: es.every((e) => e.pure) });
        }
        if (es.every((e) => e.t.k === "ta")) {
          const el = ELEM_C[t0.elem];
          return this.E("((const " + el + " *const[" + es.length + "]){ " + es.map((e) => e.c).join(", ") + " })", T.arr(T.ta(t0.elem, true), true), { len: es.length, pure: es.every((e) => e.pure) });
        }
        if (es.every((e) => e.t.k === "str")) return this.E("((const char *const[" + es.length + "]){ " + es.map((e) => e.c).join(", ") + " })", T.arr(T.str, true), { len: es.length });
        this.err(node, "an array literal of " + show(t0) + " here; declare it with a name");
        break;
      }
      case "FunctionExpression": case "ArrowFunctionExpression": this.err(node, "functions as values are not in the subset yet (jsc v3); declare a named function"); break;
      case "TemplateLiteral": this.err(node, "template strings are not in the subset; use +"); break;
      case "ThisExpression": this.err(node, "this is not in the subset"); break;
      default: this.err(node, "a " + node.type + " is not in the subset");
    }
  }
  /* the struct of an object literal that is not a declaration's: a returned one */
  litStruct(node, ctx) {
    const keys = node.properties.map((p) => p.key.name || p.key.value);
    if (["w", "h", "ax", "ay", "data"].every((k) => keys.indexOf(k) >= 0)) return this.model.sprite;
    const F = ctx.fn;
    let owner = F ? F : null;
    if (node.parent && node.parent.type === "CallExpression" && node.parent.callee.type === "MemberExpression" && node.parent.callee.property.name === "push") {
      const tgt = node.parent.callee.object;
      const b = tgt.type === "Identifier" ? this.lookup(ctx, tgt.name) : null;
      if (b && b.name) { if (!b.def) { b.def = new StructDef(this.cfg.prefix + "g_" + b.name, false); this.structs.push(b.def); } return b.def; }
    }
    if (!owner) this.err(node, "an object literal here has no struct to be");
    if (!owner.retDef) { owner.retDef = new StructDef(this.cfg.prefix + "g_" + owner.name + "_ret", false); this.structs.push(owner.retDef); }
    return owner.retDef;
  }

  ident(node, ctx) {
    const b = this.lookup(ctx, node.name);
    if (!b) this.err(node, "unknown name " + node.name + " (only the console API, the assets and the cartridge's own names exist)");
    if (b.kind === "undef") return this.cvE(null);
    if (b.kind === "asset") return this.assetRoot(node.name);
    if (b.kind === "obj") return this.E("", T.obj(b.obj), { obj: b.obj });
    if (b.kind === "fn") return this.E(b.fn.cname, { k: "fn" }, { fn: b.fn });
    const D = b;
    D.used = true;
    if (D.storage === "alias") return Object.assign({}, D.alias);
    if (D.storage === "null") return this.E("NULL", T.nul, { cv: null });
    if (D.obj) return this.E("", T.obj(D.obj), { obj: D.obj });
    if (D.t.k === "obj") return this.E("", D.t, { obj: D.t.what });
    if (D.storage === "const" && D.cv !== undefined) return Object.assign(this.cvE(D.cv), { c: typeof D.cv === "string" ? cstr(D.cv) : cnum(D.cv) });
    if (D.t.k === "unknown" && D.kind === "const" && D.init && D.level !== "local") {
      const v = this.constVal(node, ctx);
      if (v !== undefined) return this.cvE(v);
    }
    if (D.storage === "rows") return this.E(this.rows.get(D).name, D.t, { rowsD: D, len: this.rows.get(D).rows.length });
    if (D.storage === "surface") return this.E(D.cname, T.surf, { surfD: D });
    if (D.t.k === "str" && (D.level === "module" || D.level === "create" || D.level === "promoted") && D.storage !== "const") {
      /* a kept string: read through its slot */
      return this.E("jsc_sval(&" + D.cname + ")", T.str, { lval: true, D, strSlot: D.cname });
    }
    const e = this.E(D.cname, D.t, { lval: true, D });
    if (D.t.k === "st") { e.isPtr = D.storage !== "value"; e.value = D.storage === "value"; if (D.fresh) e.fresh = true; }
    if (D.storage === "array" || D.storage === "localarray") { e.len = D.cname + "_len"; e.lenLv = D.cname + "_len"; e.cap = D.cap; e.capGuessed = D.capGuessed; e.arrName = D.name; e.D = D; e.lval = false; }
    if (D.t.k === "ta" || D.t.k === "arr") {
      if (D.lenCv !== undefined) e.len = D.lenCv;
      else if (D.storage === "array") e.len = D.cname + "_len";
      else if (D.needsLen) e.len = D.cname + "__len";
      e.D = D;
    }
    return e;
  }

  memberEx(node, ctx) {
    const o = this.ex(node.object, ctx);
    const prop = node.computed ? null : node.property.name;
    if (o.t.k === "obj") return this.objMember(o, node, prop, ctx);
    if (prop === "length") {
      if (o.cv !== undefined && typeof o.cv === "string") return this.cvE(o.cv.length);
      if (o.apath && o.av && o.av.length !== undefined) return this.cvE(o.av.length);
      if (o.t.k === "str") return this.E("jsc_strlen(" + o.c + ")", T.int, { pure: o.pure });
      if (o.len !== undefined && o.len !== null) return typeof o.len === "number" ? this.cvE(o.len) : this.E(o.len, T.int, { pure: o.pure });
      if (o.D && (o.D.kind === "param" || o.D.level === "local" || o.D.level === "promoted") && (o.t.k === "ta" || o.t.k === "arr")) {
        if (!o.D.needsLen) { o.D.needsLen = true; this.changed = true; }
        return this.E(o.D.cname + "__len", T.int);
      }
      if (o.t.k === "unknown" && this.mode === "type") return this.E("0", T.int);
      this.err(node, "jsc cannot tell this array's length");
    }
    if (o.t.k === "st") {
      const def = o.t.def;
      if (node.computed) this.err(node, "a struct's fields are named, not computed");
      if (!def.fields.has(prop) && !(def.sprite && ["w", "h", "ax", "ay", "data"].indexOf(prop) >= 0)) {
        if (o.apath) this.err(node, "the asset has no field " + prop);
        this.fieldT(def, prop, T.unknown, node);
      }
      const ft = def.sprite && ["w", "h", "ax", "ay"].indexOf(prop) >= 0 ? T.int : (prop === "data" && def.sprite ? T.ta("u8", true) : def.fields.get(prop));
      const c = this.member(o, prop);
      if (o.apath && o.av !== undefined) {
        const v = o.av[prop];
        if (typeof v === "number" || typeof v === "boolean") return this.cvE(v);
        if (typeof v === "string") return this.cvE(v);
        if (v === null || v === undefined) return this.E(c, ft || T.nul, { cv: null });
        const e = this.E(c, ft, { apath: true, av: v, lval: true, pure: o.pure });
        if (ft.k === "st") { e.value = true; e.isPtr = false; }
        if (ft.k === "ta" || ft.k === "arr") e.len = v.length;
        return e;
      }
      if (def.inline && def.inline.has(prop)) {
        const t0 = ft && ft.k !== "unknown" ? ft : Object.assign(T.ta("i32", false), { plain: true });
        return this.E(c, t0, { lval: false, pure: o.pure, field: { def, prop }, owner: o, len: c + "_len", lenLv: c + "_len", cap: def.inline.get(prop), capGuessed: true, arrName: def.name + "." + prop, inlineArr: true });
      }
      if (ft && ft.k === "str" && this.structs.indexOf(def) >= 0) return this.E("jsc_sval(&" + c + ")", T.str, { lval: true, pure: o.pure, field: { def, prop }, owner: o, strSlot: c });
      const e = this.E(c, ft || T.unknown, { lval: true, pure: o.pure, field: { def, prop }, owner: o });
      if (ft && ft.k === "st") {
        /* an asset holds its structs in place; the game's own structs point at theirs */
        const own = this.structs.indexOf(def) >= 0;
        e.value = !own; e.isPtr = own;
      }
      if (ft && (ft.k === "ta" || ft.k === "arr")) e.len = this.member(o, prop) + "_len";
      return e;
    }
    if (o.t.k === "ta" || o.t.k === "arr" || o.t.k === "str") {
      if (!node.computed) this.err(node, "." + prop + " is not something jsc knows on an array");
      const ie = this.ex(node.property, ctx);
      if (o.t.k === "str") return this.E("jsc_char_at(" + o.c + ", " + this.n32(ie, node) + ")", T.str, { tmp: true });
      const idx = ie.cv !== undefined ? cnum(ie.cv) : this.n32(ie, node.property);
      const c = o.c + "[" + idx + "]";
      const pure = o.pure && ie.pure;
      if (o.t.k === "ta") return this.E(c, T.int, { lval: true, pure, elemOf: o.t, arrE: o });
      const of = o.t.of;
      if (o.apath && o.av !== undefined && ie.cv !== undefined) {
        const v = o.av[ie.cv];
        if (typeof v === "number" || typeof v === "boolean") return this.cvE(v);
        if (typeof v === "string") return this.cvE(v);
        if (v === null || v === undefined) return this.E("NULL", of.k === "st" ? T.st(of.def, true) : of, { cv: null, isPtr: true });
        const e = this.E(c, of, { apath: true, av: v, lval: true, pure });
        if (of.k === "st") { e.value = !o.t.ptrs; e.isPtr = !!o.t.ptrs; }
        if (of.k === "ta" || of.k === "arr") e.len = v ? v.length : undefined;
        return e;
      }
      const e = this.E(c, of, { lval: true, pure, arrE: o });
      if (of.k === "st") { e.value = !o.t.ptrs; e.isPtr = !!o.t.ptrs; }
      if (of.k === "ta" || of.k === "arr") {
        if (o.apath && o.av && o.av.length && o.av.every((x) => x && x.length === o.av[0].length)) e.len = o.av[0].length;
      }
      return e;
    }
    if (o.t.k === "surf") {
      if (prop === "data") return this.E(o.c, T.ta("u8", false), { lval: true, len: o.surfD.surf.w * o.surfD.surf.h });
      if (prop === "w") return this.cvE(o.surfD.surf.w);
      if (prop === "h") return this.cvE(o.surfD.surf.h);
    }
    if (o.t.k === "unknown") return this.E(o.c + (node.computed ? "[0]" : "." + prop), T.unknown, { lval: true });
    if (o.t.k === "null") this.err(node, "a member of null");
    this.err(node, "jsc does not know ." + (prop || "[]") + " on a " + show(o.t));
  }

  objMember(o, node, prop, ctx) {
    const k = o.obj.kind;
    if (node.computed) this.err(node, "the console API is read by name");
    const next = (what) => this.E("", T.obj(what), { obj: what });
    if (k === "con") {
      if (prop === "gfx" || prop === "snd" || prop === "fx" || prop === "rng" || prop === "input" || prop === "save") return next({ kind: prop });
      if (prop === "dev") return this.E("con_dev()", T.int, { bool: true });
      if (prop === "tick") return this.E("((int32_t)jc->tick)", T.int, { pure: true });
      if (prop === "arg") return next({ kind: "method", ns: "con", name: "arg" });
      if (prop === "teardown") return next({ kind: "method", ns: "drop", name: "teardown" });
      this.err(node, "con." + prop + " is not in the console API");
    }
    if (k === "input" && prop === "held") return next({ kind: "held" });
    if (k === "held") {
      if (!API.BUTTONS[prop]) this.err(node, "no button " + prop);
      return this.E(API.held(prop), T.int, { bool: true });
    }
    if (k === "fx" && API.fxConst[prop] !== undefined) return this.cvE(API.fxConst[prop]);
    if (k === "api") return next({ kind: "method", ns: "api", name: prop });
    if (k === "HOCUS") return next({ kind: "method", ns: "HOCUS", name: prop });
    const tab = API[k];
    if (tab && tab[prop]) return next({ kind: "method", ns: k, name: prop, offset: o.obj.offset });
    this.err(node, k + "." + prop + " is not in the console API (tools/jsc/api.js)");
    void ctx;
  }

  /* ---------------------------------------------------------------- calls */
  call(node, ctx) {
    const callee = node.callee;
    if (callee.type === "MemberExpression") {
      const o = this.ex(callee.object, ctx);
      const prop = callee.computed ? null : callee.property.name;
      if (o.t.k === "obj" && o.obj.kind !== "method") {
        const m = this.objMember(o, callee, prop, ctx);
        return this.apiCall(m.obj, node, ctx);
      }
      if (o.t.k === "obj" && o.obj.kind === "method") this.err(node, "a method of a method");
      return this.method(o, prop, node, ctx);
    }
    if (callee.type === "Identifier" && (callee.name === "parseInt" || callee.name === "Number") && !this.lookup(ctx, callee.name)) {
      const a = this.ex(node.arguments[0], ctx);
      if (a.t.k === "int") return a;
      if (callee.name === "parseInt") {
        const r = node.arguments[1] ? this.constVal(node.arguments[1], ctx) : 10;
        if (r !== 10) this.err(node, "parseInt is base 10 here");
        return this.E("jsc_parse_int(" + a.c + ")", T.int, { w: "i64", pure: a.pure });
      }
      return this.E("jsc_num(" + a.c + ")", T.int, { w: "i64", pure: a.pure });
    }
    if (callee.type === "Identifier" && callee.name === "String" && !this.lookup(ctx, "String")) {
      const a = this.ex(node.arguments[0], ctx);
      return this.toStr(a);
    }
    const f = this.ex(callee, ctx);
    if (f.t.k === "obj" && f.obj.kind === "method") return this.apiCall(f.obj, node, ctx);
    if (f.t.k !== "fn") this.err(node, "only declared functions and the console API can be called");
    return this.userCall(f.fn, node, ctx);
  }

  args(node, ctx) {
    const es = node.arguments.map((a) => this.ex(a, ctx));
    return this.order(es, node, ctx);
  }
  /* two or more arguments with effects: all but the last into temporaries, in the JavaScript's order */
  order(es, node, ctx) {
    const impure = es.map((e, i) => (e.pure ? -1 : i)).filter((i) => i >= 0);
    if (impure.length < 2) return es;
    if (ctx.cond > 0) this.err(node, "two calls whose order matters inside a condition's branch; take them into locals first");
    for (let k = 0; k < impure.length - 1; k++) es[impure[k]] = this.hoist(es[impure[k]], ctx);
    return es;
  }
  hoist(e, ctx) {
    const n = "jsc_t" + (this.tmpN++);
    let decl;
    if (e.t.k === "st") decl = (e.t.cnst ? "const " : "") + "struct " + e.t.def.name + " *" + n + " = " + this.toPtr(e) + ";";
    else if (e.t.k === "int") decl = (e.w === "i64" ? "int64_t " : "int32_t ") + n + " = " + e.c + ";";
    else decl = cdecl(e.t, n) + " = " + e.c + ";";
    (ctx.pre || []).push(decl);
    return Object.assign({}, e, { c: n, pure: true, isPtr: e.t.k === "st" ? true : e.isPtr, value: false });
  }

  userCall(F, node, ctx) {
    this.enqueue(F);
    if (!F.pure && ctx.fn) ctx.fn.pure = ctx.fn.pure && false;
    const es = this.args(node, ctx);
    const out = [];
    F.params.forEach((D, i) => {
      const e = es[i];
      const argNode = node.arguments[i] || node;
      if (e && e.t.k === "obj") { if (!D.obj) { D.obj = e.obj; D.t = T.obj(e.obj); this.changed = true; } return; }
      if (D.obj) { if (e) this.err(argNode, "a console object parameter takes the console object"); return; }
      if (!e) { out.push(D.t.k === "int" || D.t.k === "unknown" ? "0" : "NULL"); if (D.needsLen) out.push("0"); return; }
      let t = e.t;
      if (t.k === "st") t = T.st(t.def, t.cnst);
      if (t.k !== "null") this.setT(D, t, "parameter " + D.name + " of " + F.name);
      if (D.t.k === "st") out.push(this.toPtr(e, argNode));
      else out.push(this.coerceTo(e, D.t, argNode));
      if (D.needsLen) out.push(this.lenOf(e, argNode));
    });
    if (es.length > F.params.length) this.err(node, F.name + " takes " + F.params.length + " arguments");
    const r = F.ret.k === "unknown" ? T.unknown : F.ret;
    const e = this.E(F.cname + "(" + out.join(", ") + ")", r.k === "null" ? T.unknown : r, { pure: F.pure && es.every((x) => x.pure) });
    if (r.k === "st") { e.value = false; e.isPtr = true; e.lval = false; e.fresh = !!F.retFresh; }
    if (r.k === "str") e.tmp = !!F.retTmp;
    if ((r.k === "ta" || r.k === "arr") && F.retArr) {
      /* the pointer and its length taken together, before anything else can call it again */
      if (ctx.cond > 0) this.err(node, "a call that returns an array inside a condition's branch; take it into a local first");
      const n = "jsc_t" + (this.tmpN++);
      (ctx.pre || []).push(cdecl(r, n) + " = " + e.c + ";", "int32_t " + n + "__len = " + F.cname + "__retlen;");
      return Object.assign(e, { c: n, len: n + "__len", pure: true });
    }
    return e;
  }
  setFnRet(F, t, node) {
    const r = t.k === "st" ? T.st(t.def, t.cnst) : t;
    try { const u = unify(F.ret, r, "the result of " + F.name); if (!same(u, F.ret)) { F.ret = u; this.changed = true; } } catch (e) { if (e instanceof TypeError_) this.err(node, e.message); throw e; }
  }

  apiCall(m, node, ctx) {
    const ns = m.ns, name = m.name;
    if (ns === "api") this.err(node, "api." + name + " is the page's, not the console's; only setStatus is allowed, as a statement");
    if (ns === "HOCUS") this.err(node, "HOCUS." + name + " is only for the registration");
    if (ns === "drop") return this.E("((void)0)", T.int, { pure: true });
    const b = API[ns][name];
    if (!b) this.err(node, ns + "." + name + " is not in the console API");
    if (b.drop) return this.E("((void)0)", T.int);
    if (b.special === "seq") return this.seqCall(node, ctx);
    if (b.special === "layer") return this.layerCall(node, ctx);
    if (b.special === "surface") this.err(node, "gfx.surface is only for a named const");
    if (m.offset && ns === "gfx" && name === "clear") {
      /* the cover's target is the card: clearing it fills the card, not the screen */
      const v = this.ex(node.arguments[0], ctx);
      return this.E("con_rect(jc, jcx, jcy, jcw, jch, " + this.w32(v) + ")", T.int, { pure: false });
    }
    const es = this.args(node, ctx);
    const parts = es.map((e, i) => {
      const kind = b.args[i] || "any", an = node.arguments[i];
      let c;
      switch (kind) {
        case "i": c = this.w32(e); break;
        case "u": c = e.cv !== undefined ? "(uint32_t)" + cnum(e.cv) : "(uint32_t)(" + e.c + ")"; break;
        case "s": c = e.t.k === "str" || e.t.k === "null" ? e.c : this.toStr(e).c; break;
        case "spr": if (e.t.k !== "st") { if (e.t.k === "unknown" && this.mode === "type") { c = e.c; break; } this.err(an, "a sprite goes here"); } c = this.toPtr(e, an); break;
        case "btn": if (typeof e.cv !== "string" || !API.BUTTONS[e.cv]) this.err(an, "a button name in quotes goes here"); c = API.BUTTONS[e.cv]; break;
        case "ta": c = e.c; break;
        default: c = e.t.k === "int" && e.cv !== undefined ? cnum(e.cv) : (e.t.k === "null" ? "NULL" : e.c);
      }
      if (m.offset && b.coords) { if (b.coords[0] === i) c = "jcx + " + "(" + c + ")"; if (b.coords[1] === i) c = "jcy + (" + c + ")"; }
      return c;
    });
    while (parts.length < b.args.length && b.args.length - parts.length <= (b.opt || 0)) parts.push(undefined);
    if (parts.length < b.args.length - (b.opt || 0)) this.err(node, ns + "." + name + " takes " + b.args.length + " arguments");
    const pure = !!b.pure && es.every((e) => e.pure);
    if (!pure && ctx.fn) ctx.fn.pure = false;
    const ret = b.ret === "int" ? T.int : b.ret === "int64" ? T.int : b.ret === "str" ? T.str : b.ret === "save" ? T.ta("u8", false) : T.unknown;
    const e = this.E(b.c(parts), ret, { pure, w: b.ret === "int64" ? "i64" : "i32" });
    if (b.ret === "save") e.len = 256;
    if (b.ret === "str") e.nullable = true;
    return e;
  }
  seqCall(node, ctx) {
    const a = node.arguments[0];
    const rows = (x) => {
      const e = this.ex(x, ctx);
      if (e.rowsD) return e;
      if (e.t.k === "arr" && e.t.of.k === "ta") {
        if (e.apath && Array.isArray(e.av)) {
          /* known rows: a snd_row_t table of them, made once */
          const key = JSON.stringify(e.av);
          if (!this.rowTables.has(key)) {
            if (!e.av.every((r) => r.length === 6)) this.err(x, "snd.seq rows are [dt, ch, freq, len, vol, env]");
            this.rowTables.set(key, { name: "jsc_rows" + this.rowTables.size, rows: e.av });
          }
          const t = this.rowTables.get(key);
          return { c: t.name, len: t.rows.length };
        }
        /* rows known only at run time: converted as they are played */
        return { c: null, rt: e.c, len: this.lenOf(e, x) };
      }
      if (e.t.k === "unknown" && this.mode === "type") return { c: "NULL", len: 0 };
      this.err(x, "snd.seq takes a table of [dt, ch, freq, len, vol, env] rows");
    };
    const seqC = (r) => r.rt ? "jsc_seq(" + r.rt + ", " + r.len + ")" : "snd_seq(" + r.c + ", " + r.len + ")";
    if (a.type === "ConditionalExpression") {
      const t = this.cond(a.test, ctx), p = rows(a.consequent), q = rows(a.alternate);
      if (ctx.fn) ctx.fn.pure = false;
      return this.E("((" + t + ") ? " + seqC(p) + " : " + seqC(q) + ")", T.int, { pure: false });
    }
    const r = rows(a);
    if (ctx.fn) ctx.fn.pure = false;
    return this.E(seqC(r), T.int, { pure: false });
  }
  layerCall(node, ctx) {
    const s = this.ex(node.arguments[0], ctx);
    const a = node.arguments.slice(1).map((x) => this.ex(x, ctx));
    if (s.t.k === "st" && ["w", "h", "data"].every((f) => s.t.def.fields.has(f) || (s.t.def.sprite && f !== "data") || s.t.def.sprite)) {
      /* any { w, h, data }: an asset image, a constant table */
      if (ctx.fn) ctx.fn.pure = false;
      return this.E("con_layer(jc, &(con_surface_t){ (int16_t)(" + this.member(s, "w") + "), (int16_t)(" + this.member(s, "h") + "), " + this.member(s, "data") + " }, " +
        a.map((e) => this.w32(e)).join(", ") + ")", T.int, { pure: false });
    }
    if (s.t.k !== "surf") { if (s.t.k === "unknown" && this.mode === "type") return this.E("((void)0)", T.int); this.err(node, "gfx.layer takes a surface or a { w, h, data } image"); }
    const S = s.surfD.surf;
    if (S.screen) {
      const v = a.map((e) => e.cv);
      if (!(v[0] === 0 && v[1] === 0 && v[2] === 0 && v[3] === 0 && v[4] === 320 && v[5] === 240))
        this.err(node, "a surface laid on the screen in place (screenSurface) must be laid whole at 0, 0");
      return this.E("((void)0)", T.int);
    }
    if (ctx.fn) ctx.fn.pure = false;
    return this.E("con_layer(jc, &(con_surface_t){ " + S.w + ", " + S.h + ", " + s.c + " }, " + a.map((e) => this.w32(e)).join(", ") + ")", T.int, { pure: false });
  }

  method(o, prop, node, ctx) {
    const args = node.arguments;
    if (o.t.k === "str") {
      const a = args.map((x) => this.ex(x, ctx));
      const pure = o.pure && a.every((x) => x.pure);
      const n = (i, d) => (a[i] ? this.n32(a[i], args[i]) : d);
      switch (prop) {
        case "charCodeAt": return this.E("jsc_char_code(" + o.c + ", " + n(0, "0") + ")", T.int, { pure });
        case "charAt": return this.E("jsc_char_at(" + o.c + ", " + n(0, "0") + ")", T.str, { tmp: true, pure });
        case "slice": return this.E("jsc_slice(" + o.c + ", " + n(0, "0") + ", " + n(1, "INT32_MAX") + ")", T.str, { tmp: true, pure });
        case "substring": return this.E("jsc_substring(" + o.c + ", " + n(0, "0") + ", " + n(1, "INT32_MAX") + ")", T.str, { tmp: true, pure });
        case "toUpperCase": return this.E("jsc_upper(" + o.c + ")", T.str, { tmp: true, pure });
        case "toLowerCase": return this.E("jsc_lower(" + o.c + ")", T.str, { tmp: true, pure });
        case "indexOf": return this.E("jsc_str_index(" + o.c + ", " + a[0].c + ")", T.int, { pure });
        default: this.err(node, "strings know .length, charAt, charCodeAt, slice, substring, indexOf, toUpperCase and toLowerCase");
      }
    }
    if (prop === "push") {
      if (!o.lenLv) this.err(node, "push onto an array declared [] (a static, a local or a field), not onto this");
      const e = this.ex(args[0], ctx);
      if (args.length !== 1) this.err(node, "push one at a time");
      let store;
      if (o.D && !o.field) { this.setElemT(o.D, e, args[0]); store = this.storeElem(o.D, e, args[0]); }
      else {
        const f = o.field;
        const et = e.t.k === "st" ? T.arr(T.st(e.t.def, false), false) : (e.t.k === "unknown" ? T.unknown : (e.t.k === "int" ? Object.assign(T.ta("i32", false), { plain: true }) : T.arr(e.t, false)));
        const ft = this.fieldT(f.def, f.prop, et, node);
        if (ft.k === "ta") ft.plain = true;
        store = ft.k === "ta" ? this.n32(e, args[0]) : (e.t.k === "st" ? (e.isPtr ? "*" + e.c : e.c) : e.c);
      }
      if (ctx.fn) ctx.fn.pure = false;
      const chk = o.capGuessed ? "JSC_PUSH_GUARD" : "JSC_PUSH_CHECK";
      /* a new object pushed by a local: it moves into the array and the local follows it there, so what
         the code does to it next lands on the element, as it does in JavaScript */
      const follow = e.fresh && e.D && e.D.level === "local" && e.D.storage === "ptr" && o.t.k === "arr" && !o.t.ptrs ? ", " + e.c + " = &" + o.c + "[" + o.lenLv + "]" : "";
      /* the element first, then the length: push(xs.length) stores the old length, as JavaScript does */
      if (follow) return this.E("(" + chk + "(" + o.lenLv + ", " + o.cap + ", " + cstr((o.arrName || "an array") + " (room " + o.cap + ")") + ", " + this.line(node) + "), " +
        o.c + "[" + o.lenLv + "] = " + store + follow + ", " + o.lenLv + "++)", T.int, { pure: false });
      return this.E("(" + chk + "(" + o.lenLv + ", " + o.cap + ", " + cstr((o.arrName || "an array") + " (room " + o.cap + "; set capacity under build in games/" + this.cfg.id + "/cart.json)") + ", " + this.line(node) + "), " +
        o.c + "[" + o.lenLv + "] = " + store + ", " + o.lenLv + "++)", T.int, { pure: false });
    }
    if (prop === "set") {
      if (o.t.k !== "ta") this.err(node, ".set is a typed array's");
      const a = args[0];
      let src, from = "0", n;
      if (a.type === "CallExpression" && a.callee.type === "MemberExpression" && a.callee.property.name === "subarray") {
        src = this.ex(a.callee.object, ctx);
        const s0 = this.ex(a.arguments[0], ctx), s1 = a.arguments[1] ? this.ex(a.arguments[1], ctx) : null;
        from = this.n32(s0, a);
        n = s1 ? "(" + this.n32(s1, a) + ") - (" + from + ")" : "(" + this.lenOf(src, a) + ") - (" + from + ")";
      } else { src = this.ex(a, ctx); n = this.lenOf(src, a); }
      const off = args[1] ? this.n32(this.ex(args[1], ctx), args[1]) : "0";
      if (src.t.k !== "ta") this.err(node, ".set copies from a typed array");
      if (ctx.fn) ctx.fn.pure = false;
      if (src.t.elem === o.t.elem && !src.t.plain && !o.t.plain)
        return this.E("memcpy(" + o.c + " + (" + off + "), " + src.c + " + (" + from + "), (size_t)(" + n + ") * sizeof *" + o.c + ")", T.int, { pure: false });
      const k = "jsc_k" + (this.tmpN++);
      return this.E("for (int32_t " + k + " = 0; " + k + " < " + n + "; " + k + "++) " + o.c + "[(" + off + ") + " + k + "] = " +
        this.coerceElem(this.E(src.c + "[(" + from + ") + " + k + "]", T.int), o.t, node), T.int, { pure: false, stmtOnly: true });
    }
    if (prop === "indexOf" || prop === "includes") {
      /* a search: numbers by value, strings by text, structs by identity, as JavaScript compares them */
      if (o.t.k !== "ta" && o.t.k !== "arr") { if (o.t.k === "unknown" && this.mode === "type") return this.E("0", T.int); this.err(node, "." + prop + " searches an array"); }
      const x = this.ex(args[0], ctx);
      const len = this.lenOf(o, node);
      let h, arg;
      if (o.t.k === "ta") {
        const el = ELEM_C[o.t.elem];
        h = "jsc_index_" + o.t.elem;
        this.helpers.set(h, "static int32_t " + h + "(const " + el + " *a, int32_t n, int64_t v) { for (int32_t i = 0; i < n; i++) if (a[i] == v) return i; return -1; }");
        arg = x.c;
      } else if (o.t.of.k === "str") {
        h = "jsc_index_str";
        this.helpers.set(h, "static int32_t jsc_index_str(const char *const *a, int32_t n, const char *v) { for (int32_t i = 0; i < n; i++) if (jsc_streq(a[i], v)) return i; return -1; }");
        arg = x.c;
      } else if (o.t.of.k === "st") {
        const sn = o.t.of.def.name;
        h = "jsc_index_" + sn;
        this.helpers.set(h, "static int32_t " + h + "(const struct " + sn + " *a, int32_t n, const struct " + sn + " *v) { for (int32_t i = 0; i < n; i++) if (&a[i] == v) return i; return -1; }");
        arg = this.toPtr(x, args[0]);
      } else if (o.t.of.k === "ta") {
        const el = ELEM_C[o.t.of.elem];
        h = "jsc_index_p" + o.t.of.elem;
        this.helpers.set(h, "static int32_t " + h + "(const " + el + " *const *a, int32_t n, const " + el + " *v) { for (int32_t i = 0; i < n; i++) if (a[i] == v) return i; return -1; }");
        arg = x.c;
      } else this.err(node, "." + prop + " on an array of " + show(o.t.of));
      const call = h + "(" + o.c + ", " + len + ", " + arg + ")";
      return prop === "includes" ? this.E("(" + call + " >= 0)", T.int, { bool: true, pure: o.pure && x.pure }) : this.E(call, T.int, { pure: o.pure && x.pure });
    }
    if (prop === "subarray") {
      /* a view: a pointer into the same elements, with its own length */
      if (o.t.k !== "ta") this.err(node, ".subarray is a typed array's");
      const a0 = this.ex(args[0], ctx), a1 = args[1] ? this.ex(args[1], ctx) : null;
      const from = this.n32(a0, args[0]);
      const end = a1 ? this.n32(a1, args[1]) : "(" + this.lenOf(o, node) + ")";
      const e = this.E("(" + o.c + " + " + from + ")", o.t, { pure: o.pure && a0.pure && (!a1 || a1.pure) });
      if (a0.cv !== undefined && a1 && a1.cv !== undefined) e.len = a1.cv - a0.cv;
      else e.len = "(" + end + ") - (" + from + ")";
      return e;
    }
    if (prop === "fill") {
      if (o.t.k !== "ta") this.err(node, ".fill is a typed array's");
      const v = this.ex(args[0], ctx);
      const k = "jsc_k" + (this.tmpN++);
      if (ctx.fn) ctx.fn.pure = false;
      return this.E("for (int32_t " + k + " = 0; " + k + " < " + this.lenOf(o, node) + "; " + k + "++) " + o.c + "[" + k + "] = " + this.coerceElem(v, o.t, node), T.int, { pure: false, stmtOnly: true });
    }
    this.err(node, "." + prop + "() is not in the subset");
  }

  /* ---------------------------------------------------------------- operators */
  binary(node, ctx) {
    const op = node.operator;
    const cv = this.constVal(node, ctx);
    if (cv !== undefined) return this.cvE(cv);
    if (op === "/") this.err(node, "bare division; cartridges divide with fx.div or a shift");
    if (op === "in" || op === "instanceof") this.err(node, op + " is not in the subset");
    let a = this.ex(node.left, ctx), b = this.ex(node.right, ctx);
    if (op === "+" && (a.t.k === "str" || b.t.k === "str")) return this.concat(node, ctx);
    if (!a.pure && !b.pure) { if (ctx.cond > 0) this.err(node, "two calls whose order matters inside a condition's branch"); a = this.hoist(a, ctx); }
    const pure = a.pure && b.pure;
    if (op === "===" || op === "!==" || op === "==" || op === "!=") {
      const neg = op[0] === "!";
      if (a.t.k === "str" || b.t.k === "str") {
        if (a.t.k === "null" || b.t.k === "null") return this.E("(" + (a.t.k === "null" ? b.c : a.c) + (neg ? " != NULL)" : " == NULL)"), T.int, { bool: true, pure });
        return this.E((neg ? "!" : "") + "jsc_streq(" + a.c + ", " + b.c + ")", T.int, { bool: true, pure });
      }
      if (a.t.k === "st" || b.t.k === "st" || a.t.k === "null" || b.t.k === "null") {
        const pa = a.t.k === "st" ? this.toPtr(a, node) : a.c, pb = b.t.k === "st" ? this.toPtr(b, node) : b.c;
        return this.E("(" + pa + (neg ? " != " : " == ") + pb + ")", T.int, { bool: true, pure });
      }
      return this.E("(" + a.c + (neg ? " != " : " == ") + b.c + ")", T.int, { bool: true, pure });
    }
    this.num(a, node.left); this.num(b, node.right);
    switch (op) {
      case "<": case "<=": case ">": case ">=":
        return this.E("(" + a.c + " " + op + " " + b.c + ")", T.int, { bool: true, pure });
      case "+": case "-": {
        const w = a.w === "i64" || b.w === "i64" ? "i64" : "i32";
        return this.E("(" + a.c + " " + op + " " + b.c + ")", T.int, { w, pure });
      }
      case "*":
        if (a.cv !== undefined && b.w === "i32" && Math.abs(a.cv) <= 1) return this.E("(" + a.c + " * " + b.c + ")", T.int, { pure });
        return this.E("((int64_t)" + this.paren(a.c) + " * " + b.c + ")", T.int, { w: "i64", pure });
      case "%": {
        const w = a.w === "i64" || b.w === "i64" ? "i64" : "i32";
        return this.E("(" + a.c + " % " + b.c + ")", T.int, { w, pure });
      }
      case "&": case "|": case "^":
        return this.E("(" + this.w32(a) + " " + op + " " + this.w32(b) + ")", T.int, { pure });
      case "<<": return this.E("JSC_SHL(" + this.w32(a) + ", " + this.w32(b) + ")", T.int, { pure });
      case ">>": return this.E(b.cv !== undefined ? "(" + this.w32(a) + " >> " + (b.cv & 31) + ")" : "JSC_SHR(" + this.w32(a) + ", " + this.w32(b) + ")", T.int, { pure });
      case ">>>": return this.E("JSC_USHR(" + this.w32(a) + ", " + this.w32(b) + ")", T.int, { w: "i64", pure });
      default: this.err(node, "the operator " + op + " is not in the subset");
    }
  }
  paren(c) { return /^[A-Za-z0-9_]+$/.test(c) ? c : "(" + c + ")"; }
  /* (a == b) as an if's test: one pair of parentheses, not two */
  strip(c) {
    if (c[0] !== "(" || c[c.length - 1] !== ")") return c;
    let d = 0;
    for (let i = 0; i < c.length; i++) { if (c[i] === "(") d++; else if (c[i] === ")") { d--; if (d === 0 && i < c.length - 1) return c; } }
    return c.slice(1, -1);
  }
  num(e, node) {
    if (e.t.k === "int" || e.t.k === "unknown") return;
    if (e.t.k === "null") { e.c = "0"; e.cv = 0; return; }
    if (e.t.k === "str") {
      /* a string in arithmetic: JavaScript's Number(), NaN as 0 (jsc_num) */
      if (e.cv !== undefined) { const v = Number(e.cv); e.cv = Number.isFinite(v) ? Math.trunc(v) : 0; e.c = cnum(e.cv); e.t = T.int; return; }
      e.c = "jsc_num(" + e.c + ")"; e.t = T.int; e.w = "i64"; return;
    }
    this.err(node, "a " + show(e.t) + " in arithmetic");
  }
  toStr(e) {
    if (e.t.k === "str") return e;
    if (e.cv !== undefined) return this.cvE(String(e.cv));
    if (e.bool) return this.E("((" + e.c + ") ? \"true\" : \"false\")", T.str);
    return this.E("jsc_fmt(\"" + (e.w === "i64" ? "%lld" : "%d") + "\", " + (e.w === "i64" ? "(long long)" : "(int)") + this.paren(e.c) + ")", T.str, { tmp: true, pure: e.pure });
  }
  /* a + b + ... with a string in it: one jsc_fmt, its format built here */
  concat(node, ctx) {
    const pieces = [];
    const flat = (n) => {
      if (n.type === "BinaryExpression" && n.operator === "+") {
        const t = this.exprType(n, ctx);
        if (t === "str") { flat(n.left); flat(n.right); return; }
      }
      pieces.push(n);
    };
    flat(node);
    let fmt = "";
    const args = [];
    const es = this.order(pieces.map((p) => this.ex(p, ctx)), node, ctx);
    es.forEach((e) => {
      if (e.cv !== undefined && e.cv !== null) { fmt += String(e.cv).replace(/%/g, "%%"); return; }
      if (e.t.k === "str") { fmt += "%s"; args.push(e.c); return; }
      if (e.t.k === "null") { fmt += "null"; return; }
      if (e.bool) { fmt += "%s"; args.push("((" + e.c + ") ? \"true\" : \"false\")"); return; }
      if (e.t.k !== "int" && e.t.k !== "unknown") this.err(node, "a " + show(e.t) + " in a string");
      if (e.w === "i64") { fmt += "%lld"; args.push("(long long)" + this.paren(e.c)); } else { fmt += "%d"; args.push("(int)" + this.paren(e.c)); }
    });
    if (!args.length) return this.cvE(fmt.replace(/%%/g, "%"));
    return this.E("jsc_fmt(" + cstr(fmt) + ", " + args.join(", ") + ")", T.str, { tmp: true, pure: es.every((e) => e.pure) });
  }
  /* whether a + node makes a string, without compiling it */
  exprType(n, ctx) {
    if (n.type === "Literal") return typeof n.value === "string" ? "str" : "num";
    if (n.type === "BinaryExpression" && n.operator === "+") return this.exprType(n.left, ctx) === "str" || this.exprType(n.right, ctx) === "str" ? "str" : "num";
    const e = this.exNoEmit(n, ctx);
    return e && e.t.k === "str" ? "str" : "num";
  }

  logical(node, ctx) {
    /* x || [] on an array: a missing array is already a null pointer of length 0 */
    if (node.operator === "||" && node.right.type === "ArrayExpression" && node.right.elements.length === 0) {
      const a = this.ex(node.left, ctx);
      if (a.t.k === "ta" || a.t.k === "arr" || a.t.k === "unknown" || a.t.k === "null") return a;
    }
    /* a left side known at compile time picks a side, as JavaScript would */
    const tc = this.constTruth(node.left, ctx);
    if (tc !== undefined && node.operator !== "??") {
      if (node.operator === "||") return tc ? this.ex(node.left, ctx) : this.ex(node.right, ctx);
      return tc ? this.ex(node.right, ctx) : this.ex(node.left, ctx);
    }
    /* as a value: x || default, x && y */
    const a = this.ex(node.left, ctx);
    ctx.cond++;
    const b = this.ex(node.right, ctx);
    ctx.cond--;
    if (node.operator === "??") this.err(node, "?? is not in the subset");
    if (a.bool && b.bool) return this.E("(" + this.truthy(a) + " " + node.operator + " " + this.truthy(b) + ")", T.int, { bool: true, pure: a.pure && b.pure });
    if (!a.pure) this.err(node, "x || y as a value needs x without effects; take it into a local");
    if (node.operator === "||") {
      if (a.t.k === "str" || b.t.k === "str") return this.E("jsc_or_s(" + a.c + ", " + b.c + ")", T.str, { pure: a.pure && b.pure });
      const t = this.unifyE(a, b, node);
      return this.E("(" + this.truthy(a) + " ? " + this.valAs(a, t) + " : " + this.valAs(b, t) + ")", t, { pure: a.pure && b.pure, w: a.w === "i64" || b.w === "i64" ? "i64" : "i32" });
    }
    const t = this.unifyE(a, b, node);
    return this.E("(" + this.truthy(a) + " ? " + this.valAs(b, t) + " : " + this.valAs(a, t) + ")", t, { pure: a.pure && b.pure, w: a.w === "i64" || b.w === "i64" ? "i64" : "i32" });
  }
  unifyE(a, b, node) {
    try { return unify(a.t.k === "null" ? T.unknown : a.t, b.t.k === "null" ? T.unknown : b.t, "the two sides"); } catch (e) { if (e instanceof TypeError_) this.err(node, e.message); throw e; }
  }
  valAs(e, t) { if (t.k === "st") return this.toPtr(e); if (e.t.k === "null") return t.k === "int" ? "0" : "NULL"; return e.c; }
  truthy(e) {
    if (e.bool) return e.c;
    switch (e.t.k) {
      case "int": case "unknown": return e.c;
      case "str": return "jsc_truthy_s(" + e.c + ")";
      case "null": return "0";
      case "st": return e.isPtr ? "(" + e.c + " != NULL)" : "1";
      case "ta": case "arr": return "(" + e.c + " != NULL)";
      default: return e.c;
    }
  }
  /* a condition: C truth, short circuit kept */
  cond(node, ctx) {
    const tc = this.constTruth(node, ctx);
    if (tc !== undefined) return tc ? "1" : "0";
    if (node.type === "LogicalExpression" && node.operator !== "??") {
      const a = this.cond(node.left, ctx);
      ctx.cond++;
      const b = this.cond(node.right, ctx);
      ctx.cond--;
      return "(" + a + " " + node.operator + " " + b + ")";
    }
    if (node.type === "UnaryExpression" && node.operator === "!") return "!" + this.paren(this.cond(node.argument, ctx));
    const e = this.ex(node, ctx);
    return this.truthy(e);
  }

  unary(node, ctx) {
    const cv = this.constVal(node, ctx);
    if (cv !== undefined && typeof cv !== "object") return this.cvE(cv);
    if (node.operator === "typeof") this.err(node, "typeof is only for the guards around the cartridge");
    if (node.operator === "delete" || node.operator === "void") this.err(node, node.operator + " is not in the subset");
    if (node.operator === "!") return this.E("!" + this.paren(this.cond(node.argument, ctx)), T.int, { bool: true, pure: true });
    const a = this.ex(node.argument, ctx);
    this.num(a, node.argument);
    if (node.operator === "-") return this.E("(-" + this.paren(a.c) + ")", T.int, { w: a.w, pure: a.pure });
    if (node.operator === "+") return a;
    if (node.operator === "~") return this.E("(~" + this.paren(this.w32(a)) + ")", T.int, { pure: a.pure });
    this.err(node, "the operator " + node.operator + " is not in the subset");
  }

  conditional(node, ctx) {
    const tc = this.constTruth(node.test, ctx);
    if (tc === true) return this.ex(node.consequent, ctx);
    if (tc === false) return this.ex(node.alternate, ctx);
    const t = this.cond(node.test, ctx);
    ctx.cond++;
    const a = this.ex(node.consequent, ctx), b = this.ex(node.alternate, ctx);
    ctx.cond--;
    const ty = this.unifyE(a, b, node);
    const pure = a.pure && b.pure;
    if (ty.k === "st") return this.E("(" + t + " ? " + this.valAs(a, ty) + " : " + this.valAs(b, ty) + ")", T.st(ty.def, ty.cnst || a.t.cnst || b.t.cnst), { isPtr: true, pure });
    if (ty.k === "unknown") return this.E("(" + t + " ? " + a.c + " : " + b.c + ")", T.unknown, { pure });
    if (ty.k === "int") return this.E("(" + t + " ? " + this.valAs(a, ty) + " : " + this.valAs(b, ty) + ")", T.int, { w: a.w === "i64" || b.w === "i64" ? "i64" : "i32", pure, bool: a.bool && b.bool });
    const e = this.E("(" + t + " ? " + this.valAs(a, ty) + " : " + this.valAs(b, ty) + ")", ty, { pure, tmp: a.tmp || b.tmp });
    if (ty.k === "ta" || ty.k === "arr") {
      const la = a.t.k === "null" ? "0" : this.lenOf(a, node.consequent, true), lb = b.t.k === "null" ? "0" : this.lenOf(b, node.alternate, true);
      if (la !== null && la === lb) e.len = typeof a.len === "number" ? a.len : la;
      else if (la !== null && lb !== null) e.len = "(" + t + " ? " + la + " : " + lb + ")";
    }
    return e;
  }

  /* = and the compound assignments, ++ and -- */
  assign(node, ctx, asStmt) {
    const isUpd = node.type === "UpdateExpression";
    const tgtN = isUpd ? node.argument : node.left;
    if (!isUpd && node.operator === "=" && tgtN.type === "MemberExpression" && !tgtN.computed && tgtN.property.name === "length") {
      const arr = this.ex(tgtN.object, ctx);
      if (!arr.lenLv) this.err(node, "only an array declared [] can have its length set");
      const v = this.ex(node.right, ctx);
      if (ctx.fn) ctx.fn.pure = false;
      return this.E(arr.lenLv + " = " + this.n32(v, node.right), T.int, { pure: false });
    }
    if (!isUpd && node.operator === "=" && node.right.type === "ArrayExpression") {
      const arr = this.ex(tgtN, ctx);
      if (!arr.lenLv) this.err(node, "an array literal is assigned only to an array declared []");
      if (ctx.fn) ctx.fn.pure = false;
      const es = node.right.elements.map((x) => this.ex(x, ctx));
      const parts = es.map((x, i) => arr.c + "[" + i + "] = " + this.n32(x, node.right.elements[i]));
      parts.push(arr.lenLv + " = " + es.length);
      if (!asStmt && parts.length > 1) this.err(node, "an array is filled from a literal only as a statement");
      return this.E(parts.join(", "), T.int, { pure: false });
    }
    const tgt = this.ex(tgtN, ctx);
    if (ctx.fn && !(tgt.D && tgt.D.level === "local")) ctx.fn.pure = false;
    if (tgt.D) tgt.D.written = true;
    if (!tgt.lval) this.err(tgtN, "this cannot be assigned to");
    /* the target's type and how a value goes into it */
    const into = (e, vnode) => {
      if (tgt.elemOf) return this.coerceElem(e, tgt.elemOf, vnode);
      if (tgt.arrE && tgt.arrE.t.k === "arr" && tgt.arrE.t.ptrs && e.t.k === "st") return this.toPtr(e, vnode);
      if (tgt.arrE && tgt.arrE.t.k === "arr" && tgt.arrE.t.of.k === "st" && e.t.k === "st") return e.isPtr ? "*" + e.c : e.c;
      if (tgt.field) {
        const def = tgt.field.def, prop = tgt.field.prop;
        let ft = e.t.k === "st" ? T.st(e.t.def, e.t.cnst) : e.t;
        if (ft.k === "null") ft = T.unknown;
        if (def.sprite && ["w", "h", "ax", "ay"].indexOf(prop) >= 0) return this.n32(e, vnode);
        const t = this.fieldT(def, prop, ft, vnode);
        return this.coerceTo(e, t, vnode);
      }
      if (tgt.D) {
        const D = tgt.D;
        if (e.t.k !== "null") this.setT(D, e.t.k === "st" ? T.st(e.t.def, e.t.cnst) : e.t, D.name);
        return this.store(D, e, vnode);
      }
      return e.c;
    };
    if (isUpd) {
      this.num(tgt, tgtN);
      const c = node.prefix ? node.operator + tgt.c : tgt.c + node.operator;
      if (tgt.elemOf && tgt.elemOf.elem !== "i32" && !tgt.elemOf.plain) {
        if (!asStmt) this.err(node, "++ on a small typed array element only as a statement");
        return this.E(tgt.c + " = " + this.coerceElem(this.E("(" + tgt.c + (node.operator === "++" ? " + 1" : " - 1") + ")", T.int), tgt.elemOf, node), T.int, { pure: false });
      }
      return this.E(c, T.int, { pure: false });
    }
    if (node.operator === "=" && tgt.strSlot) {
      const e = this.ex(node.right, ctx);
      if (tgt.field) this.fieldT(tgt.field.def, tgt.field.prop, T.str, node);
      const v = e.t.k === "null" ? "NULL" : (e.t.k === "str" ? e.c : this.toStr(e).c);
      return this.E(tgt.strSlot + " = jsc_str(" + v + ")", T.int, { pure: false });
    }
    if (node.operator === "=") {
      const e = this.ex(node.right, ctx);
      if (tgt.t.k === "st" && tgt.value && tgt.D && tgt.D.storage === "value" && e.t.k === "st") return this.E(tgt.c + " = " + (e.isPtr ? "*" + e.c : e.c), tgt.t, { pure: false });
      if (tgt.arrE && tgt.arrE.t.k === "arr" && tgt.arrE.t.of.k === "st" && e.t.k === "st") return this.E(tgt.c + " = " + into(e, node.right), tgt.t, { pure: false });
      const lens = [];
      if (tgt.field && (e.t.k === "ta" || e.t.k === "arr")) {
        const ln = this.lenOf(e, node.right, true);
        if (ln !== null) lens.push(tgt.c + "_len = " + ln);
      }
      const c = tgt.c + " = " + into(e, node.right);
      if (lens.length) { if (!asStmt) this.err(node, "an array field is assigned only as a statement"); return this.E(c + ", " + lens.join(", "), T.int, { pure: false }); }
      return this.E(c, tgt.t, { pure: false });
    }
    if (tgt.strSlot) {
      /* s += ...: build the new string, then copy it in */
      const fake2 = { type: "BinaryExpression", operator: node.operator.slice(0, -1), left: tgtN, right: node.right, loc: node.loc, parent: node };
      const v = this.binary(fake2, ctx);
      return this.E(tgt.strSlot + " = jsc_str(" + (v.t.k === "str" ? v.c : this.toStr(v).c) + ")", T.int, { pure: false });
    }
    const op = node.operator.slice(0, -1);
    const fake = { type: "BinaryExpression", operator: op, left: tgtN, right: node.right, loc: node.loc, parent: node };
    const v = this.binary(fake, ctx);
    if (tgt.D && tgt.D.t.k === "int" && v.w === "i32" && !tgt.elemOf && ["+", "-", "|", "&", "^"].indexOf(op) >= 0) {
      const r = this.ex(node.right, ctx);
      if (r.w === "i32" && op !== "+" || r.w === "i32") return this.E(tgt.c + " " + node.operator + " " + (["|", "&", "^"].indexOf(op) >= 0 ? this.w32(r) : r.c), T.int, { pure: false });
    }
    return this.E(tgt.c + " = " + into(v, node), T.int, { pure: false });
  }

  /* ---------------------------------------------------------------- C */
  assemble() {
    const cfg = this.cfg;
    const L = [];
    const H = (s) => L.push(s);
    H("/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from " + cfg.source + ".");
    H("   Change the JavaScript and run: npm run jsc -- " + cfg.id + "; then the host replay. */");
    H("#include <stdint.h>\n#include <string.h>\n#include \"console.h\"\n#include \"snd.h\"\n#include \"cart.h\"\n#include \"jsc_rt.h\"");
    H("#include \"assets.h\"\n#include \"" + cfg.header + "\"\n");
    H("#if defined(__GNUC__)\n#pragma GCC diagnostic ignored \"-Wunused-variable\"\n#pragma GCC diagnostic ignored \"-Wunused-function\"\n#pragma GCC diagnostic ignored \"-Wunused-parameter\"\n#pragma GCC diagnostic ignored \"-Wunused-but-set-variable\"\n#pragma GCC diagnostic ignored \"-Wunused-const-variable\"\n#endif\n");
    H("static con_t *jc;                     /* the console, set on every entry from the shell */");
    H("static int32_t jcx, jcy, jcw, jch;     /* the menu card, while the cover draws */\n");
    /* structs of the game's own objects */
    const defs = this.structs.filter((d) => d.order.length);
    defs.forEach((d) => H("struct " + d.name + ";"));
    const sdone = new Set();
    const emitDef = (d) => {
      if (sdone.has(d)) return;
      sdone.add(d);
      d.order.forEach((f) => { const t = d.fields.get(f); if (t && t.k === "st" && defs.indexOf(t.def) >= 0) emitDef(t.def); });
      H("struct " + d.name + " {");
      d.order.forEach((f) => {
        const t = d.fields.get(f) || T.int;
        if (d.inline && d.inline.has(f)) {
          const cap = d.inline.get(f);
          const ff = fname(f);
          if (t.k === "arr" && t.of.k === "st") H("    struct " + t.of.def.name + " " + ff + "[" + cap + "];");
          else if (t.k === "arr") H("    " + cdecl(t.of, ff + "[" + cap + "]") + ";");
          else if (t.k === "ta") H("    " + ELEM_C[t.elem] + " " + ff + "[" + cap + "];");
          else H("    int32_t " + ff + "[" + cap + "];");
          H("    int32_t " + ff + "_len;");
          return;
        }
        const ff = fname(f);
        if (t.k === "str") { H("    jsc_str_t " + ff + ";"); return; }
        H("    " + (t.k === "st" ? (t.cnst ? "const " : "") + "struct " + t.def.name + " *" + ff : cdecl(t.k === "unknown" || t.k === "null" ? T.int : t, ff)) + ";");
        if (t.k === "ta" || t.k === "arr") H("    int32_t " + ff + "_len;");
      });
      H("};");
    };
    defs.forEach(emitDef);
    H("");
    /* the searches the code needs */
    for (const c of this.helpers.values()) H(c);
    /* the sound tables */
    for (const [D, r] of this.rows) {
      void D;
      H("static const snd_row_t " + r.name + "[" + r.rows.length + "] = { " + r.rows.map((x) => "{ " + x.join(", ") + " }").join(", ") + " };");
    }
    for (const t of this.rowTables.values())
      H("static const snd_row_t " + t.name + "[" + t.rows.length + "] = { " + t.rows.map((x) => "{ " + x.join(", ") + " }").join(", ") + " };");
    /* the cartridge's own constant tables */
    for (const g of this.dataGlobals) H(this.model.source(g, "").replace(/^\n/, "").replace(/static const/g, "static const").replace(/^const struct/m, "const struct"));
    /* statics */
    for (const D of this.statics) {
      if (D.storage === "alias" || D.storage === "rows" || D.storage === "null" || (D.t.k === "obj")) continue;
      const name = D.cname;
      switch (D.storage) {
        case "const": H("static const " + (typeof D.cv === "string" ? "char " + name + "[] = " + cstr(D.cv) : (isInt32(D.cv) ? "int32_t " : "int64_t ") + name + " = " + cnum(D.cv)) + ";"); break;
        case "constarr": H("static const int32_t " + name + "[" + D.cap + "] = { " + D.values.join(", ") + " };"); break;
        case "conststrs": H("static const char *const " + name + "[" + D.cap + "] = { " + D.values.map(cstr).join(", ") + " };"); break;
        case "consttyped": H("static const " + ELEM_C[D.t.elem] + " " + name + "[" + D.cap + "] = { " + D.values.join(", ") + " };"); break;
        case "typed": H("static " + ELEM_C[D.t.elem] + " " + name + "[" + D.cap + "];"); break;
        case "big": H("static " + ELEM_C[D.t.elem] + " *" + name + ";"); break;
        case "ptrstatic": H("static " + ELEM_C[D.t.elem] + " *" + name + ";\nstatic int32_t " + name + "__len;"); break;
        case "surface": H("static uint8_t *" + name + ";"); break;
        case "array": {
          const t = D.t;
          if (t.k === "ta") H("static " + ELEM_C[t.elem] + " " + name + "[" + D.cap + "];");
          else if (t.k === "arr" && t.of.k === "st" && t.ptrs) H("static struct " + t.of.def.name + " *" + name + "[" + D.cap + "];");
          else if (t.k === "arr" && t.of.k === "st") H("static struct " + t.of.def.name + " " + name + "[" + D.cap + "];");
          else if (t.k === "arr") H("static " + cdecl(t.of, name + "[" + D.cap + "]") + ";");
          else H("static int32_t " + name + "[" + D.cap + "];");
          H("static int32_t " + name + "_len;");
          break;
        }
        case "value": H("static " + (D.t.cnst ? "const " : "") + "struct " + D.t.def.name + " " + name + ";"); break;
        case "ptr": H("static " + (D.t.cnst ? "const " : "") + "struct " + D.t.def.name + " *" + name + ";"); break;
        default: {
          const t = D.t.k === "unknown" || D.t.k === "null" ? T.int : D.t;
          if (t.k === "st") H("static " + (t.cnst ? "const " : "") + "struct " + t.def.name + " *" + name + ";");
          else if (t.k === "str") H("static jsc_str_t " + name + ";");
          else H("static " + cdecl(t, name) + ";");
          if (D.needsLen && t.k === "ta") H("static int32_t " + name + "__len;");
        }
      }
    }
    H("");
    /* functions: prototypes, then bodies */
    const fns = Array.from(this.seen);
    const sig = (F) => {
      const ps = [];
      F.params.forEach((D) => {
        if (D.obj) return;
        const t = D.t.k === "unknown" || D.t.k === "null" ? T.int : D.t;
        if (t.k === "st") ps.push((t.cnst ? "const " : "") + "struct " + t.def.name + " *" + D.cname);
        else ps.push(cdecl(t, D.cname));
        if (D.needsLen) ps.push("int32_t " + D.cname + "__len");
      });
      let r;
      const rt = F.ret;
      if (!F.sawReturnValueEver || rt.k === "unknown" || rt.k === "null") r = "void";
      else if (rt.k === "st") r = (rt.cnst && !F.retFresh ? "const " : "") + "struct " + rt.def.name + " *";
      else r = cdecl(rt, "").trim();
      return "static " + r + (r.endsWith("*") ? "" : " ") + F.cname + "(" + (ps.join(", ") || "void") + ")";
    };
    fns.forEach((F) => H(sig(F) + ";"));
    fns.forEach((F) => { if (F.retArr) H("static int32_t " + F.cname + "__retlen;"); });
    H("");
    const statsF = this.statsF;
    fns.forEach((F) => {
      if (F === statsF) return;
      H("/* " + F.name + ", " + cfg.source + ":" + this.line(F.node) + " */");
      H(sig(F) + "\n{");
      F.lines.forEach((l) => H(l));
      H("}\n");
    });
    /* module code, once */
    H("static int jsc_module_ready;\nstatic void jsc_module_init(void)\n{\n    if (jsc_module_ready) return;\n    jsc_module_ready = 1;");
    this.out.moduleInit.forEach((l) => H(l));
    H("}\n");
    /* the shell's entry points */
    H("static void jsc_init(con_t *c)\n{\n    jc = c;\n    jsc_module_init();");
    this.out.init.forEach((l) => H(l));
    H("}\n");
    H("static void jsc_update(con_t *c) { jc = c; " + this.updateF.cname + "(); }");
    H("static void jsc_draw(con_t *c) { jc = c; " + this.drawF.cname + "(); }");
    if (this.coverF) {
      const ps = this.coverF.params.slice(1).map((D, i) => ["w", "h", "(int32_t)c->tick"][i]);
      H("static void jsc_cover(con_t *c, int x, int y, int w, int h)\n{\n    jc = c;\n    jsc_module_init();\n    jcx = x; jcy = y; jcw = w; jch = h;\n    " +
        this.coverF.cname + "(" + ps.join(", ") + ");\n    jcx = 0; jcy = 0;\n}");
    }
    const dlen = this.digestLen();
    H("static int jsc_digest(con_t *c, int32_t *out)\n{\n    jc = c;\n    const int32_t *d = " + this.digestF.cname + "();\n    memcpy(out, d, " + dlen + " * sizeof(int32_t));\n    return " + dlen + ";\n}\n");
    if (statsF) H(this.statsC());
    const manual = this.moduleScope.get(cfg.manual || "MANUAL");
    const up = (s) => String(s).toUpperCase();
    const regStr = (k) => { const n = this.reg[k]; const v = n ? this.constVal(n, { scopes: [], inCreate: false }) : undefined; return v === undefined ? "" : up(v); };
    if (manual && manual.storage === "conststrs") H("static const char *const JSC_MANUAL[" + manual.values.length + "] = {\n    " + manual.values.map(cstr).join(",\n    ") + "\n};");
    H("const cart_t " + cfg.symbol + " = {");
    H("    .id = " + cstr(this.constVal(this.reg.id, { scopes: [] })) + ",");
    H("    .title = " + cstr(regStr("title")) + ",");
    H("    .tagline = " + cstr(regStr("tagline")) + ",");
    H("    .blurb = " + cstr(regStr("blurb")) + ",");
    if (manual && manual.storage === "conststrs") H("    .manual = JSC_MANUAL,\n    .manual_n = " + manual.values.length + ",");
    H("    .init = jsc_init,\n    .update = jsc_update,\n    .draw = jsc_draw,");
    if (this.coverF) H("    .cover = jsc_cover,");
    H("    .digest = jsc_digest,\n};");
    const hdr = this.header();
    return { c: L.join("\n") + "\n", h: hdr };
  }
  digestLen() {
    /* the Int32Array the digest function returns */
    let n = null;
    walk(this.digestF.node.body, (x) => {
      if (x.type === "ReturnStatement" && x.argument && x.argument.type === "Identifier") {
        const b = this.createScope.get(x.argument.name) || this.moduleScope.get(x.argument.name);
        if (b && b.lenCv !== undefined) n = b.lenCv;
      }
    });
    if (n === null) this.err(this.digestF.node, "the digest must return a named Int32Array of fixed length");
    return n;
  }
  statsC() {
    const F = this.statsF;
    const ret = F.node.body.body.find((s) => s.type === "ReturnStatement");
    if (!ret || ret.argument.type !== "ObjectExpression") this.err(F.node, "stats must return an object literal of numbers");
    const ctx = { fn: F, scopes: [new Map()], inCreate: true, level: "fn", cond: 0, pre: [] };
    const names = [], vals = [];
    for (const p of ret.argument.properties) {
      const k = p.key.name || p.key.value;
      let e;
      try { e = this.ex(p.value, ctx); } catch (err) { continue; }
      if (e.t.k !== "int") continue;
      names.push(k); vals.push(this.n32(e, p.value));
    }
    const sym = this.cfg.symbol.replace(/_CART$/, "").toLowerCase();
    return "int " + sym + "_stats(const char *const **names, int32_t *out)\n{\n    static const char *const N[" + names.length + "] = { " + names.map(cstr).join(", ") + " };\n" +
      vals.map((v, i) => "    out[" + i + "] = " + v + ";").join("\n") + "\n    *names = N;\n    return " + names.length + ";\n}\n";
  }
  header() {
    const cfg = this.cfg;
    const guard = cfg.header.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
    const sym = cfg.symbol.replace(/_CART$/, "").toLowerCase();
    return "/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from " + cfg.source + ". */\n#ifndef " + guard + "\n#define " + guard + "\n#include \"cart.h\"\n\n" +
      "extern const cart_t " + cfg.symbol + ";\n" +
      (this.statsF ? "/* the stats() the JavaScript hands HOCUS.run, its numbers only: names and values, the count returned */\nint " + sym + "_stats(const char *const **names, int32_t *out);\n" : "") +
      "\n#endif\n";
  }
}

const BIN = {
  "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "%": (a, b) => a % b,
  "&": (a, b) => a & b, "|": (a, b) => a | b, "^": (a, b) => a ^ b, "<<": (a, b) => a << b, ">>": (a, b) => a >> b, ">>>": (a, b) => a >>> b,
  "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b,
  "===": (a, b) => a === b, "!==": (a, b) => a !== b, "==": (a, b) => a === b, "!=": (a, b) => a !== b
};

module.exports = { Compiler, CompileError };
