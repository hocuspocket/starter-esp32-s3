/* The self check for runtime/console-shim.js. Four phases, one page load.

   Phase 0, the source: nothing in the shim may schedule itself off the wall
   clock, so setTimeout, setInterval, requestAnimationFrame, Date and
   Math.random are banned outright, with comments and strings stripped first.

   Phase 1, the picture. Opens index.html from file:// (which is where
   ROM.font.glyphs lives), injects the shim and a fixed scene, draws the scene
   into an offscreen canvas and compares the result with shim-scene.png byte for
   byte. The indexed framebuffer hash in shim-scene.json is compared as well, so
   a PNG encoder change can be told apart from a renderer change.

   Phase 2, replay mode against a synthetic cartridge, so the batching, the tape
   feed, the two hash streams and the draw-skip path are proven here and not only
   through a cartridge.

   Phase 3, everything a picture cannot show: the chip schedule, the detached
   stream element, the generator, 24.8 arithmetic, the save blob and con.dev.

   node tools/golden/shim-check.js            check all four, exit 1 on a failure
   node tools/golden/shim-check.js --write    write the golden files
   Needs: npm i -D playwright && npx playwright install chromium */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..", "..");
const PNG = path.join(__dirname, "shim-scene.png");
const META = path.join(__dirname, "shim-scene.json");
const write = process.argv.indexOf("--write") >= 0;

/* Nothing in the shim may schedule itself off the wall clock: every effect is
   counted in ticks. Comments and strings are stripped so the banner that says so
   does not satisfy its own check. */
function timerScan() {
  const src = fs.readFileSync(path.join(root, "runtime", "console-shim.js"), "utf8");
  const bare = src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ").replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const hits = [];
  const lines = bare.split("\n");
  lines.forEach((ln, i) => { if (/\bset(Timeout|Interval)\b|\brequestAnimationFrame\b|\bDate\b|\bMath\.random\b/.test(ln)) hits.push(i + 1); });
  return hits;
}

/* Two module-scope declarations of the same name share one binding, so the
   second subsystem to write it silently destroys the first. That is not
   hypothetical here: the cover wrapper's CH (cover height) and the audio channel
   table CH collided, and drawing a menu cover overwrote all four audio channels
   with the number 40. It only showed on the second launch after a cover had been
   drawn, which is the menu then launch path every player takes. */
function collisionScan() {
  const src = fs.readFileSync(path.join(root, "runtime", "console-shim.js"), "utf8");
  const seen = new Map();
  const dups = [];
  src.split("\n").forEach((line, i) => {
    let names = [];
    const v = line.match(/^  var ([A-Za-z_$][\s\S]*)$/);
    if (v) {
      names = (v[1].match(/(?:^|,\s*)([A-Za-z_$][\w$]*)\s*(?==|,|;|$)/g) || [])
        .map((x) => x.replace(/[^A-Za-z_$\w]/g, ""))
        .filter(Boolean);
      const first = v[1].match(/^([A-Za-z_$][\w$]*)/);
      if (first && names.indexOf(first[1]) < 0) names.push(first[1]);
    }
    const f = line.match(/^  function ([A-Za-z_$][\w$]*)/);
    if (f) names.push(f[1]);
    for (const n of names) {
      if (seen.has(n)) dups.push(n + " declared at line " + seen.get(n) + " and again at line " + (i + 1));
      else seen.set(n, i + 1);
    }
  });
  return { dups, count: seen.size };
}

/* The shim must load and draw under plain node with no canvas, ImageData or
   audio stub, because the headless tools (tools/sim-common.js) run the real
   shim rather than a copy of it. Nothing browser-shaped may run at
   module load, so this requires it in this process and uses it. */
function headlessCheck() {
  const bad = [];
  try {
    require(path.join(root, "runtime", "console-shim.js"));
    if (typeof globalThis.HOCUS !== "function") { bad.push("requiring the shim under node exposes no HOCUS"); return bad; }
    const A = globalThis.HOCUS;
    if (!A.emu || !A.emu.fx || !A.emu.rng) bad.push("HOCUS.emu.fx and HOCUS.emu.rng are not reachable without a browser");
    const con = A({ ctx: null, W: 320, H: 240, input: null, base: "" });
    con.gfx.clear(5);
    con.gfx.rect(10, 10, 4, 4, 9);
    con.gfx.present();                                  // must be a no-op, not a throw, with no ctx
    const fb = A.emu.fb();
    if (fb[0] !== 5 || fb[10 * 320 + 10] !== 9) bad.push("the renderer does not draw headless");
    con.gfx.palLoad(new Uint8Array(768));
    con.gfx.palLoad([[7, 10, 20, 30]]);
    con.snd.seq([[1, 0, 440, 4, 200, 1]]);
    con.snd.tick();
    con.snd.music("nothing.mp3");
    con.teardown();
  } catch (e) {
    bad.push("the shim throws under node: " + e.message);
  }
  return bad;
}

