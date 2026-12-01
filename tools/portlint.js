/* portlint: the portability lint for Hocus Pocket cartridges.
   node tools/portlint.js            three passes, exit 1 on a fatal finding
   node tools/portlint.js --verbose  list the advisory findings too

   It exists because the rule that a cartridge must translate line by line
   into C against the console API is only as real as the check behind it. A
   cartridge that could not be translated is wrong even when it works in the
   browser.

   Pass 1, banned tokens and float literals, over each games/<id>/game.js and the
           runtime js. Other files in a game's folder (its tape tool, say) run on
           a laptop and are not cartridge code.
   Pass 2, a bare division, over cartridge code. A ban on float literals alone
           cannot see a / b, which is how three float divides survived a plan
           review. Cartridges divide with con.fx.div or a shift.
   Pass 3, em dashes and en dashes, over every tracked text file.

   Asset files are skipped: tools/jsc runs them on the build machine and only
   their values reach the console. runtime/console-shim.js is the single
   exemption from passes 1 and 2, because it IS the browser side of the
   console. The glob matches it, so the exemption is real and not decorative.

   A cartridge being moved onto the console API can be listed in ADVISORY: it
   is reported with counts but does not fail the run, so its debt is visible on
   every run and cannot grow quietly. The list is empty today.

   Pass 3 reads git's list of files, or walks the tree where there is no
   repository or nothing is tracked yet. */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const VERBOSE = process.argv.indexOf("--verbose") >= 0;

/* Files whose findings are reported but do not fail the run. */
const ADVISORY = [];
/* The one file allowed to speak browser. Named here and in its own header. */
const EXEMPT = ["runtime/console-shim.js"];
/* Asset scripts: data, run by tools/jsc on the build machine. Not linted. */
const GENERATED = /^games\/[^/]+\/(assets\.js|banks\/[^/]+\.js)$/;

const BANNED = [
  { re: /\bctx\b/, what: "ctx: draw through con.gfx" },
  { re: /\bdocument\b/, what: "document: cartridges do not touch the DOM" },
  { re: /\bwindow\b/, what: "window: cartridges do not touch the DOM" },
  { re: /\bMath\s*\.\s*random\b/, what: "Math.random: use con.rng" },
  { re: /\bDate\b/, what: "Date: count ticks, there is no wall clock" },
  { re: /\bsetTimeout\b/, what: "setTimeout: schedule in ticks" },
  { re: /\bsetInterval\b/, what: "setInterval: schedule in ticks" },
  { re: /\bnew\s+Audio\b/, what: "new Audio: use con.snd" },
  { re: /\bAudioContext\b/, what: "AudioContext: use con.snd" },
  { re: /\blocalStorage\b/, what: "localStorage: use con.save" },
  { re: /\bfetch\b/, what: "fetch: assets are loaded by the shell" },
  { re: /\brequestAnimationFrame\b/, what: "requestAnimationFrame: the shell owns the loop" },
  { re: /\bMath\s*\.\s*(sin|cos|sqrt|pow|atan2|tan|hypot)\b/, what: "floating point maths: use con.fx" },
  { re: /\blocation\b/, what: "location: read con.dev" }
];
const FLOAT = /(?:\b\d+\.\d*|(?:^|[^\w.])\.\d+)(?:[eE][-+]?\d+)?|\b\d+[eE][-+]?\d+/;

/* ---------- source blanking ----------
   Comments, string literals, template literals and regular expression literals
   are replaced by spaces, so every pass sees code only and line and column
   numbers still line up with the file. */
function blank(src) {
  const out = src.split("");
  const n = src.length;
  let i = 0, prev = "";               // prev is the last significant code character
  function wipe(from, to) {
    for (let k = from; k < to && k < n; k++) if (out[k] !== "\n") out[k] = " ";
  }
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") {
      let j = i; while (j < n && src[j] !== "\n") j++;
      wipe(i, j); i = j; continue;
    }
    if (c === "/" && d === "*") {
      let j = src.indexOf("*/", i + 2); j = j < 0 ? n : j + 2;
      wipe(i, j); i = j; continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n) {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === c) { j++; break; }
        if (c !== "`" && src[j] === "\n") break;   // unterminated, do not eat the file
        j++;
      }
      wipe(i, j); i = j; prev = "s"; continue;
    }
    if (c === "/") {
      /* A slash starts a regular expression only where a value cannot stand. */
      const canBeRegex = prev === "" || "(,=:[!&|?{};+-*%~^<>".indexOf(prev) >= 0;
      if (canBeRegex) {
        let j = i + 1, cls = false, done = false;
        while (j < n) {
          const e = src[j];
          if (e === "\\") { j += 2; continue; }
          if (e === "\n") break;
          if (e === "[") cls = true;
          else if (e === "]") cls = false;
          else if (e === "/" && !cls) { j++; done = true; break; }
          j++;
        }
        if (done) {
          while (j < n && /[a-z]/.test(src[j])) j++;   // flags
          wipe(i, j); i = j; prev = "s"; continue;
        }
      }
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out.join("");
}

