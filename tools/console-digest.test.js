#!/usr/bin/env node
/* These fixtures only write in a throwaway repository. */
"use strict";
const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { createHash } = require("crypto");
const { digest, files, TEST_TOOL_PACKAGES } = require("./console-digest.js");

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
// Each mutation starts with fresh copies of the real package files in its own index.
function mutation(name, same, edit, prepare = () => {}) {
  test(name, () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), "console-digest-mutation-"));
    const read = (name) => JSON.parse(fs.readFileSync(path.join(copy, name), "utf8"));
    const put = (name, value) => fs.writeFileSync(path.join(copy, name), JSON.stringify(value, null, 2) + "\n");
    const update = (name, fn) => { const value = read(name); fn(value); put(name, value); };
    const run = (...args) => spawnSync(process.execPath, [path.join(copy, "tools/console-digest.js"), ...args], { cwd: copy, env, encoding: "utf8" });
    try {
      for (const name of ["package.json", "package-lock.json", "hocus.json", "tools/console-digest.js",
        ".github/workflows/dependabot-auto-merge.yml", "games/scarf-trick/game.js"]) {
        fs.mkdirSync(path.dirname(path.join(copy, name)), { recursive: true });
        fs.copyFileSync(path.join(__dirname, "..", name), path.join(copy, name));
      }
      prepare({ read, put, update, copy });
      execFileSync("git", ["init", "--quiet"], { cwd: copy, env });
      execFileSync("git", ["add", "."], { cwd: copy, env });
      assert.equal(run("--write").status, 0);
      const before = digest(copy);
      edit({ read, put, update, copy });
      execFileSync("git", ["add", "."], { cwd: copy, env });
      if (same) assert.equal(digest(copy), before);
      else assert.notEqual(digest(copy), before);
      const checked = run("--check");
      assert.equal(checked.status, same ? 0 : 1, checked.stderr);
    } finally { fs.rmSync(copy, { recursive: true, force: true }); }
  });
}
try {
  test("test tools agree with Dependabot's group and merge guard", () => {
    const dependabot = fs.readFileSync(path.join(__dirname, "../.github/dependabot.yml"), "utf8");
    const groups = [...dependabot.matchAll(/^      test-and-lint:\n((?:        .*\n|\n)*)/gm)];
    assert.equal(groups.length, 1, "expected one test-and-lint group");
    const patterns = groups[0][1].match(/^        patterns:\n((?:          - .*\n)+)/m);
    assert.ok(patterns, "expected explicit test-tool patterns");
    assert.doesNotMatch(groups[0][1], /exclude-patterns:/);
    const names = patterns[1].trim().split("\n").map((line) => line.trim().replace(/^- /, "").replace(/^['"]|['"]$/g, ""));
    assert.deepEqual(names.sort(), [...TEST_TOOL_PACKAGES].sort());
    const build = dependabot.match(/^      build-dependencies:\n((?:        .*\n|\n)*)/m);
    assert.ok(build, "expected build-dependencies group");
    assert.match(build[1], /patterns:\n          - "\*"/);
    const excluded = build[1].match(/exclude-patterns:\n((?:          - .*\n)+)/);
    assert.ok(excluded, "expected test tools excluded from build group");
    assert.deepEqual(excluded[1].trim().split("\n").map((line) => line.trim().slice(2)).sort(), [...TEST_TOOL_PACKAGES].sort());
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
    assert.deepEqual(Object.keys(pkg.devDependencies).sort(), [...TEST_TOOL_PACKAGES].sort(), "only test tools belong in devDependencies");
    for (const name of TEST_TOOL_PACKAGES) assert.ok(!Object.hasOwn(pkg.dependencies, name), "test tool in dependencies: " + name);
    assert.ok(Object.hasOwn(pkg.dependencies, "acorn"), "the compiler needs Acorn in dependencies");
    const workflow = fs.readFileSync(path.join(__dirname, "../.github/workflows/dependabot-auto-merge.yml"), "utf8");
    const guards = [...workflow.matchAll(/steps\.metadata\.outputs\.dependency-names\s*==\s*'([^']+)'/g)];
    assert.equal(guards.length, 1, "expected one dependency-names merge guard");
    assert.deepEqual(guards[0][1].split(",").map((name) => name.trim()).sort(), [...TEST_TOOL_PACKAGES].sort());
  });
  test("shipping jobs omit dev packages and call tools directly", () => {
    for (const [file, expected] of [["firmware.yml", ["build"]], ["build.yml", ["firmware", "site"]]]) {
      const workflow = fs.readFileSync(path.join(__dirname, "../.github/workflows", file), "utf8");
      const jobs = [...workflow.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|$(?![\s\S]))/gm)];
      const shipping = jobs.filter(([, name, body]) => expected.includes(name) || /tools\/firmware\.js|npm run firmware|tools\/build-site\.js.*--(?:out|firmware-only)/.test(body));
      assert.deepEqual(shipping.map(([, name]) => name), expected);
      for (const [, name, body] of shipping) {
        const installs = [...body.matchAll(/\bnpm\s+(?:ci|install)\b[^\n]*/g)].map((m) => m[0]);
        assert.deepEqual(installs, ["npm ci --omit=dev --ignore-scripts"], file + ": " + name);
        assert.doesNotMatch(body, /\bnpm\s+(?:run(?:-script)?|test|start|exec)\b|\bnpx\b/);
        assert.match(body, /node tools\//);
      }
    }
  });
  mutation("adding a mirrored root lockfile field leaves the digest unchanged", true, ({ update }) => {
    update("package-lock.json", (lock) => { lock.packages[""].description = "mirrored package description"; });
  });
  mutation("removing a mirrored root lockfile field leaves the digest unchanged", true, ({ update }) => {
    update("package-lock.json", (lock) => { delete lock.packages[""].license; });
  });
  mutation("a non-test lockfile entry alone still changes the digest", false, ({ update }) => {
    update("package-lock.json", (lock) => { lock.packages["node_modules/acorn"].license = "changed"; });
  });
  mutation("a Playwright-only update leaves the digest and CLI check unchanged", true, ({ update }) => {
    update("package.json", (pkg) => { pkg.devDependencies.playwright = "^99.0.0"; });
    update("package-lock.json", (lock) => {
      lock.packages[""].devDependencies.playwright = "^99.0.0";
      for (const name of ["playwright", "playwright-core"]) {
        Object.assign(lock.packages["node_modules/" + name], { version: "99.0.0", resolved: "fixture:" + name, integrity: "fixture" });
      }
      lock.packages["node_modules/playwright"].dependencies["playwright-core"] = "99.0.0";
      lock.packages["node_modules/playwright"].optionalDependencies = { "fixture-helper": "1" };
      lock.packages["node_modules/fixture-helper"] = { version: "1", optional: true };
    });
  });
  mutation("an Acorn update changes the digest", false, ({ update }) => {
    update("package.json", (pkg) => { pkg.dependencies.acorn = "^99.0.0"; });
    update("package-lock.json", (lock) => {
      lock.packages[""].dependencies.acorn = "^99.0.0";
      lock.packages["node_modules/acorn"].version = "99.0.0";
    });
  });
  mutation("a new dependency changes the digest", false, ({ update }) => {
    update("package.json", (pkg) => { pkg.devDependencies["fixture-build"] = "1"; });
    update("package-lock.json", (lock) => {
      lock.packages[""].devDependencies["fixture-build"] = "1";
      lock.packages["node_modules/fixture-build"] = { version: "1" };
    });
  });
  mutation("a script change changes the digest", false, ({ update }) => {
    update("package.json", (pkg) => { pkg.scripts.test += " --fixture"; });
  });
  const release = ({ update, put, copy }) => {
    update("package.json", (pkg) => { pkg.version = "99.0.0"; });
    update("package-lock.json", (lock) => { lock.version = "99.0.0"; lock.packages[""].version = "99.0.0"; });
    update("hocus.json", (config) => { config.starter_version = "99.0.0"; });
    put(".release-please-manifest.json", { ".": "99.0.0" });
    fs.writeFileSync(path.join(copy, "CHANGELOG.md"), "# Fixture release\n");
  };
  mutation("a release leaves the digest and CLI check unchanged", true, release);
  mutation("rewriting existing release files leaves the digest unchanged", true, release, ({ put, copy }) => {
    put(".release-please-manifest.json", { ".": "0.0.0" });
    fs.writeFileSync(path.join(copy, "CHANGELOG.md"), "# Previous fixture release\n");
  });
  mutation("a workflow mutation still changes the digest", false, ({ copy }) => {
    fs.appendFileSync(path.join(copy, ".github/workflows/dependabot-auto-merge.yml"), "# fixture\n");
  });
  mutation("a game-only mutation still leaves the digest unchanged", true, ({ copy }) => {
    fs.appendFileSync(path.join(copy, "games/scarf-trick/game.js"), "// fixture\n");
  });
  mutation("package key order and spacing do not change the digest", true, ({ read, copy }) => {
    function reverse(value) {
      if (Array.isArray(value)) return value.map(reverse);
      if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).reverse().map((key) => [key, reverse(value[key])]));
      return value;
    }
    for (const name of ["package.json", "package-lock.json"]) {
      fs.writeFileSync(path.join(copy, name), JSON.stringify(reverse(read(name)), null, "\t") + "\r\n");
    }
  });
  const graph = ({ update }) => update("package-lock.json", (lock) => {
    const pkgs = lock.packages;
    pkgs["node_modules/playwright"].dependencies["@fixture/helper"] = "1";
    pkgs["node_modules/playwright"].optionalDependencies = { "fixture-optional": "1", "fixture-absent": "1" };
    pkgs["node_modules/playwright"].peerDependencies = { "fixture-peer": "1" };
    pkgs["node_modules/playwright/node_modules/@fixture/helper"] = { version: "1", dependencies: { "playwright-core": "1" } };
    pkgs["node_modules/playwright/node_modules/playwright-core"] = { version: "1", dependencies: { playwright: "1" } };
    pkgs["node_modules/fixture-optional"] = { version: "1", optional: true };
    pkgs["node_modules/fixture-peer"] = { version: "1", peer: true };
    pkgs["node_modules/acorn"].dependencies = { "playwright-core": "1" };
    pkgs["node_modules/fixture-orphan"] = { version: "1" };
  });
  for (const name of ["node_modules/playwright/node_modules/@fixture/helper", "node_modules/playwright/node_modules/playwright-core",
    "node_modules/fixture-optional", "node_modules/fixture-peer", "node_modules/playwright-core", "node_modules/fixture-orphan"]) {
    const same = name !== "node_modules/playwright-core" && name !== "node_modules/fixture-orphan";
    mutation("reachability preserves shared and unrelated packages: " + name, same, ({ update }) => {
      update("package-lock.json", (lock) => { lock.packages[name].version = "2"; });
    }, graph);
  }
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
      const bytes = name === "hocus.json" ? Buffer.from('{"standard":1}') : name === "package-lock.json" ?
        Buffer.from('{"lockfileVersion":3}') : fs.readFileSync(path.join(root, name));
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
