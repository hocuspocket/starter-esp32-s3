#!/usr/bin/env node
/* The verified build's prepare job: the fork's games into this checkout, then each
   game's data written (tools/jsc/data.js, strict settings). This is the one job
   that runs the author's code to make data, and it holds no token.

     node tools/verified/prepare.js --fork DIR --games a,b --out DIR */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const FILES = ["assets.js", "game.js", "cart.json"];

function arg(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; }
function stop(msg) { console.error("prepare: " + msg); process.exit(1); }

const fork = arg("--fork"), games = arg("--games"), out = arg("--out");
if (!fork || !games || !out) stop("usage: node tools/verified/prepare.js --fork DIR --games a,b --out DIR");
const ids = games.split(",");
for (const id of ids) if (!ID.test(id)) stop(JSON.stringify(id) + " is not a game id");
fs.mkdirSync(out, { recursive: true });
for (const id of ids) {
  const to = path.join(ROOT, "games", id);
  fs.mkdirSync(to, { recursive: true });
  for (const f of FILES) {
    const from = path.join(fork, "games", id, f), st = fs.lstatSync(from, { throwIfNoEntry: false });
    if (!st || !st.isFile()) stop("games/" + id + "/" + f + " in the fork is not a plain file");
    fs.copyFileSync(from, path.join(to, f));
  }
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools", "jsc", "data.js"), id, "--strict-settings", "--out", path.join(path.resolve(out), id + ".json")], { cwd: ROOT, encoding: "utf8" });
  process.stdout.write(r.stdout);
  if (r.status !== 0) stop(id + ": " + r.stderr.trim());
}