/* ---------- file discovery ---------- */
function walk(dir, out) {
  let entries;
  try { entries = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); }
  catch (e) { return out; }
  for (const e of entries) {
    const rel = dir ? dir + "/" + e.name : e.name;
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === ".git" || e.name === ".omc") continue;
      walk(rel, out);
    } else if (e.isFile() && e.name.endsWith(".js")) {
      out.push(rel);
    }
  }
  return out;
}
function sources() {
  const all = walk("games", []).filter((f) => /^games\/[^/]+\/game\.js$/.test(f)).concat(walk("runtime", []));
  return all.filter((f) => !GENERATED.test(f)).sort();
}

const BINARY = /\.(png|jpg|jpeg|gif|mp3|wav|ogg|ttf|otf|woff2?|ico|zip|pdf|webp|mp4)$/i;
/* Every text file, for the dash pass: git's list where the tree is tracked,
   else a walk, so a download or a tree nobody has committed yet is still read. */
const SKIP_DIR = /^(node_modules|\.git|\.omc|firmware\/(build|build-[^/]+|managed_components|sdcard)|tools\/jsc\/test\/out)$/;
function walkAll(dir, out) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir ? dir + "/" + e.name : e.name;
    if (e.isDirectory()) { if (!SKIP_DIR.test(rel)) walkAll(rel, out); }
    else if (e.isFile()) out.push(rel);
  }
  return out;
}
function trackedText() {
  let listed = [];
  try { listed = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().split("\0").filter(Boolean); }
  catch (e) { listed = []; }
  if (!listed.length) listed = walkAll("", []);
  return listed.filter((f) => !BINARY.test(f));
}

/* ---------- the three passes ---------- */
const findings = [];
function report(file, line, pass, what) { findings.push({ file, line, pass, what }); }

function scanSource(file, src, into) {
  const code = blank(src).split("\n");
  for (let i = 0; i < code.length; i++) {
    const ln = code[i];
    if (!ln.trim()) continue;
    for (const b of BANNED) if (b.re.test(ln)) into.push({ file: file, line: i + 1, pass: 1, what: b.what });
    const f = FLOAT.exec(ln);
    if (f) into.push({ file: file, line: i + 1, pass: 1, what: "float literal " + f[0].trim() + ": gameplay is 24.8 integers" });
    /* Anything left after blanking is a divide. Cartridges do not divide. */
    const slash = ln.indexOf("/");
    if (slash >= 0) into.push({ file: file, line: i + 1, pass: 2, what: "bare / at column " + (slash + 1) + ": divide with con.fx.div or a shift" });
  }
}

function passOneAndTwo() {
  for (const file of sources()) {
    if (EXEMPT.indexOf(file) >= 0) continue;
    scanSource(file, fs.readFileSync(path.join(ROOT, file), "utf8"), findings);
  }
}

const EM = "\u2014", EN = "\u2013";
function passThree() {
  const files = trackedText();
  for (const file of files) {
    let src;
    try { src = fs.readFileSync(path.join(ROOT, file), "utf8"); }
    catch (e) { continue; }
    if (src.indexOf("\u0000") >= 0) continue;                 // a built program, not text
    if (src.indexOf(EM) < 0 && src.indexOf(EN) < 0) continue;
    const lines = src.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].indexOf(EM) >= 0) report(file, i + 1, 3, "em dash: use a hyphen or rephrase");
      if (lines[i].indexOf(EN) >= 0) report(file, i + 1, 3, "en dash: use a hyphen or rephrase");
    }
  }
}

