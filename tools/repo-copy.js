/* A copy of this repository for a check that changes files: the files git lists
   or would list (tracked, or new and not ignored), as they are now, without
   ESP-IDF's build output. node_modules is linked, not copied. The copy is removed
   when the process exits.

     const copy = require("./repo-copy.js")("hocus-strict-");   // the copy's path */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

module.exports = function repoCopy(prefix) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), prefix || "hocus-copy-"));
  process.on("exit", () => fs.rmSync(copy, { recursive: true, force: true }));
  const listed = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  for (const rel of listed) {
    if (!fs.existsSync(path.join(ROOT, rel)) || /^firmware\/build(-|\/)/.test(rel)) continue;
    fs.mkdirSync(path.dirname(path.join(copy, rel)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), path.join(copy, rel));
  }
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(copy, "node_modules"));
  return copy;
};
