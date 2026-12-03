#!/usr/bin/env node
/* jsc: the cartridge compiler, JavaScript to C for the console.

     npm run jsc -- scarf-trick             write firmware/cartridges/scarf-trick/ from games/scarf-trick/
     npm run jsc -- scarf-trick --out DIR   write somewhere else
     npm run jsc -- --all                   write every cartridge listed in hocus.json
     npm run jsc -- --check-all             compile every listed cartridge, write nothing (npm test); C that is
                                            behind its game.js is a warning, as the games are web first
     npm run jsc -- --check-all --strict    the same, failing on C that is behind
     npm run jsc -- scarf-trick --strict-settings   with strict settings (tools/carts.js)
     npm run jsc -- scarf-trick --data FILE         from game data (tools/jsc/data.js): runs nothing of the game's

   A cartridge's settings follow from its id (tools/carts.js); "build" in its
   games/<id>/cart.json overrides them. What the compiler accepts, and what it
   says when it does not, is in tools/jsc/README.md. */
"use strict";
const fs = require("fs");
const path = require("path");
const { Compiler, CompileError } = require("./compile.js");
const assets = require("./assets.js");
const data = require("./data.js");
const carts = require("../carts.js");

const ROOT = path.resolve(__dirname, "..", "..");

function compile(id, opts) {
  /* a path to a .json is a config in the compiler's own shape (its test fixture); anything else is a game's id */
  let cfg;
  if (id.endsWith(".json") && !opts.strictSettings) cfg = JSON.parse(fs.readFileSync(path.resolve(id), "utf8"));
  else { try { cfg = carts.config(id, { strict: !!opts.strictSettings }); } catch (e) { throw new CompileError(e.message); } }
  id = cfg.id;
  const src = fs.readFileSync(path.join(ROOT, cfg.source), "utf8");
  let model, comp;
  if (opts.data !== undefined) {
    /* game data stands in for everything jsc would run: the asset scripts and the snapshot */
    let given;
    try { given = data.read(opts.data, cfg); } catch (e) { throw new CompileError(e.message); }
    model = assets.fromValues(cfg, given.assets);
    comp = new Compiler(Object.assign({}, cfg, { noSnapshot: true }), src, model, { snapshot: (keys) => {
      try { return given.snapshot(keys); } catch (e) { throw new CompileError(e.message); }
    } });
  } else {
    model = assets.load(ROOT, cfg);
    comp = new Compiler(cfg, src, model);
  }
  const out = comp.run();
  const files = {};
  files[cfg.game] = out.c;
  files[cfg.header] = out.h;
  files["assets.h"] = model.header(cfg.prefix.toUpperCase() + "_ASSETS_H").replace(/^/, "/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from " + cfg.assets.join(", ") + ". */\n");
  Object.keys(cfg.assetGlobals).forEach((g) => {
    files[cfg.assetGlobals[g]] = "/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from " + model.globals[g].name + ". */\n" + model.source(g, "#include \"assets.h\"");
  });
  if (opts.check) {
    /* the files on disk must be what the compiler writes now: a game.js changed without a
       recompile, or a generated file edited by hand, fails here */
    const dir = path.join(ROOT, cfg.out);
    const stale = Object.keys(files).filter((f) => !fs.existsSync(path.join(dir, f)) || fs.readFileSync(path.join(dir, f), "utf8") !== files[f]);
    /* web first is allowed: a stale C is a warning, unless --strict asks for a failure */
    if (stale.length && opts.strict) throw new CompileError("the C in " + cfg.out + " is not what game.js compiles to now (" + stale.join(", ") + "); run: npm run jsc -- " + id);
    return { cfg, files, dir, stale };
  }
  const dir = opts.out ? path.resolve(opts.out) : path.join(ROOT, cfg.out);
  fs.mkdirSync(dir, { recursive: true });
  Object.keys(files).forEach((f) => fs.writeFileSync(path.join(dir, f), files[f]));
  return { cfg, files, dir };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const opts = { check: argv.indexOf("--check") >= 0 || argv.indexOf("--check-all") >= 0, strict: argv.indexOf("--strict") >= 0, strictSettings: argv.indexOf("--strict-settings") >= 0 };
  const oi = argv.indexOf("--out");
  if (oi >= 0) opts.out = argv[oi + 1];
  const di = argv.indexOf("--data");
  if (di >= 0) opts.data = fs.readFileSync(argv[di + 1], "utf8");
  let ids = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--out" && argv[i - 1] !== "--data");
  if (argv.indexOf("--check-all") >= 0 || argv.indexOf("--all") >= 0) ids = carts.list();
  if (!ids.length) { console.error("usage: npm run jsc -- <cartridge id> [--out DIR] [--check] | --all | --check-all"); process.exit(2); }
  let bad = 0;
  for (const id of ids) {
    const t0 = Date.now();
    try {
      const r = compile(id, opts);
      const sizes = Object.keys(r.files).map((f) => f + " " + Math.round(r.files[f].length / 1024) + " KB").join(", ");
      if (r.stale && r.stale.length) console.log("jsc " + id + ": compiles, but the C in " + r.cfg.out + " is behind game.js (web first); to bring the console up to date: npm run jsc -- " + id);
      else console.log("jsc " + id + ": " + (opts.check ? "compiles" : "wrote " + path.relative(ROOT, r.dir) + "/") + " (" + sizes + ") in " + (Date.now() - t0) + " ms");
    } catch (e) {
      bad++;
      if (e instanceof CompileError) console.error("jsc " + id + ": " + e.message);
      else { console.error("jsc " + id + ": internal error"); console.error(e.stack); }
    }
  }
  process.exit(bad ? 1 : 0);
}

module.exports = { compile };
