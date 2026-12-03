#!/usr/bin/env node
/* The console's firmware from the games as they are: the one command for going
   from the web versions to the ESP32.

     npm run firmware                              compile, check, build for the ES3N28P
     npm run firmware -- --board devkitc           the DevKitC instead
     npm run firmware -- --flash /dev/cu.usbmodem1101   and flash the board on that port
     npm run firmware -- --music                   also convert the music for the SD card (needs ffmpeg)
     npm run firmware -- --no-check                skip the check against the golden replays

   For the verified build (the catalogue's docs/verified-build.md):
     --games a,b          build these games, in this order, instead of hocus.json's list
     --strict-settings    every game's settings strict (tools/carts.js)
     --data DIR           compile each game from DIR/<id>.json, its game data
                          (tools/jsc/data.js), running nothing of the game's
     --no-check           as above: the verified build replays elsewhere

   Every build also writes build-<board>/hocuspocket-merged.bin: bootloader,
   partition table and app in one file, written to flash at offset 0.

   1. The cart lists are written from hocus.json (npm run carts), and jsc writes
      the C of every game on that list from its JavaScript as it is now
      (npm run jsc -- --all).
   2. Each of those is held to its golden replay through the laptop's C compiler
      (the "verify" command in its config), so a game whose C would play or draw
      differently stops the build and says where.
   3. ESP-IDF builds the firmware for the board (firmware/build.sh), found at
      $IDF_PATH or ~/esp/esp-idf.
   4. With --flash it is written to the board.
   Every game in the firmware is on the list it was given, so the summary's
   list is the whole menu.

   The board must be one hocus.json lists, and is checked before anything runs.
   The board and the port reach the shell only as arguments, never inside the
   command's text. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const FW = path.join(ROOT, "firmware");
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true) : null; };
const board = opt("--board") || "es3n28p";
const port = opt("--flash");
const check = !argv.includes("--no-check");
const music = argv.includes("--music");
const strict = argv.includes("--strict-settings");
const games = opt("--games");
const dataDir = opt("--data");

function step(title) { process.stdout.write("\n== " + title + "\n"); return Date.now(); }
function done(t0, what) { console.log("   " + what + " (" + ((Date.now() - t0) / 1000).toFixed(1) + " s)"); }
function stop(msg) { console.error("\nfirmware: " + msg); process.exit(1); }
function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, Object.assign({ cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 }, opts || {}));
  return { ok: r.status === 0 && !r.error, out: (r.stdout || "") + (r.stderr || ""), error: r.error };
}

const boards = require("./carts.js").manifest().boards || [];
if (typeof board !== "string" || !boards.includes(board) || !/^[a-z0-9]+$/.test(board) || !fs.existsSync(path.join(FW, "sdkconfig.defaults." + board))) {
  stop("no board called " + JSON.stringify(board) + "; boards: " + boards.join(", "));
}
if (games === true || dataDir === true) stop((games === true ? "--games" : "--data") + " needs a value");
const ids = games ? games.split(",") : null;
const idf = process.env.IDF_PATH || path.join(os.homedir(), "esp", "esp-idf");
if (!fs.existsSync(path.join(idf, "export.sh"))) stop("ESP-IDF not found at " + idf + "; install v6.0.2 there or set IDF_PATH");
let carts;
try { carts = require("./carts.js").all({ strict: strict, ids: ids || undefined }); } catch (e) { stop(e.message); }
/* ESP-IDF's environment, then a command whose arguments arrive as $1, $2...: none is ever part of the script's text.
   $0 stays "bash", because export.sh reads it to tell whether it is being sourced. */
const idfRun = (script, args, opts) =>
  run("bash", ["-c", "source \"$1\" >/dev/null 2>&1 || { echo \"error: ESP-IDF's export.sh failed\"; exit 1; }; shift; " + script, "bash", path.join(idf, "export.sh")].concat(args), opts);
const t00 = Date.now();

/* 1. the C from the JavaScript */
let t0 = step("compiling the games to C with jsc");
let r = run("node", ["tools/carts.js"].concat(ids ? ["--games", ids.join(",")] : [], strict ? ["--strict"] : []));
process.stdout.write(r.out.replace(/^/gm, "   "));
if (!r.ok) stop("the cart lists could not be written; the message above says why");
for (const c of carts) {
  r = run("node", ["tools/jsc/cli.js", c.id].concat(strict ? ["--strict-settings"] : [], dataDir ? ["--data", path.join(path.resolve(dataDir), c.id + ".json")] : []));
  process.stdout.write(r.out.replace(/^/gm, "   "));
  if (!r.ok) stop("jsc could not compile " + c.id + "; the message above says why");
}
done(t0, carts.length + " games written");

