#!/usr/bin/env node
/* The verified build's parts, tested here without GitHub: the workflow rules
   (check-workflows.js), the console digest, prepare, fetching games through a
   stand-in REST API, the manifest, and build.yml's own attest check, run against
   a stand-in identity token service.

     node tools/verified-check.js        part of npm test */
"use strict";
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { check, optionsFor } = require("./check-workflows.js");
const { digest } = require("./verified/console-digest.js");
const { fetchGames, blobId } = require("./verified/fetch-games.js");
const { manifest } = require("./verified/manifest.js");

const ROOT = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hocus-verified-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const YML = fs.readFileSync(path.join(ROOT, ".github", "workflows", "build.yml"), "utf8");
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
const git = (cwd, ...args) => { const r = spawnSync("git", args, { cwd, encoding: "utf8" }); assert.strictEqual(r.status, 0, "git " + args.join(" ") + ": " + r.stderr); return r.stdout.trim(); };
function repo(name, files) {
  const dir = path.join(tmp, name);
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  git(dir, "init", "-q");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "t");
  return dir;
}

(async () => {
  // 1. The workflow rules: build.yml keeps them, and each kind of break is refused.
  assert.deepStrictEqual(check(YML), [], "build.yml keeps the rules");
  const step = (lines) => YML.replace("  attest:\n", "  extra:\n    runs-on: ubuntu-24.04\n    permissions: {}\n    steps:\n" + lines + "\n  attest:\n");
  for (const [what, text, pattern] of [
    ["actions/cache", step("      - uses: actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830"), /a cache action/],
    ["a cache input to setup-node", step("      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\n        with:\n          cache: npm"), /a cache setting: cache/],
    ["restore-keys", step("      - uses: some/action@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\n        with:\n          restore-keys: x"), /a cache setting: restore-keys/],
    ["an action at a tag", step("      - uses: actions/checkout@v7"), /not pinned to a full commit/],
    ["an action at a short commit", step("      - uses: actions/checkout@3d3c42e"), /not pinned to a full commit/],
    ["a docker action by tag", step("      - uses: docker://alpine:3"), /container not pinned to a digest/],
    ["a container by tag", YML.replace(/container: espressif\/idf:v6\.0\.2@sha256:[0-9a-f]+/, "container: espressif/idf:v6.0.2"), /container not pinned to a digest/],
    ["no top-level permissions", YML.replace(/^permissions: \{\}\n/m, ""), /permissions: \{\} is not at the top/],
    ["broad top-level permissions", YML.replace(/^permissions: \{\}\n/m, "permissions: write-all\n"), /permissions: \{\} is not at the top/],
    ["a job without permissions", YML.replace("  replay:\n    needs: prepare\n    runs-on: ubuntu-24.04\n    permissions: {}\n", "  replay:\n    needs: prepare\n    runs-on: ubuntu-24.04\n"), /the job replay does not name its permissions/],
    ["${{ }} in a run script", YML.replace('node tools/verified/prepare.js --fork ../fork --games "$GAMES"', "node tools/verified/prepare.js --fork ../fork --games ${{ inputs.games }}"), /inside a run script/],
    ["${{ }} in a one-line run", step("      - run: echo ${{ github.event.issue.title }}"), /inside a run script/],
    ["pull_request_target", YML.replace("on:\n", "on:\n  pull_request_target:\n"), /pull_request_target/],
    ["flow style with an unpinned, cached action", step("      - { uses: actions/setup-node@v4, with: { cache: npm } }"), /flow style/],
    ["a quoted uses key", step("      - \"uses\": actions/setup-node@v4\n        \"with\":\n          \"cache\": npm"), /a quoted key/],
    ["a flow-style with on a pinned action", step("      - uses: some/action@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\n        with: { cache: npm }"), /flow style/],
    ["a quoted multi-line run script", step("      - run: \"echo one\n          ${{ github.event.issue.title }}\""), /a quoted run script|inside a run script/],
    ["${{ }} on the next line of a plain run", step("      - run: echo one\n          ${{ github.event.issue.title }}"), /inside a run script/],
    ["a local action", step("      - uses: ./fork/evil"), /a local action/],
    ["setup-node with its default cache", step("      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\n        with:\n          node-version: 22"), /setup-node without package-manager-cache: false/],
    ["setup-node with its cache on", step("      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\n        with:\n          package-manager-cache: true"), /a cache setting: package-manager-cache/],
    ["an explicit key hiding a run script", step("      - name: x\n        ? run\n        : echo ${{ github.head_ref }}"), /an explicit key/],
    ["an explicit key hiding an unpinned action", step("      - ? uses\n        : actions/checkout@main"), /an explicit key/],
    ["a cache input in capitals", step("      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\n        with:\n          package-manager-cache: false\n          Cache: npm"), /a cache setting: cache/],
    ["an action that caches by default", step("      - uses: actions/setup-go@4dc6199c7b1a012772edbd06daecab0f50c9053c"), /not on the list/],
    ["an action that runs a script it is given", step("      - uses: actions/github-script@ed597411d8f924073f98dfc5c65a23a2325f34cd\n        with:\n          script: console.log(1)"), /not on the list/],
    ["a YAML tag", step("      - run: !!str echo"), /a YAML tag/],
    ["a second document", YML + "---\non: push\n", /a second YAML document/],
    ["a YAML anchor", YML.replace("    permissions: {}\n    outputs:\n      artifact-id: ${{ steps.upload.outputs.artifact-id }}", "    permissions: &none {}\n    outputs:\n      artifact-id: ${{ steps.upload.outputs.artifact-id }}"), /anchor, alias or merge key/]
  ]) {
    const problems = check(text);
    assert(problems.some((p) => pattern.test(p)), what + ": " + JSON.stringify(problems));
  }
  // An expression with ! or [bot] in it is not a tag or a flow list, and a block of text hides no key.
  for (const lines of ["      - if: always() && !cancelled()\n        run: echo ok", "      - if: >-\n          github.actor == 'dependabot[bot]' && !cancelled()\n        run: echo ok"]) {
    assert.deepStrictEqual(check(step(lines)), [], lines);
  }
  assert(check(step("      - name: >-\n          a name\n        uses: actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830")).some((p) => /a cache action/.test(p)), "a key after a block of text is read");
  assert(check(step("      - uses: >-\n          actions/cache@v4")).some((p) => /not pinned/.test(p)), "uses as a block of text");
  // build.yml keeps the narrow list; the other workflows may also deploy Pages, release and read Dependabot's metadata.
  const pages = step("      - uses: actions/deploy-pages@cd2ce8fcbc39b97be8ca5fce6e763baed58fa128");
  assert(check(pages, optionsFor("build.yml")).some((p) => /not on the list/.test(p)), "Pages in build.yml");
  assert.deepStrictEqual(check(pages, optionsFor("pages.yml")), [], "Pages elsewhere");
  // Only publish.yml may call the publisher at a release tag, and only the publisher, and only at v<n>.
  const caller = (u) => step("      - uses: " + u);
  assert(check(caller("hocuspocket/starter-esp32-s3/.github/workflows/pages.yml@v0"), optionsFor("test.yml")).some((p) => /not pinned/.test(p)), "the tag outside publish.yml");
  for (const tag of ["v0", "v0.2.0"]) assert.deepStrictEqual(check(caller("hocuspocket/starter-esp32-s3/.github/workflows/pages.yml@" + tag), optionsFor("publish.yml")), [], "the fork's caller at " + tag);
  for (const u of ["hocuspocket/starter-esp32-s3/.github/workflows/pages.yml@main", "hocuspocket/starter-esp32-s3/.github/workflows/pages.yml@v0.2.0-x", "hocuspocket/starter-esp32-s3/.github/workflows/build.yml@v0", "someone/starter-esp32-s3/.github/workflows/pages.yml@v0"]) {
    assert(check(caller(u), optionsFor("publish.yml")).some((p) => /not pinned/.test(p)), u);
  }

  // 2. The console digest: the same twice; changed by a console file, tracked or new; not by the games or their C.
  const con = repo("console", { "firmware/console/console.c": "int x;\n", "games/a/game.js": "1", "firmware/cartridges/cart_list.h": "", ".gitignore": "firmware/build-*/\n" });
  const d0 = digest(con);
  assert.strictEqual(digest(con), d0);
  fs.writeFileSync(path.join(con, "games/a/game.js"), "2");
  fs.writeFileSync(path.join(con, "firmware/cartridges/cart_list.h"), "changed");
  fs.mkdirSync(path.join(con, "firmware/build-x"));
  fs.writeFileSync(path.join(con, "firmware/build-x/out.bin"), "x");
  assert.strictEqual(digest(con), d0, "games, their C and ignored build output are not the console");
  fs.writeFileSync(path.join(con, "firmware/console/extra.h"), "#define X 1\n");
  const d1 = digest(con);
  assert.notStrictEqual(d1, d0, "a new console file changes the digest");
  fs.rmSync(path.join(con, "firmware/console/extra.h"));
  fs.writeFileSync(path.join(con, "firmware/console/console.c"), "int y;\n");
  assert.notStrictEqual(digest(con), d0, "a changed console file changes the digest");

  // 3. prepare, in a copy of this repository, with a fork that holds the sample game.
  const copy = require("./repo-copy.js")("hocus-verified-copy-");
  const fork = path.join(tmp, "fork");
  fs.cpSync(path.join(ROOT, "games", "scarf-trick"), path.join(fork, "games", "scarf-trick"), { recursive: true });
  const prep = (games) => spawnSync(process.execPath, [path.join(copy, "tools", "verified", "prepare.js"), "--fork", fork, "--games", games, "--out", path.join(tmp, "data")], { encoding: "utf8" });
  let r = prep("scarf-trick");
  assert.strictEqual(r.status, 0, r.stderr);
  const data = fs.readFileSync(path.join(tmp, "data", "scarf-trick.json"), "utf8");
  assert.strictEqual(data, spawnSync(process.execPath, ["tools/jsc/data.js", "scarf-trick", "--strict-settings"], { cwd: ROOT, encoding: "utf8" }).stdout, "prepare writes the strict game data");
  r = prep("../x");
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /is not a game id/);
  fs.rmSync(path.join(fork, "games", "scarf-trick", "game.js"));
  fs.symlinkSync("/etc/hostname", path.join(fork, "games", "scarf-trick", "game.js"));
  r = prep("scarf-trick");
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /game.js in the fork is not a plain file/);

  // 4. fetch-games against a stand-in REST API that serves this repository's own blobs.
  const blobs = new Map(), tree = [];
  for (const f of ["game.js", "cart.json"]) {
    const p = "games/scarf-trick/" + f, bytes = fs.readFileSync(path.join(ROOT, p)), id = blobId(bytes, "sha256");
    assert.strictEqual(id, git(ROOT, "ls-files", "-s", p).split(/\s+/)[1], p + ": the blob id is git's");
    blobs.set(id, bytes);
    tree.push({ path: p, mode: "100644", type: "blob", sha: id, size: bytes.length });
  }
  let served = { tree: tree, truncated: false }, tamper = null;
  const COMMIT = "a".repeat(64);
  const api = http.createServer((req, res) => {
    if (req.headers.authorization !== "Bearer tok") { res.writeHead(401); return res.end(); }
    const t = new RegExp("^/repos/me/fork/git/trees/" + COMMIT + "\\?recursive=1$").exec(req.url);
    const b = /^\/repos\/me\/fork\/git\/blobs\/([0-9a-f]+)$/.exec(req.url);
    res.setHeader("content-type", "application/json");
    if (t) return res.end(JSON.stringify(served));
    if (b && blobs.has(b[1])) return res.end(JSON.stringify({ encoding: "base64", content: (tamper && tamper(blobs.get(b[1])) || blobs.get(b[1])).toString("base64") }));
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => api.listen(0, "127.0.0.1", ok));
  const at = "http://127.0.0.1:" + api.address().port;
  const into = path.join(tmp, "fetched");
  const fetchIt = (ids, extra) => fetchGames(Object.assign({ api: at, repo: "me/fork", sha: COMMIT, token: "tok", ids: ids, root: into }, extra || {}));
  const record = await fetchIt(["scarf-trick"]);
  assert.deepStrictEqual(record, { "scarf-trick": { "game.js": tree[0].sha, "cart.json": tree[1].sha } });
  assert(fs.readFileSync(path.join(into, "games/scarf-trick/game.js")).equals(blobs.get(tree[0].sha)));
  tamper = (bytes) => Buffer.concat([bytes, Buffer.from("\n// extra")]);
  await assert.rejects(fetchIt(["scarf-trick"]), /the bytes GitHub sent are not blob/);
  tamper = null;
  served = { tree: tree, truncated: true };
  await assert.rejects(fetchIt(["scarf-trick"]), /too large to read in one request/);
  served = { tree: tree.map((e) => Object.assign({}, e, { mode: "120000" })), truncated: false };
  await assert.rejects(fetchIt(["scarf-trick"]), /is not a plain file/);
  served = { tree: tree, truncated: false };
  await assert.rejects(fetchIt(["curtain-call"]), /games\/curtain-call\/game.js is not a plain file/);
  await assert.rejects(fetchIt(["../x"]), /is not a game id/);
  await assert.rejects(fetchIt(["scarf-trick"], { sha: "HEAD" }), /not a commit/);
  await assert.rejects(fetchIt(["scarf-trick"], { token: "wrong" }), /GitHub said 401/);
  api.close();

  // 5. The manifest: written when the console did not change, refused when it did.
  const built = repo("built", { "firmware/console/console.c": "int x;\n", "firmware/cartridges/cart_list.h": "h", "firmware/cartridges/cart_list.cmake": "c" });
  fs.mkdirSync(path.join(tmp, "d"));
  fs.writeFileSync(path.join(tmp, "d", "scarf-trick.json"), data);
  fs.writeFileSync(path.join(tmp, "image.bin"), "image");
  const opts = { root: built, repo: "me/fork", sha: COMMIT, board: "es3n28p", ids: ["scarf-trick"], data: path.join(tmp, "d"), blobs: record, before: digest(built), image: path.join(tmp, "image.bin") };
  const m = manifest(opts);
  assert.strictEqual(m.starter, git(built, "rev-parse", "HEAD"));
  assert.deepStrictEqual(m.games, [{ id: "scarf-trick", "game.js": tree[0].sha, "cart.json": tree[1].sha, data: sha256(data) }]);
  assert.deepStrictEqual(m.image, { file: "image.bin", sha256: sha256("image") });
  assert.strictEqual(m.cartList["cart_list.h"], sha256("h"));
  fs.writeFileSync(path.join(built, "firmware/console/console.c"), "int evil;\n");
  assert.throws(() => manifest(opts), /the console changed during the build/);

  // 6. build.yml's attest check, run as written, against a stand-in identity token service.
  const script = /node --input-type=module - <<'CHECK'\n([\s\S]*?)\n\s*CHECK\n/.exec(YML)[1].replace(/^ {10}/gm, "");
  let claims = {};
  const tokens = http.createServer((req, res) => {
    assert.strictEqual(req.headers.authorization, "bearer request-token");
    assert.match(req.url, /audience=hocuspocket-verified-build/);
    const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    res.end(JSON.stringify({ value: part({ alg: "RS256" }) + "." + part(claims) + ".sig" }));
  });
  await new Promise((ok) => tokens.listen(0, "127.0.0.1", ok));
  const work = path.join(tmp, "attest");
  fs.mkdirSync(path.join(work, "out"), { recursive: true });
  const STARTER = "b".repeat(64), image = Buffer.from("merged image");
  const attest = (build, img) => {
    fs.writeFileSync(path.join(work, "out", "build.json"), JSON.stringify(build));
    fs.writeFileSync(path.join(work, "out", "hocuspocket-merged.bin"), img || image);
    return new Promise((ok) => {
      const child = require("child_process").spawn(process.execPath, ["--input-type=module", "-"], { cwd: work, env: Object.assign({}, process.env, { STARTER: recorded, ACTIONS_ID_TOKEN_REQUEST_URL: "http://127.0.0.1:" + tokens.address().port + "/token?api-version=2.0", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token" }) });
      let out = "";
      child.stdout.on("data", (d) => { out += d; });
      child.stderr.on("data", (d) => { out += d; });
      child.on("close", (code) => ok({ code: code, out: out }));
      child.stdin.end(script);
    });
  };
  let recorded = STARTER;   // what the firmware job's head step recorded
  const good = { starter: STARTER, image: { file: "hocuspocket-merged.bin", sha256: sha256(image) } };
  claims = { job_workflow_sha: STARTER };
  r = await attest(good);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /attest: starter b{64}, image [0-9a-f]{64}/);
  claims = { job_workflow_sha: "c".repeat(64) };
  r = await attest(good);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /the firmware job checked out b{64}, and this workflow is c{64}/);
  // An impostor starter commit whose own tools write the release commit into build.json: the recorded checkout gives it away.
  claims = { job_workflow_sha: STARTER };
  recorded = "d".repeat(64);
  r = await attest(good);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /the firmware job checked out d{64}, and this workflow is b{64}/);
  recorded = STARTER;
  r = await attest(Object.assign({}, good, { starter: "d".repeat(64) }));
  assert.match(r.out, /build.json names starter d{64}, and the firmware job checked out b{64}/);
  claims = {};
  r = await attest(good);
  assert.match(r.out, /no job_workflow_sha/);
  claims = { job_workflow_sha: STARTER };
  r = await attest(good, Buffer.from("another image"));
  assert.match(r.out, /the image is not the one build.json names/);
  r = await attest(Object.assign({}, good, { image: { file: "other.bin", sha256: sha256(image) } }));
  assert.match(r.out, /the image is not the one build.json names/);
  tokens.close();

  console.log("verified-check: 29 workflow breaks refused; the console digest; prepare; fetch-games against a stand-in API (tampered, truncated, linked, missing, unauthorised); the manifest; build.yml's attest check against a stand-in token service, an impostor starter commit included");
})().catch((e) => { console.error(e); process.exit(1); });
