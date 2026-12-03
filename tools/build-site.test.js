#!/usr/bin/env node
/* Firmware package mutations, built locally without ESP-IDF. Made with GPT-6 in Codex. */
"use strict";
const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createHash } = require("crypto");
const { spawnSync } = require("child_process");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "build-site-test-"));
const tool = path.join(__dirname, "build-site.js");
const boot = "bootloader/bootloader.bin", table = "partition_table/partition-table.bin", app = "hocuspocket.bin";
const readJSON = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
function write(base, rel, bytes) {
  const file = path.join(base, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}
function putJSON(base, rel, value) { write(base, rel, JSON.stringify(value, null, 2) + "\n"); }
function run(args, error, script = tool) {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  assert.ifError(r.error);
  assert.equal(r.status, error ? 1 : 0, r.stdout + r.stderr);
  if (error) assert.match(r.stderr, error);
}
function checksum(binary) {
  let end = 0;
  while (binary.readUInt16LE(end) === 0x50aa) end += 32;
  binary.fill(0xff, end, end + 16);
  binary.writeUInt16LE(0xebeb, end);
  createHash("md5").update(binary.subarray(0, end)).digest().copy(binary, end + 16);
}
function fixture(dir) {
  write(dir, boot, Buffer.alloc(256, 0xe9));
  write(dir, app, Buffer.alloc(512, 0xe9));
  const binary = Buffer.alloc(0xc00, 0xff);
  const rows = [["nvs", 1, 2, 0x9000, 0x6000], ["phy_init", 1, 1, 0xf000, 0x1000], ["factory", 0, 0, 0x10000, 0x800000]];
  rows.forEach(([name, type, subtype, offset, bytes], n) => {
    const i = n * 32;
    binary.fill(0, i, i + 32);
    binary.writeUInt16LE(0x50aa, i);
    binary[i + 2] = type; binary[i + 3] = subtype;
    binary.writeUInt32LE(offset, i + 4); binary.writeUInt32LE(bytes, i + 8);
    binary.write(name, i + 12);
  });
  checksum(binary);
  write(dir, table, binary);
  write(dir, "partitions.csv", "nvs,data,nvs,0x9000,0x6000\nphy_init,data,phy,0xf000,0x1000\nfactory,app,factory,0x10000,8M\n");
  putJSON(dir, "flasher_args.json", {
    flash_files: { "0x0": boot, "0x8000": table, "0x10000": app },
    bootloader: { offset: "0x0", file: boot, encrypted: "false" },
    "partition-table": { offset: "0x8000", file: table, encrypted: "false" },
    app: { offset: "0x10000", file: app, encrypted: "false" },
    flash_settings: { flash_size: "16MB" }, extra_esptool_args: { chip: "esp32s3" }
  });
}
function move(args, name, offset, record = false) {
  const entry = args[name];
  delete args.flash_files[entry.offset];
  args.flash_files[offset] = entry.file;
  if (record) entry.offset = offset;
}
// Re-sign the fixture inventory so metadata mutations reach semantic checks.
// File corruption tests deliberately keep the original hashes.
function sums(dir) {
  const lines = fs.readFileSync(path.join(dir, "SHA256SUMS"), "utf8").trim().split("\n");
  write(dir, "SHA256SUMS", lines.map((line) => {
    const rel = line.slice(66);
    return createHash("sha256").update(fs.readFileSync(path.join(dir, rel))).digest("hex") + "  " + rel;
  }).join("\n") + "\n");
}
let count = 0;
function test(name, fn) { fn(); console.log("ok " + (++count) + " - " + name); }
try {
  const source = path.join(tmp, "good/build-es3n28p"), good = path.join(tmp, "good/package");
  fixture(source);
  test("build and verify a good package", () => {
    run(["--firmware-only", "--firmware", source, "--out", good]);
    run(["--verify-firmware", good]);
  });
  test("numeric CSV types and subtypes match the same binary", () => {
    const build = path.join(tmp, "numeric/build-es3n28p"), pkg = path.join(tmp, "numeric/package");
    fs.cpSync(source, build, { recursive: true });
    write(build, "partitions.csv", "nvs,0x01,0x02,0x9000,0x6000\nphy_init,1,1,0xf000,0x1000\nfactory,0,0,0x10000,8M\n");
    run(["--firmware-only", "--firmware", build, "--out", pkg]);
    run(["--verify-firmware", pkg]);
  });
  test("project defaults set the table offset, with the board taking precedence", () => {
    const project = path.join(tmp, "configured"), build = path.join(project, "build-es3n28p");
    for (const rel of ["tools/build-site.js", "package.json", "LICENSE", "NOTICE", "LICENSES",
      "firmware/sdkconfig.defaults", "firmware/sdkconfig.defaults.es3n28p"]) {
      fs.cpSync(path.join(__dirname, "..", rel), path.join(project, rel), { recursive: true });
    }
    fs.cpSync(source, build, { recursive: true });
    const script = path.join(project, "tools/build-site.js");
    fs.appendFileSync(path.join(project, "firmware/sdkconfig.defaults"), "\nCONFIG_PARTITION_TABLE_OFFSET=0x7000\n");
    run(["--firmware-only", "--firmware", build, "--out", path.join(project, "refused")], /table offset differs from project configuration/, script);
    const args = readJSON(path.join(build, "flasher_args.json"));
    move(args, "partition-table", "0x7000", true);
    putJSON(build, "flasher_args.json", args);
    const pkg = path.join(project, "accepted");
    run(["--firmware-only", "--firmware", build, "--out", pkg], null, script);
    run(["--verify-firmware", pkg], null, script);
    fs.appendFileSync(path.join(project, "firmware/sdkconfig.defaults.es3n28p"), "\nCONFIG_PARTITION_TABLE_OFFSET=0x8000\n");
    run(["--verify-firmware", pkg], /table offset differs from project configuration/, script);
    move(args, "partition-table", "0x8000", true);
    putJSON(build, "flasher_args.json", args);
    run(["--firmware-only", "--firmware", build, "--out", path.join(project, "board-override")], null, script);
  });
  const mutations = [
    ["wrong bootloader offset", (a) => move(a, "bootloader", "0x1000"), /flash offset differs from bootloader/],
    ["wrong table offset", (a) => move(a, "partition-table", "0x8001"), /flash offset differs from partition-table/],
    ["wrong app build offset", (a) => { a.app.offset = "0x20000"; }, /flash offset differs from app/],
    ["bootloader moved in both records", (a) => move(a, "bootloader", "0x1000", true), /bootloader must start at 0x0/],
    ["misaligned table in both records", (a) => move(a, "partition-table", "0x8001", true), /table offset must be aligned/],
    ["aligned table moved in both records", (a) => move(a, "partition-table", "0x7000", true), /table offset differs from project configuration/],
    ["swapped flash parts", (a) => { [a.flash_files["0x0"], a.flash_files["0x10000"]] = [a.flash_files["0x10000"], a.flash_files["0x0"]]; }, /flash offset differs from bootloader/],
    ["swapped named parts", (a) => { [a.bootloader, a.app] = [a.app, a.bootloader]; }, /bootloader must start at 0x0/],
    ["wrong partition type", (a, dir) => {
      const binary = fs.readFileSync(path.join(dir, table));
      binary[2 * 32 + 2] = 1;
      checksum(binary);
      write(dir, table, binary);
    }, /built partition table differs.*factory/],
    ["CSV subtype differs from binary", (a, dir) => {
      const csv = fs.readFileSync(path.join(dir, "partitions.csv"), "utf8");
      write(dir, "partitions.csv", csv.replace("nvs,data,nvs,", "nvs,data,phy,"));
    }, /built partition table differs.*nvs/],
    ["wrong partition table checksum", (a, dir) => {
      const binary = fs.readFileSync(path.join(dir, table));
      binary[3 * 32 + 16] ^= 1;
      write(dir, table, binary);
    }, /partition table MD5 checksum/],
    ["missing partition table checksum", (a, dir) => {
      const binary = fs.readFileSync(path.join(dir, table));
      binary.fill(0xff, 3 * 32, 4 * 32);
      write(dir, table, binary);
    }, /partition table MD5 checksum/]
  ];
  for (const [name, mutate, error] of mutations) test(name + " refused by build and verification", () => {
    const build = path.join(tmp, String(count), "build-es3n28p"), pkg = path.join(tmp, String(count), "package");
    fs.cpSync(source, build, { recursive: true });
    fs.cpSync(good, pkg, { recursive: true });
    for (const dir of [build, path.join(pkg, "firmware/es3n28p")]) {
      const args = readJSON(path.join(dir, "flasher_args.json"));
      mutate(args, dir);
      putJSON(dir, "flasher_args.json", args);
      if (dir !== build) {
        const manifest = readJSON(path.join(dir, "manifest.json"));
        manifest.builds[0].parts = Object.entries(args.flash_files).map(([offset, file]) => ({ path: file, offset: Number(offset) })).sort((a, b) => a.offset - b.offset);
        putJSON(dir, "manifest.json", manifest);
      }
    }
    sums(pkg);
    run(["--firmware-only", "--firmware", build, "--out", path.join(tmp, String(count), "output")], error);
    run(["--verify-firmware", pkg], error);
  });
  test("manifest offset differs from build record", () => {
    const pkg = path.join(tmp, "manifest");
    fs.cpSync(good, pkg, { recursive: true });
    const rel = "firmware/es3n28p/manifest.json", manifest = readJSON(path.join(pkg, rel));
    manifest.builds[0].parts[0].offset = 0x1000;
    putJSON(pkg, rel, manifest); sums(pkg);
    run(["--verify-firmware", pkg], /manifest differs from flash arguments/);
  });
  test("missing file is refused", () => {
    const pkg = path.join(tmp, "missing");
    fs.cpSync(good, pkg, { recursive: true });
    fs.unlinkSync(path.join(pkg, "firmware/es3n28p", app));
    run(["--verify-firmware", pkg], /ENOENT/);
    run(["--firmware-only", "--firmware", path.join(pkg, "firmware/es3n28p"), "--out", path.join(tmp, "missing-output")], /ENOENT/);
  });
  test("changed byte is refused", () => {
    const pkg = path.join(tmp, "changed");
    fs.cpSync(good, pkg, { recursive: true });
    const rel = "firmware/es3n28p/" + app, bytes = fs.readFileSync(path.join(pkg, rel));
    bytes[bytes.length - 1] ^= 1; write(pkg, rel, bytes);
    run(["--verify-firmware", pkg], /hash mismatch/);
  });
  console.log("build-site: " + count + " tests passed");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