/* 2. the C held to the browser */
if (check) {
  t0 = step("checking the C against the golden replays");
  for (const c of carts) {
    if (!c.verify) { console.log("   " + c.id + ": no verify command in its config, not checked"); continue; }
    const [cmd, ...args] = c.verify;
    r = run(cmd, args);
    const lines = r.out.split("\n").filter((l) => /ok|FAIL|diverge|skipped/.test(l));
    lines.forEach((l) => console.log("   " + l.slice(0, 140)));
    if (!r.ok) stop(c.id + "'s C does not match its golden. If the game changed on purpose, bless the golden again first (node tools/replay.js " + c.id + " --write), then run this again.");
  }
  done(t0, "every compiled game matches");
}

/* 3. the music, if asked */
if (music) {
  t0 = step("converting the music for the SD card");
  r = run("node", ["tools/build-music.js"]);
  console.log(r.out.split("\n").slice(-3).join("\n").replace(/^/gm, "   "));
  if (!r.ok) stop("the music did not convert; see above");
  done(t0, "music in firmware/sdcard (put it on the card with npm run sd-sync)");
}

/* 4. the firmware */
t0 = step("building the firmware for " + board + " with ESP-IDF");
const log = path.join(os.tmpdir(), "hocuspocket-firmware-" + board + ".log");
r = idfRun("./build.sh \"$1\" build", [board], { cwd: FW });
fs.writeFileSync(log, r.out);
if (!r.ok) {
  const errs = r.out.split("\n").filter((l) => /error:/.test(l)).slice(0, 10);
  console.error(errs.map((l) => "   " + l.replace(/.*\/firmware\//, "firmware/")).join("\n"));
  stop("the firmware did not build; the whole log is " + log);
}
const size = /hocuspocket\.bin binary size (0x[0-9a-f]+) bytes\. Smallest app partition is (0x[0-9a-f]+)/.exec(r.out);
const bin = path.join(FW, "build-" + board, "hocuspocket.bin");
done(t0, "built " + path.relative(ROOT, bin) + (size ? ", " + (parseInt(size[1], 16) / 1048576).toFixed(2) + " MB of " + (parseInt(size[2], 16) / 1048576).toFixed(0) + " MB" : ""));

/* the one file an installer writes: bootloader, partition table and app, at the offsets in flash_args, from 0 */
t0 = step("merging the image");
const merged = path.join(FW, "build-" + board, "hocuspocket-merged.bin");
r = idfRun("esptool --chip esp32s3 merge-bin -o \"$1\" @flash_args", [merged], { cwd: path.join(FW, "build-" + board) });
if (!r.ok) { console.error(r.out.split("\n").slice(-8).join("\n")); stop("the image could not be merged"); }
const digest = require("crypto").createHash("sha256").update(fs.readFileSync(merged)).digest("hex");
done(t0, "wrote " + path.relative(ROOT, merged) + ", SHA-256 " + digest);

/* 5. flash, if asked */
if (port) {
  if (port === true) stop("--flash needs the port, such as /dev/cu.usbmodem1101 (ls /dev/cu.usbmodem*)");
  t0 = step("flashing " + port);
  r = idfRun("./build.sh \"$1\" -p \"$2\" flash", [board, port], { cwd: FW });
  if (!r.ok) { console.error(r.out.split("\n").slice(-12).join("\n")); stop("flashing failed; is the port right and nothing else holding it (serial pad, monitor)?"); }
  done(t0, "flashed");
}

/* the summary */
const fromJs = carts.map((c) => c.id);
console.log("\n== done in " + ((Date.now() - t00) / 1000).toFixed(0) + " s");
console.log("   compiled " + (dataDir ? "from game data" : "from your JavaScript") + " just now: " + fromJs.join(", ") + (strict ? " (strict settings)" : ""));
if (!port) console.log("   to flash: npm run firmware -- --board " + board + " --flash <port>   (ls /dev/cu.usbmodem*)");
