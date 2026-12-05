#!/usr/bin/env node
/* tools/firmware.js without ESP-IDF: a stand-in toolchain records what it is asked
   to do, so the verified build's flags and the board check are tested anywhere.

     node tools/firmware-check.js        part of npm test

   Works in a copy of the repository, since firmware.js writes the cart lists and C. */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hocus-firmware-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const copy = require("./repo-copy.js")("hocus-firmware-");

// The stand-in ESP-IDF: export.sh puts idf.py and esptool first on PATH. Each logs its arguments, one a line.
const idf = path.join(tmp, "idf"), bin = path.join(idf, "bin"), log = path.join(tmp, "calls.log");
fs.mkdirSync(bin, { recursive: true });
fs.writeFileSync(path.join(idf, "export.sh"), "export PATH=\"" + bin + ":$PATH\"\n");
const tool = (name, body) => { fs.writeFileSync(path.join(bin, name), "#!/bin/sh\n{ printf '" + name + "'; for a in \"$@\"; do printf ' [%s]' \"$a\"; done; echo; } >> \"" + log + "\"\n" + body); fs.chmodSync(path.join(bin, name), 0o755); };
tool("idf.py", "d=\"$2\"; mkdir -p \"$d\"; printf 'app' > \"$d/hocuspocket.bin\"; printf -- '--flash-mode dio\\n0x0 bootloader/bootloader.bin\\n' > \"$d/flash_args\"\necho 'hocuspocket.bin binary size 0x1000 bytes. Smallest app partition is 0x800000 bytes.'\n");
tool("esptool", "printf 'merged' > \"$5\"\n");

function firmware(args) {
  fs.rmSync(log, { force: true });
  const r = spawnSync(process.execPath, ["tools/firmware.js"].concat(args), { cwd: copy, encoding: "utf8", env: Object.assign({}, process.env, { IDF_PATH: idf }) });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : [];
  return { status: r.status, out: r.stdout + r.stderr, calls };
}

// 1. A board hocus.json does not list is refused before anything runs, however it is spelt.
for (const board of ["zx81", "es3n28p;touch x", "es3n28p' build; echo '", "../es3n28p", "ES3N28P"]) {
  const r = firmware(["--board", board, "--no-check"]);
  assert.strictEqual(r.status, 1, board);
  assert.match(r.out, /no board called .*; boards: es3n28p, devkitc/);
  assert.deepStrictEqual(r.calls, [], board + ": nothing ran");
  assert(!fs.existsSync(path.join(copy, "firmware", "x")), "no file made");
}

// 2. The verified build: one game, strict settings, from game data, no native replay; the image merged.
const data = path.join(tmp, "data");
fs.mkdirSync(data);
let r = spawnSync(process.execPath, ["tools/jsc/data.js", "scarf-trick", "--strict-settings", "--out", path.join(data, "scarf-trick.json")], { cwd: copy, encoding: "utf8" });
assert.strictEqual(r.status, 0, r.stderr);
r = firmware(["--board", "devkitc", "--games", "scarf-trick", "--strict-settings", "--data", data, "--no-check"]);
assert.strictEqual(r.status, 0, r.out);
assert(!/checking the C against the golden replays/.test(r.out), "no native replay");
assert.match(r.out, /compiled from game data just now: scarf-trick \(strict settings\)/);
const list = fs.readFileSync(path.join(copy, "firmware", "cartridges", "cart_list.h"), "utf8");
assert(/SCARF_TRICK_CART/.test(list) && !/CURTAIN_CALL_CART/.test(list), "the menu is the games given");
assert(fs.readFileSync(path.join(copy, "firmware", "cartridges", "scarf-trick", "scarf_trick.c"), "utf8").includes("scarf_trick__"), "strict prefix");
assert.deepStrictEqual(r.calls, [
  "idf.py [-B] [build-devkitc] [-D] [SDKCONFIG=sdkconfig.devkitc] [-D] [SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.defaults.devkitc] [build]",
  "esptool [--chip] [esp32s3] [merge-bin] [-o] [" + path.join(copy, "firmware", "build-devkitc", "hocuspocket-merged.bin") + "] [@flash_args]"
]);
assert.match(r.out, /wrote firmware\/build-devkitc\/hocuspocket-merged.bin, SHA-256 [0-9a-f]{64}/);

// 3. Game data that is not this game's stops the build before ESP-IDF runs.
fs.writeFileSync(path.join(data, "scarf-trick.json"), "{\"format\":1,\"id\":\"curtain-call\",\"assets\":{},\"snapshot\":{}}");
r = firmware(["--games", "scarf-trick", "--strict-settings", "--data", data, "--no-check"]);
assert.strictEqual(r.status, 1);
assert.match(r.out, /the game data is for "curtain-call"/);
assert.deepStrictEqual(r.calls, []);

