#!/usr/bin/env node
/* The console's digest for the verified build: one SHA-256 over every file of this
   checkout that git lists or would list (tracked, or new and not ignored), except
   the games and the C written from them. The firmware job takes it after checkout
   and again after ESP-IDF finishes, and fails unless the two are equal, so nothing
   in the build changed the console it was building.

     node tools/verified/console-digest.js [dir]      prints the digest */
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

/* The games are inputs, and these are written from them: not the console. */
const NOT_CONSOLE = /^(games\/|firmware\/cartridges\/)/;

function digest(dir) {
  const r = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error("git ls-files failed in " + dir + ": " + r.stderr);
  const files = r.stdout.split("\0").filter((f) => f && !NOT_CONSOLE.test(f)).sort();
  const all = crypto.createHash("sha256");
  for (const f of files) {
    const p = path.join(dir, f), st = fs.lstatSync(p, { throwIfNoEntry: false });
    // A deleted file, a link and a file are each recorded as what they are.
    const what = !st ? "gone" : st.isSymbolicLink() ? "link " + fs.readlinkSync(p) : "file " + crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    all.update(f + "\0" + what + "\n");
  }
  return all.digest("hex");
}

module.exports = { digest };
if (require.main === module) console.log(digest(path.resolve(process.argv[2] || path.join(__dirname, "..", ".."))));