(async () => {
  const headless = headlessCheck();
  if (headless.length) {
    headless.forEach((h) => console.error(h));
    process.exit(1);
  }

  const clash = collisionScan();
  if (clash.dups.length) {
    console.error("console-shim.js declares the same module-scope name twice:");
    clash.dups.forEach((d) => console.error("  " + d));
    process.exit(1);
  }

  const timers = timerScan();
  if (timers.length) {
    console.error("console-shim.js schedules off the wall clock at line(s) " + timers.join(", "));
    process.exit(1);
  }

  const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const p = await b.newPage({ viewport: { width: 900, height: 700 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push("PAGE: " + e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/ERR_TUNNEL|fonts\.g/.test(m.text()) && !/fonts\.g/.test((m.location() || {}).url || "")) errs.push("CONSOLE: " + m.text()); });

  await p.goto("file://" + path.join(root, "index.html") + "?dev");
  await p.addScriptTag({ path: path.join(root, "runtime", "console-shim.js") });
  await p.addScriptTag({ path: path.join(__dirname, "shim-scene.js") });
  await p.addScriptTag({ path: path.join(__dirname, "shim-replay.js") });
  await p.addScriptTag({ path: path.join(__dirname, "shim-core.js") });
  const out = await p.evaluate(() => window.__HOCUS_SCENE());
  /* Replay before core: the replay checks assert that no audio context exists,
     and the core checks build one. */
  const replay = write ? null : await p.evaluate(() => window.__HOCUS_REPLAY_TEST());
  const core = write ? null : await p.evaluate(() => window.__HOCUS_CORE());
  await b.close();

  if (errs.length) { console.error(errs.join("\n")); process.exit(1); }

  const got = Buffer.from(out.png.replace(/^data:image\/png;base64,/, ""), "base64");
  const meta = { fbHash: out.hash, pngBytes: got.length };

  if (write) {
    fs.writeFileSync(PNG, got);
    fs.writeFileSync(META, JSON.stringify(meta, null, 2) + "\n");
    console.log("wrote " + path.relative(root, PNG) + " (" + got.length + " bytes), fb hash " + out.hash);
    return;
  }

  if (!fs.existsSync(PNG) || !fs.existsSync(META)) {
    console.error("no golden files. Run: node tools/golden/shim-check.js --write");
    process.exit(1);
  }
  const wantMeta = JSON.parse(fs.readFileSync(META, "utf8"));
  const want = fs.readFileSync(PNG);
  const hashOk = wantMeta.fbHash === out.hash;
  const pngOk = want.equals(got);

  for (const [name, res] of [["replay", replay], ["core", core]]) {
    if (res.fails.length) {
      console.error("shim " + name + " checks: " + res.passes + " passed, " + res.fails.length + " FAILED");
      res.fails.forEach((f) => console.error("  " + f));
      process.exit(1);
    }
  }

  if (hashOk && pngOk) {
    console.log("shim headless ok: loads, draws and tears down under node with no stubs");
    console.log("shim names ok: " + clash.count + " module-scope declarations, none repeated");
    console.log("shim timers ok: no wall clock scheduling in console-shim.js");
    console.log("shim replay ok: " + replay.passes + " checks passed");
    console.log("shim core ok: " + core.passes + " checks passed");
    console.log("shim golden ok: " + got.length + " PNG bytes, fb hash " + out.hash);
    return;
  }
  if (!hashOk) console.error("framebuffer hash changed: want " + wantMeta.fbHash + ", got " + out.hash + ". The renderer draws different pixels.");
  if (!pngOk) {
    let at = -1;
    const n = Math.min(want.length, got.length);
    for (let i = 0; i < n; i++) { if (want[i] !== got[i]) { at = i; break; } }
    console.error("PNG differs at byte " + (at < 0 ? n : at) + ": golden " + want.length + " bytes, got " + got.length + " bytes.");
    if (hashOk) console.error("The framebuffer hash matches, so this is the PNG encoder and not the renderer. Rewrite the golden with --write if the browser changed.");
  }
  process.exit(1);
})();