// 4. A game id that is not one is refused; so is a flag with no value.
r = firmware(["--games", "../../etc", "--no-check"]);
assert.strictEqual(r.status, 1);
assert.match(r.out, /is not/);
r = firmware(["--games", "--no-check"]);
assert.strictEqual(r.status, 1);
assert.match(r.out, /--games needs a value/);

// 5. The port reaches the tools as one argument, quotes and all.
r = firmware(["--board", "es3n28p", "--no-check", "--flash", "/dev/tty'; touch pwned; '"]);
assert.strictEqual(r.status, 0, r.out);
assert.strictEqual(r.calls[2], "idf.py [-B] [build-es3n28p] [-D] [SDKCONFIG=sdkconfig.es3n28p] [-D] [SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.defaults.es3n28p] [-p] [/dev/tty'; touch pwned; '] [flash]");
assert(!fs.existsSync(path.join(copy, "firmware", "pwned")), "the port did not run as a command");

// 6. Reproducible builds are asked of every board.
assert.match(fs.readFileSync(path.join(ROOT, "firmware", "sdkconfig.defaults"), "utf8"), /^CONFIG_APP_REPRODUCIBLE_BUILD=y$/m);
for (const b of ["es3n28p", "devkitc"]) assert(!/CONFIG_APP_REPRODUCIBLE_BUILD/.test(fs.readFileSync(path.join(ROOT, "firmware", "sdkconfig.defaults." + b), "utf8")), b + " does not turn it off");

// The image's version is package.json's, read by the project's CMakeLists before project(), so a release bumps one file.
const defaults = fs.readFileSync(path.join(ROOT, "firmware", "sdkconfig.defaults"), "utf8");
assert.match(defaults, /^# CONFIG_APP_PROJECT_VER_FROM_CONFIG is not set$/m, "the version does not come from the config");
assert(!/^CONFIG_APP_PROJECT_VER/m.test(defaults), "no version in sdkconfig.defaults");
const project = fs.readFileSync(path.join(ROOT, "firmware", "CMakeLists.txt"), "utf8");
const reads = project.indexOf('string(JSON PROJECT_VER GET "${package_json}" version)');
assert(reads > 0 && /file\(READ "\$\{CMAKE_CURRENT_LIST_DIR\}\/\.\.\/package\.json" package_json\)/.test(project) && reads < project.indexOf("project(hocuspocket)"), "PROJECT_VER is package.json's version, set before project()");
assert.match(fs.readFileSync(path.join(ROOT, "firmware", "main", "CMakeLists.txt"), "utf8"), /if\(CONFIG_APP_PROJECT_VER_FROM_CONFIG\)\s+message\(FATAL_ERROR/, "a stale sdkconfig that takes the version from the config stops the build");

// The bench check builds a copy of firmware/ elsewhere; the copy must find package.json beside it.
const bench = path.join(tmp, "bench");
r = spawnSync("python3", ["-B", path.join(ROOT, "tools", "hil", "prepare.py"), bench, "es3n28p"], { encoding: "utf8" });
assert.strictEqual(r.status, 0, r.stderr);
assert(fs.existsSync(path.join(bench, "firmware", "CMakeLists.txt")) && fs.readFileSync(path.join(bench, "package.json"), "utf8") === fs.readFileSync(path.join(ROOT, "package.json"), "utf8"), "tools/hil/prepare.py copies package.json beside the firmware it copies");

// 7. The build image (.devcontainer/Dockerfile) and the verified build use the same ESP-IDF and the same Node.
const dockerfile = fs.readFileSync(path.join(ROOT, ".devcontainer", "Dockerfile"), "utf8");
const workflow = fs.readFileSync(path.join(ROOT, ".github", "workflows", "build.yml"), "utf8");
const from = /^FROM docker\.io\/(espressif\/idf:[^@\s]+@sha256:[0-9a-f]{64})$/m.exec(dockerfile);
assert(from, "the image starts from ESP-IDF by digest");
assert.match(workflow, new RegExp("^\\s*container: " + from[1].replace(/[.]/g, "\\.") + "$", "m"), "build.yml's container is the image's ESP-IDF");
const node = /^ARG NODE_VERSION=(\S+)$/m.exec(dockerfile);
const nodes = workflow.match(/^\s*node-version: (\S+)$/gm).map((l) => l.split(": ")[1]);
assert(node && nodes.length && nodes.every((v) => v === node[1]), "every setup-node in build.yml is the image's Node " + (node && node[1]));
assert.strictEqual(fs.readFileSync(path.join(ROOT, ".devcontainer", ".nvmrc"), "utf8").trim(), node[1], ".nvmrc, which the other workflows read, is the image's Node");
assert.match(dockerfile, /^ARG NODE_SHA256_AMD64=[0-9a-f]{64}$/m);
assert.match(dockerfile, /sha256sum -c -/, "the Node download is checked");

console.log("firmware-check: boards refused before anything runs; the verified build's flags (games, strict, data, no replay); the merged image; board and port as arguments only; reproducible builds asked of every board, with package.json's version; the build image's ESP-IDF and Node are build.yml's");