/* ---------- self test ----------
   The lint is only worth running if it bites, so it can prove that it does.
   Fixtures rather than scratch files in the tree, because the tree belongs to
   other people while this is running. */
function selfTest() {
  const cases = [
    ["Math.random() is caught", "var r = Math.random();", 1, /Math\.random/],
    ["a bare divide is caught", "var half = x / 2;", 1, /bare \//],
    ["a shift is not a divide", "var half = x >> 1;", 0, null],
    ["con.fx.div is not a divide", "var q = con.fx.div(a, b);", 0, null],
    ["a float literal is caught", "var k = 0.75;", 1, /float literal/],
    ["a leading dot float is caught", "var k = .5;", 1, /float literal/],
    ["an integer is not a float", "var k = 256;", 0, null],
    ["a comment divide is ignored", "// half is x / 2 in the old build", 0, null],
    ["a block comment divide is ignored", "/* see games/my-game/src */ var a = 1;", 0, null],
    ["a path in a string is ignored", 'var s = "games/my-game/audio/race.mp3";', 0, null],
    ["a regex literal is ignored", "var ok = /dev/.test(s);", 0, null],
    ["document is caught", "document.title = s;", 1, /document/],
    ["window is caught", "window.foo = 1;", 1, /window/],
    ["ctx is caught", "ctx.fillRect(0, 0, 1, 1);", 1, /ctx/],
    ["setTimeout is caught", "setTimeout(f, 10);", 1, /setTimeout/],
    ["new Audio is caught", "var a = new Audio(src);", 1, /new Audio/],
    ["localStorage is caught", "localStorage.setItem(k, v);", 1, /localStorage/],
    ["fetch is caught", "fetch(url);", 1, /fetch/],
    ["Date is caught", "var t = Date.now();", 1, /Date/],
    ["Math.sin is caught", "var s = Math.sin(a);", 1, /con\.fx/],
    ["con.fx.sin is fine", "var s = con.fx.sin(a);", 0, null],
    ["an integer tick count is fine", "if (con.tick > 600) end();", 0, null]
  ];
  let bad = 0, n = 0;
  for (const [name, src, want, match] of cases) {
    const got = [];
    scanSource("fixture.js", src, got);
    n++;
    if (got.length !== want || (match && !match.test(got[0].what))) {
      bad++;
      console.error("self test FAILED: " + name + " -> " + got.length + " finding(s) " + JSON.stringify(got.map((f) => f.what)));
    }
  }
  /* The exemption must be real: the shim is in the glob and is skipped. */
  const listed = sources();
  for (const e of EXEMPT) {
    n++;
    if (listed.indexOf(e) < 0) { bad++; console.error("self test FAILED: " + e + " is exempted but the glob never reaches it"); }
  }
  /* The dash pass needs the file list, and a missing git is a failure not a pass. */
  n++;
  if (!trackedText()) { bad++; console.error("self test FAILED: the tracked file list is empty"); }
  if (bad) { console.error("portlint self test FAILED: " + bad + " of " + n); process.exit(1); }
  console.log("portlint self test ok: " + n + " checks");
  process.exit(0);
}
if (process.argv.indexOf("--self-test") >= 0) selfTest();

/* ---------- run ---------- */
passOneAndTwo();
passThree();

const advisory = findings.filter((f) => ADVISORY.indexOf(f.file) >= 0);
const fatal = findings.filter((f) => ADVISORY.indexOf(f.file) < 0);

for (const f of fatal) console.error(f.file + ":" + f.line + ": [pass " + f.pass + "] " + f.what);

if (advisory.length) {
  const byFile = {};
  for (const f of advisory) byFile[f.file] = (byFile[f.file] || 0) + 1;
  const parts = Object.keys(byFile).sort().map((k) => k + " " + byFile[k]);
  console.log("portlint advisory (listed in ADVISORY, reported but not fatal): " + parts.join(", "));
  if (VERBOSE) for (const f of advisory) console.log("  " + f.file + ":" + f.line + ": [pass " + f.pass + "] " + f.what);
  else console.log("  run with --verbose to list them");
}

if (fatal.length) {
  console.error("portlint FAILED: " + fatal.length + " finding" + (fatal.length === 1 ? "" : "s"));
  process.exit(1);
}
console.log("portlint ok: " + sources().length + " source files, " + EXEMPT.length + " exemption (" + EXEMPT.join(", ") + ")");
