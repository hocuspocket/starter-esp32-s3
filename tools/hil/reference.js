#!/usr/bin/env node
/* Same boot, font and framebuffer as shot.js, at native size and RGB565. */
"use strict";
const fs = require("fs");
const path = require("path");
const H = require("./host.js");
const SG = require("../sim-common.js");
const carts = require("../carts.js");
const [dir, id, mode] = process.argv.slice(2);
try {
  const cfg = carts.config(id);
  const { t } = H.tape(id);
  const args = Object.fromEntries((mode === "tape" ? t.query || "" : "").split("&").filter(Boolean).map(kv => kv.split("=")));
  const inst = SG.boot({ scripts: cfg.assets.concat([cfg.source]), base: path.dirname(cfg.source) + "/", name: id }, args, { text: true });
  if (mode === "tape") {
    for (let i = 0; i < t.ticks; i++) {
      SG.feed(inst.input, t.tape[i] || 0); inst.game.update();
      if (t.drawEvery || i % t.sample === 0) inst.game.draw();
    }
  } else inst.game.draw();       // title after init, before the first update
  const pal = inst.palette(), fb = inst.emu.fb(), rgb = Buffer.alloc(320 * 240 * 3);
  for (let i = 0; i < fb.length; i++) {
    const p = fb[i] * 3;
    rgb[i * 3] = pal[p] & 248; rgb[i * 3 + 1] = pal[p + 1] & 252; rgb[i * 3 + 2] = pal[p + 2] & 248;
  }
  const name = mode === "tape" ? "last" : "title";
  fs.writeFileSync(path.join(dir, name + "-reference.rgb"), rgb);
  SG.writePNG(path.join(dir, name + "-reference.png"), 320, 240, rgb);
  if (mode !== "tape") {
    const exe = H.build(dir);
    fs.writeFileSync(path.join(dir, "menu-reference.log"), H.run(exe, [], { input: "@menu\n@shot\n@end\n" }));
  }
  console.log("hil: reference pictures ready in " + dir);
} catch (e) { console.error("hil: " + e.message); process.exitCode = 2; }
