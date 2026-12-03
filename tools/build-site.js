#!/usr/bin/env node
/* Build the files served by Pages. Made with GPT-6 in Codex.
   --firmware accepts an ESP-IDF build-<board> directory, once per board.
   --firmware-only packages firmware without the page.
   --verify-firmware checks a packaged output without changing it. */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ROOT = path.resolve(__dirname, "..");
const BOARDS = ["es3n28p", "devkitc"];
const hash = (b) => crypto.createHash("sha256").update(b).digest("hex");
const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const fail = (s) => { throw new Error(s); };
function safe(base, rel) {
  if (typeof rel !== "string" || !/^[a-zA-Z0-9_./-]+$/.test(rel) || path.isAbsolute(rel) || rel.split("/").some((s) => s === ".." || s === "")) fail("unsafe path: " + rel);
  const file = path.join(base, rel);
  let part = base;
  for (const name of rel.split("/")) {
    part = path.join(part, name);
    if (fs.existsSync(part) && fs.lstatSync(part).isSymbolicLink()) fail("symbolic link: " + part);
  }
  return file;
}
function files(dir, prefix = "") {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => {
    const rel = prefix + e.name;
    if (e.isSymbolicLink()) fail("symbolic link: " + rel);
    if (e.isDirectory()) return files(path.join(dir, e.name), rel + "/");
    if (!e.isFile()) fail("not a regular file: " + rel);
    return [rel];
  });
}
function size(s) {
  const match = /^(0x[0-9a-f]+|[0-9]+)([KM]?)$/i.exec(s.trim());
  if (!match) fail("invalid partition size: " + s);
  return Number(match[1]) * ({ "": 1, K: 1024, M: 1048576 }[match[2].toUpperCase()]);
}
function tableOffset(dir) {
  const board = path.basename(dir).replace(/^build-/, "");
  if (!BOARDS.includes(board)) fail("unknown board: " + board);
  // ESP-IDF 6.0.2 defaults to 0x8000. Follow build.sh's defaults order.
  // https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-guides/partition-tables.html
  let offset = 0x8000;
  for (const name of ["sdkconfig.defaults", "sdkconfig.defaults." + board]) {
    const config = fs.readFileSync(path.join(ROOT, "firmware", name), "utf8");
    for (const match of config.matchAll(/^CONFIG_PARTITION_TABLE_OFFSET=(.+)$/gm)) offset = size(match[1]);
  }
  if (offset % 0x1000 !== 0) fail("configured partition table offset must be aligned to 0x1000");
  return offset;
}
function partitionKind(value, names) {
  const number = Object.hasOwn(names, value) ? names[value] : size(value);
  if (number > 255) fail("partition type or subtype exceeds one byte");
  return number;
}
const TYPES = { app: 0, data: 1, bootloader: 2, partition_table: 3 };
// Names and values from ESP-IDF v6.0.2 components/partition_table/gen_esp32part.py.
const SUBTYPES = {
  0: { factory: 0, test: 0x20, ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => ["ota_" + i, 0x10 + i])),
    tee_0: 0x30, tee_1: 0x31 },
  1: { ota: 0, phy: 1, nvs: 2, coredump: 3, nvs_keys: 4, efuse: 5, undefined: 6,
    esphttpd: 0x80, fat: 0x81, spiffs: 0x82, littlefs: 0x83, tee_ota: 0x90 },
  2: { primary: 0, ota: 1, recovery: 2 },
  3: { primary: 0, ota: 1 }
};
function inspect(dir, csv) {
  const args = json(path.join(dir, "flasher_args.json"));
  if (args.extra_esptool_args?.chip !== "esp32s3") fail("firmware is not for ESP32-S3");
  const parts = Object.entries(args.flash_files || {}).map(([offset, rel]) => {
    const n = size(offset), file = safe(dir, rel), bytes = fs.statSync(file).size;
    if (!fs.statSync(file).isFile() || !bytes) fail("empty or missing firmware: " + rel);
    return { path: rel, offset: n, bytes };
  }).sort((a, b) => a.offset - b.offset);
  if (parts.length < 3) fail("flasher_args.json must include bootloader, partition table and app");
  const partitions = csv.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => {
    const [name, type, subtype, offset, length] = l.split(",").map((x) => x.trim());
    const kind = partitionKind(type, TYPES);
    return { name, type: kind, subtype: partitionKind(subtype, SUBTYPES[kind] || {}), offset: size(offset), bytes: size(length) };
  });
  function namedPart(name) {
    const entry = args[name], matches = parts.filter((p) => p.path === entry?.file);
    if (matches.length !== 1 || typeof entry.offset !== "string") fail("flasher arguments do not identify " + name);
    if (matches[0].offset !== size(entry.offset)) fail("flash offset differs from " + name + " build record");
    return matches[0];
  }
  const table = namedPart("partition-table"), boot = namedPart("bootloader"), app = namedPart("app");
  if (new Set([table, boot, app]).size !== 3) fail("flasher arguments reuse a required part");
  // ESP-IDF 6.0.2, checked 2026-12-01: the ESP32-S3 bootloader starts at 0x0.
  // https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-guides/bootloader.html
  if (boot.offset !== 0) fail("ESP32-S3 bootloader must start at 0x0");
  // The table defaults to 0x8000; any configured offset must be a multiple of 0x1000.
  // https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-reference/kconfig-reference.html#config-partition-table-offset
  if (table.offset % 0x1000 !== 0) fail("partition table offset must be aligned to 0x1000");
  if (table.offset !== tableOffset(dir)) fail("partition table offset differs from project configuration");
  const binary = fs.readFileSync(safe(dir, table.path));
  // ESP-IDF 6.0.2 appends MD5 after the partition records, checked 2026-12-01.
  // https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-guides/partition-tables.html
  // Byte format: EB EB, fourteen FF bytes, then MD5 of the preceding records.
  // https://github.com/espressif/esp-idf/blob/v6.0.2/components/partition_table/gen_esp32part.py
  let end = 0;
  while (end + 32 <= binary.length && binary.readUInt16LE(end) === 0x50aa) end += 32;
  const marker = Buffer.from("ebeb" + "ff".repeat(14), "hex");
  if (end + 32 > binary.length || !binary.subarray(end, end + 16).equals(marker) ||
      !binary.subarray(end + 16, end + 32).equals(crypto.createHash("md5").update(binary.subarray(0, end)).digest())) {
    fail("partition table MD5 checksum is missing or wrong");
  }
  if (binary.length % 32 || binary.subarray(end + 32).some((byte) => byte !== 0xff)) fail("invalid partition table padding");
  if (end / 32 !== partitions.length) fail("built partition table differs from partitions.csv: entry count");
  for (const p of partitions) {
    let match = false;
    for (let i = 0; i < end; i += 32) {
      const name = binary.subarray(i + 12, i + 28).toString().replace(/\0.*$/, "");
      if (name === p.name && binary[i + 2] === p.type && binary[i + 3] === p.subtype && binary.readUInt32LE(i + 4) === p.offset && binary.readUInt32LE(i + 8) === p.bytes) match = true;
    }
    if (!match) fail("built partition table differs from partitions.csv: " + p.name);
  }
  const flash = /^(\d+)MB$/.exec(args.flash_settings?.flash_size || "");
  if (!flash) fail("flasher arguments must name the flash size in MB");
  const flashBytes = Number(flash[1]) * 1048576;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], partition = partitions.find((v) => v.offset === p.offset);
    let end;
    if (p === boot) end = table.offset;
    else if (p === table) end = Math.min(...partitions.map((v) => v.offset));
    else if (partition) end = partition.offset + partition.bytes;
    else fail("no partition for " + p.path);
    if (p.offset + p.bytes > Math.min(end, flashBytes, parts[i + 1]?.offset ?? flashBytes)) fail("firmware exceeds its partition: " + p.path);
  }
  if (!partitions.some((p) => p.type === 0 && p.offset === app.offset)) fail("app has no application partition");
  return parts.map(({ path: rel, offset }) => ({ path: rel, offset }));
}
function verify(dir) {
  const lines = fs.readFileSync(path.join(dir, "SHA256SUMS"), "utf8").trim().split("\n");
  const seen = new Set();
  for (const line of lines) {
    const m = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!m || seen.has(m[2])) fail("invalid SHA256SUMS entry");
    seen.add(m[2]);
    if (hash(fs.readFileSync(safe(dir, m[2]))) !== m[1]) fail("hash mismatch: " + m[2]);
  }
  const actual = files(dir).filter((f) => f !== "SHA256SUMS");
  if (actual.length !== seen.size || actual.some((f) => !seen.has(f))) fail("file inventory differs from SHA256SUMS");
  let boards = 0;
  for (const board of BOARDS) {
    const base = path.join(dir, "firmware", board);
    if (!fs.existsSync(base)) continue;
    const parts = inspect(base, fs.readFileSync(path.join(base, "partitions.csv"), "utf8"));
    const manifest = json(path.join(base, "manifest.json"));
    if (!manifest.name || !manifest.version || manifest.builds?.length !== 1 || manifest.builds[0].chipFamily !== "ESP32-S3" || JSON.stringify(manifest.builds[0].parts) !== JSON.stringify(parts)) fail("manifest differs from flash arguments: " + board);
    console.log("firmware ok: " + board + ", hashes, offsets and partition sizes");
    boards++;
  }
  if (!boards) fail("no packaged board firmware found");
  console.log("verified " + actual.length + " files");
}
function main() {
  let out = path.join(ROOT, "_site"), only = false, check = null;
  const firmware = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--firmware-only") { only = true; continue; }
    if (!["--out", "--firmware", "--verify-firmware"].includes(arg) || !argv[i + 1] || argv[i + 1].startsWith("--")) fail("usage: build-site.js [--out dir] [--firmware dir] [--firmware-only] [--verify-firmware dir]");
    const value = path.resolve(argv[++i]);
    if (arg === "--out") out = value;
    if (arg === "--firmware") firmware.push(value);
    if (arg === "--verify-firmware") check = value;
  }
  if (check) { verify(check); return; }
  if (only && !firmware.length) fail("--firmware-only needs --firmware");
  if (fs.existsSync(out) && (fs.lstatSync(out).isSymbolicLink() || fs.readdirSync(out).length)) fail("output directory must be empty: " + out);
  fs.mkdirSync(out, { recursive: true });
  const written = new Map();
  function write(rel, bytes) {
    if (written.has(rel)) fail("duplicate output: " + rel);
    const dest = safe(out, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
    written.set(rel, hash(bytes));
  }
  const copy = (base, rel, dest = rel) => write(dest, fs.readFileSync(safe(base, rel)));
  const copyTree = (rel) => { if (fs.existsSync(path.join(ROOT, rel))) for (const f of files(safe(ROOT, rel))) copy(ROOT, rel + "/" + f); };
  const pkg = json(path.join(ROOT, "package.json"));
  if (!only) {
    copy(ROOT, "index.html");
    copyTree("runtime"); copyTree("fonts");
    copy(ROOT, "games/cart-list.js");
    const carts = require("./carts.js").all();
    for (const c of carts) {
      for (const f of new Set([...c.assets, c.source])) {
        if (!f.startsWith("games/" + c.id + "/")) fail("game script must stay in its folder: " + f);
        copy(ROOT, f);
      }
      copyTree("games/" + c.id + "/audio");
    }
  }
  // Distribution notices belong with both browser code and firmware.
  for (const rel of ["LICENSE", "NOTICE"]) copy(ROOT, rel);
  copyTree("LICENSES");
  const boards = [];
  for (const dir of firmware) {
    const board = path.basename(dir).replace(/^build-/, "");
    if (!BOARDS.includes(board) || boards.includes(board)) fail("expected one build directory per board: " + dir);
    boards.push(board);
    const csv = fs.existsSync(path.join(dir, "partitions.csv")) ? fs.readFileSync(path.join(dir, "partitions.csv"), "utf8") : fs.readFileSync(path.join(ROOT, "firmware/partitions.csv"), "utf8");
    const parts = inspect(dir, csv), base = "firmware/" + board + "/";
    for (const p of parts) copy(dir, p.path, base + p.path);
    copy(dir, "flasher_args.json", base + "flasher_args.json");
    write(base + "partitions.csv", csv);
    write(base + "manifest.json", JSON.stringify({ name: "Hocus Pocket " + board, version: pkg.version, builds: [{ chipFamily: "ESP32-S3", parts }] }, null, 2) + "\n");
  }
  if (boards.length) {
    write("install.html", '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hocus Pocket firmware</title><h1>Firmware downloads</h1><p>Choose the board you own. These builds have not been checked on a physical board. Browser installation is waiting for a locally hosted ESP Web Tools bundle and its hash check.</p><ul>' + boards.map((b) => '<li><a href="firmware/' + b + '/manifest.json">' + b + ' manifest</a></li>').join("") + '</ul><p><a href="SHA256SUMS">File hashes</a></p></html>\n');
    if (!only) {
      const file = path.join(out, "index.html");
      const html = fs.readFileSync(file, "utf8").replace('</body>', '<p><a href="install.html">Firmware downloads</a></p>\n</body>');
      fs.writeFileSync(file, html); written.set("index.html", hash(html));
    }
  }
  if (out === path.join(ROOT, "_site")) write(".gitignore", "*\n");
  const sums = [...written].sort(([a], [b]) => a.localeCompare(b)).map(([f, sha]) => sha + "  " + f).join("\n") + "\n";
  write("SHA256SUMS", sums);
  for (const [f, sha] of written) console.log(sha + "  " + f);
  console.log("wrote " + written.size + " files to " + out);
}
try { main(); } catch (e) { console.error("build-site: " + e.message); process.exitCode = 1; }
