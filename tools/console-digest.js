#!/usr/bin/env node
/* The console identity. See docs/STANDARD.md for the byte format and exclusions. */
"use strict";
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { execFileSync } = require("child_process");

// Keep these names aligned with Dependabot's test-and-lint group and merge guard.
const TEST_TOOL_PACKAGES = Object.freeze(["playwright"]);
const dependencyFields = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const excluded = (name) => ["games/", "firmware/cartridges/", "shots/"].some((p) => name.startsWith(p)) ||
  ["README.md", "CREDITS.md", "CHANGELOG.md", ".release-please-manifest.json"].includes(name);

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(
    (key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}

function withoutTestTools(pkg) {
  for (const field of dependencyFields) {
    if (pkg[field]) for (const name of TEST_TOOL_PACKAGES) delete pkg[field][name];
  }
}

function normaliseLock(lock) {
  delete lock.version;
  const packages = lock.packages;
  if (!packages || !packages[""]) return;
  const names = (pkg) => dependencyFields.flatMap((field) => Object.keys(pkg[field] || {}));
  // Resolve from the declaring package, then its ancestors, including scoped packages.
  function resolve(from, name) {
    for (let dir = from; ; dir = path.posix.dirname(dir)) {
      if (path.posix.basename(dir) !== "node_modules") {
        const candidate = path.posix.join(dir, "node_modules", name);
        if (Object.hasOwn(packages, candidate)) return candidate;
      }
      if (!dir || dir === ".") return null;
    }
  }
  function reachable(roots) {
    const seen = new Set(), pending = roots.map((name) => resolve("", name));
    while (pending.length) {
      const location = pending.pop();
      if (location === null || seen.has(location)) continue;
      seen.add(location);
      const pkg = packages[location];
      if (pkg.link) {
        if (!Object.hasOwn(packages, pkg.resolved)) throw new Error("missing lockfile link target: " + location);
        pending.push(pkg.resolved);
      } else for (const name of names(pkg)) pending.push(resolve(location, name));
    }
    return seen;
  }
  const roots = names(packages[""]);
  const test = reachable(roots.filter((name) => TEST_TOOL_PACKAGES.includes(name)));
  const kept = reachable(roots.filter((name) => !TEST_TOOL_PACKAGES.includes(name)));
  // A shared dependency still affects the build. Unreachable entries also stay in.
  for (const location of test) if (location !== "" && !kept.has(location)) delete packages[location];
  // npm mirrors package.json here; its fields are already hashed there.
  delete packages[""];
}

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
      delete config.starter_version;
      bytes = Buffer.from(JSON.stringify(config));
    } else if (["package.json", "package-lock.json"].includes(entry.name.toString("utf8"))) {
      const config = JSON.parse(bytes.toString("utf8"));
      if (entry.name.equals(Buffer.from("package.json"))) {
        delete config.version;
        withoutTestTools(config);
      } else normaliseLock(config);
      bytes = Buffer.from(canonical(config));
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

module.exports = { digest, files, TEST_TOOL_PACKAGES };
if (require.main === module) {
  try { main(path.resolve(__dirname, ".."), process.argv.slice(2)); }
  catch (e) { console.error("console-digest: " + e.message); process.exitCode = 1; }
}
