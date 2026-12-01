#!/usr/bin/env node
/* These fixtures only write in a throwaway repository. */
"use strict";
const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { createHash } = require("crypto");
const { digest, files } = require("./console-digest.js");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "console-digest-"));
const env = { ...process.env };
for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
const git = (...args) => execFileSync("git", args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
function write(name, bytes) {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), bytes);
}
const cli = (...args) => spawnSync(process.execPath, [path.join(root, "tools/console-digest.js"), ...args], { cwd: root, env, encoding: "utf8" });
let count = 0;
function test(name, fn) { fn(); console.log("ok " + (++count) + " - " + name); }
function changes(name, bytes) {
  const original = fs.readFileSync(path.join(root, name)), before = digest(root);
  write(name, bytes);
  assert.notEqual(digest(root), before);
  write(name, original);
  assert.equal(digest(root), before);
}
try {
  git("init", "--quiet");
  write("hocus.json", '{"standard":1,"carts":["first"],"console_digest":"old"}\n');
  write("runtime/core.js", "one\n");
  write(".github/workflows/test.yml", "name: test\n");
  write("package-lock.json", '{"lockfileVersion":3}\n');
  write("games/first/game.js", "game\n");
  write("firmware/cartridges/cart_list.h", "list\n");
  write("README.md", "First game.\n");
  write("CREDITS.md", "First author.\n");
  write(".gitignore", "ignored/\n");
  write("tools/console-digest.js", fs.readFileSync(path.join(__dirname, "console-digest.js")));
  git("add", ".");
  const initial = digest(root);
  test("same tree gives the same digest twice", () => assert.equal(digest(root), initial));
  test("one byte outside games changes the digest", () => changes("runtime/core.js", "One\n"));
  test("a game change does not change the digest", () => {
    write("games/first/game.js", "different game\n");
    assert.equal(digest(root), initial);
  });
  test("adding a game by AGENTS.md leaves the digest unchanged", () => {
    for (const name of ["cart.json", "assets.js", "game.js", "bot.js", "tape.json", "golden.json"]) write("games/second/" + name, "new game data\n");
    write("hocus.json", '{"standard":1,"carts":["first","second"],"console_digest":"old"}\n');
    write("games/cart-list.js", "new list\n");
    write("firmware/cartridges/cart_list.h", "new list\n");
    write("firmware/cartridges/cart_list.cmake", "new list\n");
    write("firmware/cartridges/second/cart.c", "generated C\n");
    write("README.md", "First game. Second game.\n");
    write("CREDITS.md", "First author. Second author and model.\n");
    write("shots/second.png", "picture\n");
    git("add", ".");
    assert.equal(digest(root), initial);
  });
  test("a workflow change changes the digest", () => changes(".github/workflows/test.yml", "name: changed\n"));
  test("a lockfile change changes the digest", () => changes("package-lock.json", '{"lockfileVersion":2}\n'));
  test("untracked and ignored files do not count", () => {
    write("untracked.txt", "untracked\n"); write("ignored/file.txt", "ignored\n");
    assert.equal(digest(root), initial);
  });
  test("other manifest fields count but the stored digest does not", () => {
    write("hocus.json", '{"standard":1,"carts":[],"console_digest":"anything"}\n');
    assert.equal(digest(root), initial);
    changes("hocus.json", '{"standard":2,"carts":[],"console_digest":"anything"}\n');
  });
  test("line endings are bytes", () => changes("runtime/core.js", "one\r\n"));
  test("executable mode comes from the index", () => {
    git("update-index", "--chmod=+x", "runtime/core.js");
    assert.notEqual(digest(root), initial);
    git("update-index", "--chmod=-x", "runtime/core.js");
    assert.equal(digest(root), initial);
  });
  test("manifest sorts raw path bytes and hashes the specified format", () => {
    for (const name of ["z.txt", "A.txt", "a b.txt", "line\nbreak.txt", "é.txt"]) write(name, "bytes\n");
    git("add", "z.txt", "A.txt", "a b.txt", "line\nbreak.txt", "é.txt");
    const expected = [".github/workflows/test.yml", ".gitignore", "A.txt", "a b.txt", "hocus.json", "line\nbreak.txt", "package-lock.json", "runtime/core.js", "tools/console-digest.js", "z.txt", "é.txt"];
    assert.deepEqual(files(root).map((e) => e.name.toString()), expected);
    const hash = createHash("sha256");
    for (const name of expected) {
      const bytes = name === "hocus.json" ? Buffer.from('{"standard":1}') : fs.readFileSync(path.join(root, name));
      hash.update(Buffer.from(name + "\0" + createHash("sha256").update(bytes).digest("hex") + "\0" + "0"));
    }
    assert.equal(digest(root), hash.digest("hex"));
  });
  test("CLI prints, lists, writes, checks and rejects stale metadata", () => {
    assert.equal(cli().stdout.trim(), digest(root));
    assert.equal(cli("--list").stdout, files(root).map((e) => e.name + "\n").join(""));
    const stale = cli("--check");
    assert.equal(stale.status, 1); assert.match(stale.stderr, /--write/);
    assert.equal(cli("--write").status, 0);
    const recorded = JSON.parse(fs.readFileSync(path.join(root, "hocus.json"))).console_digest;
    assert.equal(recorded, digest(root));
    assert.equal(cli("--check").status, 0);
    write("runtime/core.js", "changed\n");
    assert.equal(cli("--check").status, 1);
    assert.equal(cli("--unknown").status, 1);
  });
  test("missing files and symlink replacements fail closed", () => {
    fs.unlinkSync(path.join(root, "runtime/core.js"));
    assert.throws(() => digest(root), /ENOENT/);
    fs.symlinkSync("../../outside", path.join(root, "runtime/core.js"));
    assert.throws(() => digest(root), /regular file/);
    git("add", "runtime/core.js");
    assert.throws(() => digest(root), /regular file/);
  });
  console.log("console-digest tests ok: " + count + " checks");
} finally { fs.rmSync(root, { recursive: true, force: true }); }
