#!/usr/bin/env node
/* The verified build's firmware job reads the fork's games without checking the
   fork out, so no hook, attribute, LFS pointer or submodule of the fork's is acted
   on. For each game it takes games/<id>/game.js and games/<id>/cart.json from the
   tree at the commit, through the REST API with the run's read-only token, and
   holds each blob to its git object id (SHA-1 or SHA-256, as the repository
   uses) before writing it into this checkout.

     node tools/verified/fetch-games.js --games a,b --record FILE
     env: GITHUB_API_URL, GITHUB_REPOSITORY (the fork), GITHUB_SHA, GITHUB_TOKEN

   FILE records each blob's id for build.json. */
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const FILES = ["game.js", "cart.json"];
const MAX = 1 << 20;

/* git's object id of a blob: the hash of "blob <length>\0" and the bytes */
function blobId(bytes, algorithm) {
  return crypto.createHash(algorithm).update(Buffer.concat([Buffer.from("blob " + bytes.length + "\0"), bytes])).digest("hex");
}

async function fetchGames(o) {
  const api = o.api.replace(/\/$/, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(o.repo)) throw new Error("not a repository: " + o.repo);
  if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(o.sha)) throw new Error("not a commit: " + o.sha);
  for (const id of o.ids) if (!ID.test(id)) throw new Error(JSON.stringify(id) + " is not a game id");
  const get = async (url) => {
    const r = await fetch(url, { headers: { authorization: "Bearer " + o.token, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" }, redirect: "error" });
    if (!r.ok) throw new Error("GitHub said " + r.status + " to " + url.replace(api, ""));
    return r.json();
  };
  const tree = await get(api + "/repos/" + o.repo + "/git/trees/" + o.sha + "?recursive=1");
  if (tree.truncated) throw new Error("the fork's tree is too large to read in one request");
  const entries = new Map(tree.tree.map((e) => [e.path, e]));
  const record = {};
  for (const id of o.ids) {
    record[id] = {};
    for (const f of FILES) {
      const p = "games/" + id + "/" + f, e = entries.get(p);
      if (!e || e.type !== "blob" || e.mode !== "100644") throw new Error(p + " is not a plain file in the fork at " + o.sha);
      if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(e.sha)) throw new Error(p + ": " + e.sha + " is not a blob id");
      if (e.size > MAX) throw new Error(p + " is larger than " + MAX + " bytes");
      const blob = await get(api + "/repos/" + o.repo + "/git/blobs/" + e.sha);
      if (blob.encoding !== "base64") throw new Error(p + ": a blob in " + blob.encoding);
      const bytes = Buffer.from(blob.content, "base64");
      if (blobId(bytes, e.sha.length === 40 ? "sha1" : "sha256") !== e.sha) throw new Error(p + ": the bytes GitHub sent are not blob " + e.sha);
      const dir = path.join(o.root || ROOT, "games", id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, f), bytes);
      record[id][f] = e.sha;
    }
  }
  return record;
}

module.exports = { fetchGames, blobId };
if (require.main === module) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null; };
  const env = process.env;
  fetchGames({ api: env.GITHUB_API_URL || "https://api.github.com", repo: env.GITHUB_REPOSITORY || "", sha: env.GITHUB_SHA || "", token: env.GITHUB_TOKEN || "", ids: String(arg("--games") || "").split(",") })
    .then((record) => { fs.writeFileSync(arg("--record"), JSON.stringify(record, null, 2) + "\n"); console.log("fetch-games: " + Object.keys(record).join(", ")); })
    .catch((e) => { console.error("fetch-games: " + e.message); process.exit(1); });
}
