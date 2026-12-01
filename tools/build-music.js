#!/usr/bin/env node
/* The console's music, made from the emulator's.

   The emulator plays MP3s; the console plays IMA ADPCM in a WAV file, mono,
   22.05 kHz, read from its SD card (the decoder is a
   few lines, takes no time and is the same on every run, and a full length
   track is a megabyte or two). This turns every track the emulator has into
   the console's form, in the layout the card wants:

     audio/menu.mp3               ->  firmware/sdcard/hocuspocket/shell/menu.wav
     games/<id>/audio/<name>.mp3  ->  firmware/sdcard/hocuspocket/<id>/<name>.wav

   and holds the console's decoder (firmware/console/adpcm.c, built on this
   machine) to ffmpeg's on every sample of every track. firmware/sdcard is
   not in git: it is made from what is. tools/sd-sync.py puts it on the card.

     node tools/build-music.js          needs ffmpeg; the check needs make and cc */
"use strict";
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "firmware", "sdcard", "hocuspocket");
const hostDir = path.join(root, "firmware", "host");
const RATE = 22050, BLOCK = 1024;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20 });
  return { ok: r.status === 0 && !r.error, out: (r.stdout || "") + (r.stderr || ""), err: r.error };
}

const tracks = [];
if (fs.existsSync(path.join(root, "audio", "menu.mp3"))) tracks.push({ src: path.join(root, "audio", "menu.mp3"), cart: "shell", name: "menu" });
for (const id of fs.readdirSync(path.join(root, "games")).sort()) {
  const dir = path.join(root, "games", id, "audio");
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).sort()) if (f.endsWith(".mp3")) tracks.push({ src: path.join(dir, f), cart: id, name: f.slice(0, -4) });
}

if (run("ffmpeg", ["-version"]).err) { console.error("build-music: ffmpeg is not on this machine"); process.exit(2); }
const make = run("make", ["-s", "-C", hostDir, "adpcm-test"]);
const check = make.ok ? path.join(hostDir, "adpcm-test") : null;
if (!check) console.log("build-music: no C compiler here, so the decoder is not checked against ffmpeg's");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hocus-music-"));
let total = 0, bad = 0;
for (const t of tracks) {
  const dst = path.join(out, t.cart, t.name + ".wav");
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  /* -bitexact and no metadata: the same input gives the same file, byte for byte */
  const enc = run("ffmpeg", ["-v", "error", "-y", "-i", t.src, "-ac", "1", "-ar", String(RATE), "-c:a", "adpcm_ima_wav",
    "-block_size", String(BLOCK), "-map_metadata", "-1", "-bitexact", dst]);
  if (!enc.ok) { console.error("build-music: ffmpeg failed on " + t.src + "\n" + enc.out); process.exit(1); }
  const bytes = fs.statSync(dst).size;
  total += bytes;
  let verdict = "";
  if (check) {
    const pcm = path.join(tmp, "ref.pcm");
    const dec = run("ffmpeg", ["-v", "error", "-y", "-i", dst, "-f", "s16le", pcm]);
    const c = dec.ok ? run(check, [dst, pcm]) : dec;
    const m = /(\d+) samples decoded, (\d+) differ/.exec(c.out);
    if (!c.ok || !m || m[2] !== "0") { bad++; verdict = "  DECODER DIFFERS: " + c.out.trim(); }
    else verdict = "  " + (parseInt(m[1], 10) / RATE).toFixed(1) + " s, the console's decoder matches ffmpeg's on every sample";
  }
  console.log(path.relative(root, dst).padEnd(58) + (bytes / 1024).toFixed(0).padStart(6) + " KB" + verdict);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log("build-music: " + tracks.length + " tracks, " + (total / 1048576).toFixed(1) + " MB, in " + path.relative(root, path.join(root, "firmware", "sdcard")) +
  (bad ? ", " + bad + " FAILED the decoder check" : ""));
process.exit(bad ? 1 : 0);
