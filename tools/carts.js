#!/usr/bin/env node
/* The cart list: which games this repository holds, in menu order.

     npm run carts               write the lists the builds read
     npm run carts -- --check    fail if they are behind hocus.json (npm test)

   hocus.json names the games: "carts": ["scarf-trick", ...]. Each is one folder,
   games/<id>/, holding cart.json, assets.js, game.js, tape.json and golden.json.
   From that this writes three files, so that adding a game edits no other one:

     games/cart-list.js                     the page's script tags, in menu order
     firmware/cartridges/cart_list.h        the firmware's slot table
     firmware/cartridges/cart_list.cmake    the firmware's source files

   The other tools ask this one what a game's settings are: config(id). */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const NOTE = "Written by tools/carts.js from hocus.json. Do not edit: change hocus.json, then npm run carts.";
const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

function manifest() { return JSON.parse(fs.readFileSync(path.join(ROOT, "hocus.json"), "utf8")); }
function list() { const m = manifest(); return Array.isArray(m.carts) ? m.carts.slice() : []; }
function cname(id) { return id.replace(/-/g, "_"); }
/* The C prefix a game's types and data carry: its initials, or the first two letters of a one word id. */
function prefixOf(id) {
  const words = id.split("-");
  return words.length > 1 ? words.map((w) => w[0]).join("") : id.slice(0, 2);
}

/* A game's settings in the shape the compiler reads. Everything follows from the
   id; "build" in the game's cart.json overrides any of it (prefix, capacity,
   defaultCapacity, bigArray, objectRing, screenSurface, noSnapshot, manual). */
function config(id) {
  if (!ID.test(String(id))) throw new Error("a game's id is lower case words joined by dashes, and " + JSON.stringify(id) + " is not");
  const dir = "games/" + id;
  const file = path.join(ROOT, dir, "cart.json");
  if (!fs.existsSync(file)) throw new Error("no " + dir + "/cart.json");
  let cart;
  try { cart = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (e) { throw new Error(dir + "/cart.json is not JSON: " + e.message); }
  if (cart.id !== id) throw new Error(dir + "/cart.json gives its id as " + JSON.stringify(cart.id));
  const globals = {};
  globals[cname(id).toUpperCase() + "_ASSETS"] = "assets.c";
  const cfg = {
    id: id, source: dir + "/game.js", assets: [dir + "/assets.js"], assetGlobals: globals,
    prefix: prefixOf(id), out: "firmware/cartridges/" + id, game: cname(id) + ".c", header: cname(id) + ".h",
    symbol: cname(id).toUpperCase() + "_CART", manual: "MANUAL", verify: ["node", "tools/replay.js", id],
    tape: dir + "/tape.json", golden: dir + "/golden.json", cart: cart
  };
  const build = cart.build || {};
  Object.keys(build).forEach((k) => { cfg[k] = build[k]; });
  return cfg;
}
function all() { return list().map(config); }

/* The three lists, as text. */
function outputs() {
  const carts = all();
  const slots = /#define\s+SHELL_SLOTS\s+(\d+)/.exec(fs.readFileSync(path.join(ROOT, "firmware", "console", "shell.h"), "utf8"));
  if (slots && carts.length > +slots[1]) throw new Error("hocus.json lists " + carts.length + " games and the console's menu holds " + slots[1] + " (SHELL_SLOTS in firmware/console/shell.h)");
  const seen = {};
  carts.forEach((c) => {
    if (seen[c.prefix]) throw new Error(c.id + " and " + seen[c.prefix] + " would share the C prefix " + JSON.stringify(c.prefix) + "; give one of them another: \"build\": { \"prefix\": \"...\" } in its cart.json");
    seen[c.prefix] = c.id;
  });
  const js = [];
  carts.forEach((c) => { c.assets.forEach((a) => js.push(a)); js.push(c.source); });
  const out = {};
  out["games/cart-list.js"] =
    "/* " + NOTE + " */\n" +
    "(function () {\n" +
    "  var files = [\n" + js.map((f) => "    " + JSON.stringify(f)).join(",\n") + "\n  ];\n" +
    "  for (var i = 0; i < files.length; i++) document.write('<script src=\"' + files[i] + '\"><\\/script>');\n" +
    "})();\n";
  out["firmware/cartridges/cart_list.h"] =
    "/* " + NOTE + " */\n" +
    "#ifndef HOCUS_CART_LIST_H\n#define HOCUS_CART_LIST_H\n" +
    carts.map((c) => "#include \"" + c.header + "\"\n").join("") +
    "#define HOCUS_CART_LIST \\\n" + carts.map((c) => "    &" + c.symbol + ",").join(" \\\n") + "\n" +
    "#endif\n";
  const D = "${CMAKE_CURRENT_LIST_DIR}/";
  const srcs = [], dirs = ["\"${CMAKE_CURRENT_LIST_DIR}\""], wrap = [];
  carts.forEach((c) => {
    srcs.push("\"" + D + c.id + "/" + c.game + "\"");
    Object.keys(c.assetGlobals).forEach((g) => srcs.push("\"" + D + c.id + "/" + c.assetGlobals[g] + "\""));
    dirs.push("\"" + D + c.id + "\"");
    wrap.push("\"" + D + c.id + "/" + c.game + "\"");
  });
  out["firmware/cartridges/cart_list.cmake"] =
    "# " + NOTE + "\n" +
    "set(HOCUS_CART_SRCS\n    " + srcs.join("\n    ") + ")\n" +
    "set(HOCUS_CART_DIRS\n    " + dirs.join("\n    ") + ")\n" +
    "set(HOCUS_CART_WRAPV\n    " + wrap.join("\n    ") + ")\n";
  return out;
}

if (require.main === module) {
  const check = process.argv.indexOf("--check") >= 0;
  let out, ids;
  try { ids = list(); out = outputs(); }
  catch (e) { console.error("carts: " + e.message); process.exit(1); }
  if (!ids.length) { console.error("carts: hocus.json lists no game under \"carts\""); process.exit(1); }
  const behind = Object.keys(out).filter((f) => !fs.existsSync(path.join(ROOT, f)) || fs.readFileSync(path.join(ROOT, f), "utf8") !== out[f]);
  if (check) {
    if (behind.length) { console.error("carts: " + behind.join(", ") + (behind.length > 1 ? " are" : " is") + " behind hocus.json; run: npm run carts"); process.exit(1); }
    console.log("carts ok: " + ids.length + " on the menu (" + ids.join(", ") + ")");
  } else {
    behind.forEach((f) => { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), out[f]); });
    console.log("carts: " + ids.join(", ") + "; " + (behind.length ? "wrote " + behind.join(", ") : "the lists were already current"));
  }
}

module.exports = { ROOT: ROOT, list: list, config: config, all: all, outputs: outputs, prefixOf: prefixOf, manifest: manifest };
