#!/usr/bin/env node
/* The shared parser on stdin, both games against their existing goldens. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const H = require("./host.js");
const SG = require("../sim-common.js");
const carts = require("../carts.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hocus-tape-"));
try {
  const exe = H.build(dir);
  for (const id of ["scarf-trick", "curtain-call"]) {
    const { t, g } = H.tape(id);
    const input = H.begin(id, t) + H.ticks(t) + "@hash " + t.ticks + "\n@hash " + t.ticks + "\n@end\n";
    const out = H.run(exe, [], { input });
    const hashes = [...out.matchAll(/^TAPE HASH (\d+) (\d+) (\d+) (\d+)$/gm)];
    assert.strictEqual(hashes.length, 2);
    assert.strictEqual(hashes[0][0], hashes[1][0], "hash requests must not advance or draw");
    assert.strictEqual(+hashes[0][1], t.ticks);
    assert.strictEqual(+hashes[0][3], g.pixRoll);
    assert.strictEqual(+hashes[0][4], g.stateRoll);
    assert.strictEqual((out.match(/^TAPE ACK /gm) || []).length, t.ticks);
    console.log(id + ": pixels " + hashes[0][3] + " = golden " + g.pixRoll + ", state " + hashes[0][4] + " = golden " + g.stateRoll);
  }
  // Reject corrupt, stale and repeated ticks without moving the clock. CRLF,
  // fragmentation (getchar), line limits, D, sparse draws, reset and end too.
  const t = { ticks: 25, sample: 7, drawEvery: 0, query: "", tape: [0x02000200, 0x00800080] };
  const cfg = carts.config("scarf-trick");
  const inst = SG.boot({ scripts: cfg.assets.concat([cfg.source]), base: "games/scarf-trick/" }, {}, { text: true });
  let pix = 0x811c9dc5;
  for (let i = 0; i < t.ticks; i++) {
    SG.feed(inst.input, t.tape[i] || 0); inst.game.update();
    if (i % t.sample === 0) { inst.game.draw(); pix = SG.fnvStep(pix, SG.hashFB(inst)); }
  }
  const valid = H.begin("scarf-trick", t) + H.ticks(t) + "@hash 25\n";
  const bad = "@tick 0 0\n@begin missing 1 1 -\n@" + "x".repeat(300) + "\n";
  const out = H.run(exe, [], { input: "noise\n@hello\r\n" + bad + H.begin("scarf-trick", t) +
    "@tick 1 0\n@tick -1 0\n@tick 0 ffffffff\n@tick 0 0\n@tick 0 0\n@hash 1\n" +
    valid + "@shot\n" + valid + "@end\n@tick 0 0\n" });
  assert(out.includes("TAPE READY 1\n"));
  assert.strictEqual((out.match(/TAPE ERR/g) || []).length, 8);
  const hashes = [...out.matchAll(/^TAPE HASH 25 (\d+) (\d+) (\d+)$/gm)];
  assert.strictEqual(hashes.length, 2);
  assert.strictEqual(+hashes[0][2], pix);
  assert.strictEqual(hashes[0][0], hashes[1][0]);
  assert(out.includes("SHOT END\nTAPE SHOT\n"));
  // Compile the exact parser without the flag, then inspect both objects.
  const source = path.join(H.ROOT, "firmware/console/tape.c"), obj = path.join(dir, "release.o");
  H.run(process.env.CC || "cc", ["-std=c99", "-O2", "-c", source, "-o", obj]);
  assert(!/tape_/.test(H.run("nm", [obj])));
  assert(!fs.readFileSync(obj).includes(Buffer.from("TAPE ")));
  assert(/tape_byte/.test(H.run("nm", [exe])));
  console.log("protocol ok: malformed input, sequence, reset, D, sparse draws, shot and idle hashes");
  console.log("release object ok: no tape symbols or TAPE strings; development binary has tape_byte");
} catch (e) { console.error(e.stack); process.exitCode = 1; }
finally { fs.rmSync(dir, { recursive: true, force: true }); }
