#!/usr/bin/env node
/* jsc's string literals (cstr.js): every string comes out of C as exactly the bytes
   it went in as, through both writers (the game's and the assets'), with
   -std=c99 -Werror=trigraphs, under which ??/ would otherwise be a backslash.

     node tools/jsc/test/strings.js      part of npm test; skips with a note when there is no cc */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { cstr } = require("../cstr.js");
const { AssetModel } = require("../assets.js");
const CON = path.resolve(__dirname, "..", "..", "..", "firmware", "console");

const CASES = [
  ["a trigraph", "??/"], ["every trigraph", "??= ??( ??/ ??) ??' ??< ??! ??> ??-"], ["a comment's end", "*/ /* //"],
  ["a quote and a backslash", "a\"b\\c"], ["a carriage return", "x\ry"], ["a new line", "x\ny"], ["a NUL", "a\u0000b"],
  ["a NUL before digits", "\u0000" + "123"], ["a tab and DEL", "\t\u007f"], ["an accent", "é"], ["an emoji", "\u{1F600}"],
  ["a lone surrogate", "x\ud800y"], ["a lone low surrogate", "\udc00"], ["the line separator", " "], ["a percent", "100% ok"]
];
// The bytes each should hold: UTF-8, with a lone surrogate in its three-byte form.
function expect(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c >= 0xd800 && c <= 0xdfff) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(...Buffer.from(ch, "utf8"));
  }
  return Buffer.from(out);
}

for (const [what, s] of CASES) {
  const lit = cstr(s);
  assert(/^"[\x20-\x7e]*"$/.test(lit), what + ": printable ASCII only");
  assert(!/\?/.test(lit), what + ": no question mark");
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsc-strings-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
function run(files, main) {
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(tmp, name), text);
  fs.writeFileSync(path.join(tmp, "main.c"), main);
  const exe = path.join(tmp, "main");
  const c = spawnSync("cc", ["-std=c99", "-Wall", "-Wextra", "-Werror", "-Werror=trigraphs", "-trigraphs", "-I" + tmp, "-I" + CON, "-o", exe, path.join(tmp, "main.c")].concat(Object.keys(files).filter((f) => f.endsWith(".c")).map((f) => path.join(tmp, f))), { encoding: "utf8" });
  if (c.error && c.error.code === "ENOENT") return null;
  assert.strictEqual(c.status, 0, "cc: " + c.stderr);
  const r = spawnSync(exe, []);
  assert.strictEqual(r.status, 0);
  return r.stdout;
}

// 1. The game's writer: each case as a static array, printed with its size, so a NUL inside counts.
const decl = CASES.map(([, s], i) => "static const char s" + i + "[] = " + cstr(s) + ";\n").join("");
let out = run({}, "#include <stdio.h>\n" + decl + "int main(void) {\n" +
  CASES.map((_, i) => "  fwrite(s" + i + ", 1, sizeof s" + i + " - 1, stdout); putchar(0xff);\n").join("") + "  return 0;\n}\n");
if (out === null) { console.log("strings: no cc on this machine; the C half is skipped"); process.exit(0); }
const want = Buffer.concat(CASES.map(([, s]) => Buffer.concat([expect(s), Buffer.from([0xff])])));
for (let i = 0, at = 0; i < CASES.length; i++) {
  const w = expect(CASES[i][1]), got = out.subarray(at, at + w.length);
  assert(got.equals(w), CASES[i][0] + ": C holds " + got.toString("hex") + ", the string is " + w.toString("hex"));
  at += w.length + 1;
}
assert(out.equals(want), "every case, in order");

// 2. The assets' writer: each case as a string field of one asset global, printed with strlen,
//    as the console reads it (the NUL cases are cut at the NUL there, in JavaScript's C as in any C).
const model = new AssetModel("st");
const value = {};
CASES.forEach(([, s], i) => { value["f" + i] = s.replace(/\u0000/g, "~"); });
model.addGlobal("G", value, "g.c");
const header = model.header("ST_ASSETS_H"), source = model.source("G", "#include \"assets.h\"");
for (let i = 0; i < CASES.length; i++) assert(source.includes(cstr(value["f" + i])), CASES[i][0] + ": the asset writer uses cstr");
out = run({ "assets.h": header, "g.c": source },
  "#include <stdio.h>\n#include <string.h>\n#include \"assets.h\"\nint main(void) {\n" +
  CASES.map((_, i) => "  fwrite(G.f" + i + ", 1, strlen(G.f" + i + "), stdout); putchar(0xff);\n").join("") + "  return 0;\n}\n");
const wantAssets = Buffer.concat(CASES.map((_, i) => Buffer.concat([expect(value["f" + i]), Buffer.from([0xff])])));
assert(out.equals(wantAssets), "the asset strings come out of C as they went in");

console.log("strings: " + CASES.length + " awkward strings through cstr and the asset writer, compiled with -std=c99 -trigraphs -Werror=trigraphs, came out of C byte for byte");
