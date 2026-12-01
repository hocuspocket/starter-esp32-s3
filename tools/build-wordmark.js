#!/usr/bin/env node
/* Writes the shell's wordmark into index.html: the project's name set in the
   shell's own 5x7 font at two sizes, LOGO_S for the menu's header and LOGO_L
   for the boot screen, one digit per pixel (0 clear, 3 full; 1 and 2 are the
   softer shades a drawn logo can use). Run it after changing NAME or the
   font, then tools/build-console-tables.js, which carries both to the device.

     node tools/build-wordmark.js
*/
"use strict";
const fs = require("fs");
const path = require("path");

const NAME = "HOCUS POCKET";
const file = path.join(__dirname, "..", "index.html");
let html = fs.readFileSync(file, "utf8");

const start = html.indexOf("const G = {"), end = html.indexOf("};", start);
if (start < 0 || end < 0) { console.error("build-wordmark: the font table was not found in index.html"); process.exit(2); }
const G = new Function("return " + html.slice(start + "const G = ".length, end + 1) + ";")();

/* One glyph is five columns and a blank sixth; the last glyph drops its blank. */
function bitmap(scale) {
  const rows = [];
  for (let y = 0; y < 7 * scale; y++) {
    let r = "";
    for (let i = 0; i < NAME.length; i++) {
      const g = G[NAME[i]];
      const cols = i === NAME.length - 1 ? 5 : 6;
      for (let x = 0; x < cols; x++) r += (x < 5 && g && g[(y / scale) | 0][x] === "1" ? "3" : "0").repeat(scale);
    }
    rows.push(r);
  }
  return "{ w: " + rows[0].length + ", h: " + rows.length + ", rows: [" + rows.map((r) => '"' + r + '"').join(", ") + "] }";
}
function put(name, scale) {
  const at = html.indexOf("const " + name + " = {"), to = html.indexOf("};", at);
  if (at < 0 || to < 0) { console.error("build-wordmark: " + name + " was not found in index.html"); process.exit(2); }
  html = html.slice(0, at) + "const " + name + " = " + bitmap(scale) + ";" + html.slice(to + 2);
}
put("LOGO_S", 2);
put("LOGO_L", 3);
fs.writeFileSync(file, html);
console.log("build-wordmark: " + NAME + " at 2x and 3x -> index.html; now run tools/build-console-tables.js");
