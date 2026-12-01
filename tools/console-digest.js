#!/usr/bin/env node
/* The console identity. See docs/STANDARD.md for the byte format and exclusions. */
"use strict";
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { execFileSync } = require("child_process");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const excluded = (name) => ["games/", "firmware/cartridges/", "shots/"].some((p) => name.startsWith(p)) ||
  name === "README.md" || name === "CREDITS.md";

function files(root) {
  const index = execFileSync("git", ["ls-files", "--stage", "-z"], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  const entries = [];
  for (let start = 0; start < index.length;) {
    const end = index.indexOf(0, start), tab = index.indexOf(9, start);
    if (end < 0 || tab < start || tab > end) throw new Error("invalid git ls-files output");
    const header = index.subarray(start, tab).toString("ascii").split(" ");
    const name = index.subarray(tab + 1, end);
    start = end + 1;
    if (excluded(name.toString("utf8"))) continue;
    if (header[2] !== "0") throw new Error("unmerged console path: " + name);
    if (!["100644", "100755"].includes(header[0])) throw new Error("console path must be a regular file: " + name);
    entries.push({ name, executable: header[0] === "100755" ? "1" : "0" });
  }
  return entries.sort((a, b) => Buffer.compare(a.name, b.name));
}

function digest(root) {
  const manifest = createHash("sha256");
  for (const entry of files(root)) {
    const filename = Buffer.concat([Buffer.from(path.resolve(root) + path.sep), entry.name]);
    if (!fs.lstatSync(filename).isFile()) throw new Error("console path must be a regular file: " + entry.name);
    let bytes = fs.readFileSync(filename);
    if (entry.name.equals(Buffer.from("hocus.json"))) {
      const config = JSON.parse(bytes.toString("utf8"));
      if (!config || Array.isArray(config) || typeof config !== "object") throw new Error("hocus.json must be an object");
      delete config.console_digest;
      delete config.carts;
      bytes = Buffer.from(JSON.stringify(config));
    }
    manifest.update(entry.name).update("\0").update(sha256(bytes)).update("\0").update(entry.executable);
  }
  return manifest.digest("hex");
}

function main(root, args) {
  if (args.length > 1 || (args.length && !["--check", "--write", "--list"].includes(args[0]))) {
    throw new Error("usage: node tools/console-digest.js [--check|--write|--list]");
  }
  if (args[0] === "--list") {
    for (const entry of files(root)) process.stdout.write(Buffer.concat([entry.name, Buffer.from("\n")]));
    return;
  }
  const value = digest(root);
  if (!args.length) { console.log(value); return; }
  const filename = path.join(root, "hocus.json");
  const config = JSON.parse(fs.readFileSync(filename, "utf8"));
  if (args[0] === "--write") {
    config.console_digest = value;
    fs.writeFileSync(filename, JSON.stringify(config, null, 2) + "\n");
    console.log("console-digest: wrote " + value);
  } else if (config.console_digest !== value) {
    throw new Error("hocus.json console_digest is stale; track new console files, then run node tools/console-digest.js --write");
  } else console.log("console-digest ok: " + value);
}

module.exports = { digest, files };
if (require.main === module) {
  try { main(path.resolve(__dirname, ".."), process.argv.slice(2)); }
  catch (e) { console.error("console-digest: " + e.message); process.exitCode = 1; }
}
