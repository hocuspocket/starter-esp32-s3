#!/usr/bin/env node
/* The verified build's manifest, build.json, written by the firmware job after the
   build. It refuses to write one if the console's digest changed during the build.

     node tools/verified/manifest.js --board B --games a,b --data DIR --blobs FILE
       --before DIGEST --image FILE --out FILE
     env: GITHUB_REPOSITORY (the fork), GITHUB_SHA */
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { digest } = require("./console-digest.js");

const ROOT = path.resolve(__dirname, "..", "..");
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function manifest(o) {
  const after = digest(o.root);
  if (after !== o.before) throw new Error("the console changed during the build: " + o.before + " before, " + after + " after");
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: o.root, encoding: "utf8" }).stdout.trim();
  if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(head)) throw new Error("no commit checked out in " + o.root);
  return {
    format: 1,
    fork: o.repo, commit: o.sha,
    starter: head,
    board: o.board,
    games: o.ids.map((id) => ({ id: id, "game.js": o.blobs[id]["game.js"], "cart.json": o.blobs[id]["cart.json"], data: sha256(path.join(o.data, id + ".json")) })),
    console: { before: o.before, after: after },
    cartList: { "cart_list.h": sha256(path.join(o.root, "firmware", "cartridges", "cart_list.h")), "cart_list.cmake": sha256(path.join(o.root, "firmware", "cartridges", "cart_list.cmake")) },
    image: { file: path.basename(o.image), sha256: sha256(o.image) }
  };
}

module.exports = { manifest };
if (require.main === module) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null; };
  try {
    const m = manifest({ root: ROOT, repo: process.env.GITHUB_REPOSITORY || "", sha: process.env.GITHUB_SHA || "", board: arg("--board"),
      ids: String(arg("--games")).split(","), data: arg("--data"), blobs: JSON.parse(fs.readFileSync(arg("--blobs"), "utf8")), before: arg("--before"), image: arg("--image") });
    fs.writeFileSync(arg("--out"), JSON.stringify(m, null, 2) + "\n");
    console.log("manifest: image " + m.image.sha256);
  } catch (e) { console.error("manifest: " + e.message); process.exit(1); }
}
