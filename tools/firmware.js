#!/usr/bin/env node
/* The console's firmware from the games as they are: the one command for going
   from the web versions to the ESP32.

     npm run firmware                              compile, check, build for the ES3N28P
     npm run firmware -- --board devkitc           the DevKitC instead
     npm run firmware -- --flash /dev/cu.usbmodem1101   and flash the board on that port
     npm run firmware -- --music                   also convert the music for the SD card (needs ffmpeg)
     npm run firmware -- --no-check                skip the check against the golden replays

   1. jsc writes the C of every game that has a tools/jsc/carts/<id>.json from its
      JavaScript as it is now (npm run jsc -- --all).
   2. Each of those is held to its golden replay through the laptop's C compiler
      (the "verify" command in its config), so a game whose C would play or draw
      differently stops the build and says where.
   3. ESP-IDF builds the firmware for the board (firmware/build.sh), found at
      $IDF_PATH or ~/esp/esp-idf.
   4. With --flash it is written to the board.
   The games jsc does not compile yet are built from the C already in
   firmware/cartridges/, as it last was; the summary names which are which. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const FW = path.join(ROOT, "firmware");
const CARTS = path.join(ROOT, "tools", "jsc", "carts");
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true) : null; };
const board = opt("--board") || "es3n28p";
const port = opt("--flash");
const check = !argv.includes("--no-check");
const music = argv.includes("--music");

function step(title) { process.stdout.write("\n== " + title + "\n"); return Date.now(); }
function done(t0, what) { console.log("   " + what + " (" + ((Date.now() - t0) / 1000).toFixed(1) + " s)"); }
function stop(msg) { console.error("\nfirmware: " + msg); process.exit(1); }
function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, Object.assign({ cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 }, opts || {}));
  return { ok: r.status === 0 && !r.error, out: (r.stdout || "") + (r.stderr || ""), error: r.error };
}

if (!fs.existsSync(path.join(FW, "sdkconfig.defaults." + board))) {
  stop("no board called " + board + "; boards: " + fs.readdirSync(FW).filter((f) => f.startsWith("sdkconfig.defaults.")).map((f) => f.slice(19)).join(", "));
}
const idf = process.env.IDF_PATH || path.join(os.homedir(), "esp", "esp-idf");
if (!fs.existsSync(path.join(idf, "export.sh"))) stop("ESP-IDF not found at " + idf + "; install v6.0.2 there or set IDF_PATH");
const carts = fs.readdirSync(CARTS).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(CARTS, f), "utf8")));
const t00 = Date.now();

/* 1. the C from the JavaScript */
let t0 = step("compiling the games to C with jsc");
let r = run("node", ["tools/jsc/cli.js", "--all"]);
process.stdout.write(r.out.replace(/^/gm, "   "));
if (!r.ok) stop("jsc could not compile a game; the message above names the line");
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
const sh = "source '" + path.join(idf, "export.sh") + "' >/dev/null 2>&1 && ./build.sh " + board + " build";
r = run("bash", ["-c", sh], { cwd: FW });
fs.writeFileSync(log, r.out);
if (!r.ok) {
  const errs = r.out.split("\n").filter((l) => /error:/.test(l)).slice(0, 10);
  console.error(errs.map((l) => "   " + l.replace(/.*\/firmware\//, "firmware/")).join("\n"));
  stop("the firmware did not build; the whole log is " + log);
}
const size = /hocuspocket\.bin binary size (0x[0-9a-f]+) bytes\. Smallest app partition is (0x[0-9a-f]+)/.exec(r.out);
const bin = path.join(FW, "build-" + board, "hocuspocket.bin");
done(t0, "built " + path.relative(ROOT, bin) + (size ? ", " + (parseInt(size[1], 16) / 1048576).toFixed(2) + " MB of " + (parseInt(size[2], 16) / 1048576).toFixed(0) + " MB" : ""));

/* 5. flash, if asked */
if (port) {
  if (port === true) stop("--flash needs the port, such as /dev/cu.usbmodem1101 (ls /dev/cu.usbmodem*)");
  t0 = step("flashing " + port);
  r = run("bash", ["-c", "source '" + path.join(idf, "export.sh") + "' >/dev/null 2>&1 && ./build.sh " + board + " -p '" + port + "' flash"], { cwd: FW });
  if (!r.ok) { console.error(r.out.split("\n").slice(-12).join("\n")); stop("flashing failed; is the port right and nothing else holding it (serial pad, monitor)?"); }
  done(t0, "flashed");
}

/* the summary */
const fromJs = carts.map((c) => c.id);
const main = fs.readFileSync(path.join(FW, "main", "main.c"), "utf8");
const slots = /SLOTS\[\]\s*=\s*\{([\s\S]*?)\};/.exec(main);
console.log("\n== done in " + ((Date.now() - t00) / 1000).toFixed(0) + " s");
console.log("   compiled from your JavaScript just now: " + fromJs.join(", "));
if (slots) {
  const all = (slots[1].match(/&[A-Z_]+_CART/g) || []).map((s) => s.slice(1, -5).toLowerCase().replace(/_/g, "-"));
  const old = all.filter((s) => fromJs.indexOf(s) < 0 && s !== "testcart");
  if (old.length) console.log("   built from their existing C (not compiled by jsc yet): " + old.join(", "));
}
if (!port) console.log("   to flash: npm run firmware -- --board " + board + " --flash <port>   (ls /dev/cu.usbmodem*)");
