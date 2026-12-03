#!/usr/bin/env node
/* The rules every workflow in .github/workflows/ keeps, above all build.yml, the
   verified build (the catalogue's docs/verified-build.md):

     - no cache: no actions/cache, and no cache, cache-dependency-path or
       restore-keys input to any action, because a cache restored in one run can
       be written by another, by a fork's code;
     - every action pinned to a full commit, and every container to a digest,
       but in publish.yml, the caller each fork carries, which may name the
       organisation's publisher at a release tag (CALLER below);
     - permissions: {} at the top, and each job naming its own;
     - no ${{ }} inside a run script: a value reaches a script through env, so it
       cannot become part of the script's text;
     - only the actions on ALLOWED below in build.yml, and those or ELSEWHERE's
       in the other workflows; setup-node always with
       package-manager-cache: false, as it caches by default;
     - no local action (uses: ./...), which would come from whatever was checked out;
     - plain block style only: no flow style, quoted keys, quoted run scripts,
       tags, anchors, aliases, merge keys or second documents, so the reading
       here is the reading GitHub makes;
     - no pull_request_target.

     node tools/check-workflows.js [file...]      part of npm test

   It reads the YAML as text, line by line, which is enough for these rules and
   needs no dependency. actionlint checks the rest (docs/BUILDING-FIRMWARE.md). */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
/* The actions a workflow here may use: each one read, and none that runs a script it is given or caches by default but setup-node. */
const ALLOWED = ["actions/checkout", "actions/setup-node", "actions/upload-artifact", "actions/download-artifact", "actions/attest-build-provenance"];
/* And outside build.yml, the verified build, the releases, Pages and Dependabot need these. */
const ELSEWHERE = ["actions/upload-pages-artifact", "actions/deploy-pages", "googleapis/release-please-action", "dependabot/fetch-metadata"];
/* publish.yml is the caller every fork carries. It names the organisation's publisher at a release tag, as a
   fork cannot know a commit before the first release; releases are immutable (plan 1.3). Only there. */
const CALLER = /^hocuspocket\/starter-esp32-s3\/\.github\/workflows\/pages\.yml@v\d+(\.\d+){0,2}$/;
const PINNED = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/[A-Za-z0-9_./-]+)?@([0-9a-f]{40}|[0-9a-f]{64})$/;

function check(text, opts) {
  const allowed = (opts && opts.allowed) || ALLOWED;
  const caller = Boolean(opts && opts.caller);
  const problems = [];
  const lines = text.split(/\r?\n/);
  let run = -1;                     // the indent of the key whose text we are in (a run script or a | or > block), or -1
  let inScript = false;             // whether that text is a run script
  let jobsIndent = -1, jobIndent = -1, job = null, jobHasPermissions = true;
  let step = -1, setupNode = false, nodeCacheOff = false;   // the list item we are in, and its setup-node state
  let topPermissions = false;
  const say = (n, what) => problems.push("line " + (n + 1) + ": " + what);
  const endJob = (n) => { if (job && !jobHasPermissions) say(n, "the job " + job + " does not name its permissions"); };
  const endStep = (n) => { if (step >= 0 && setupNode && !nodeCacheOff) say(n, "setup-node without package-manager-cache: false"); step = -1; setupNode = nodeCacheOff = false; };
  lines.forEach((line, n) => {
    const indent = line.search(/\S/);
    if (indent < 0 || /^\s*#/.test(line)) return;
    // Whatever style a run script is written in, every deeper line belongs to it; so does every line of a | or > block.
    if (run >= 0 && indent > run) {
      if (inScript && /\$\{\{/.test(line)) say(n, "${{ }} inside a run script; pass the value through env");
      return;
    }
    run = -1;
    const body = line.slice(indent).replace(/\s+#.*$/, "");
    if (step >= 0 && (indent < step || (indent === step && body.startsWith("-")))) endStep(n);
    if (body.startsWith("- ") && step < 0) step = indent;
    // Only plain block style: one shape per meaning, so no line can stand for another.
    const bare = body.replace(/\$\{\{.*?\}\}/g, "");
    if (/[{}\[\]]/.test(bare) && !/^(?:-\s+)?permissions:\s*\{\}$/.test(body)) say(n, "flow style ({ } or [ ]); write it in block style");
    if (/^(?:-\s+)?["']/.test(body)) say(n, "a quoted key");
    if (/^(?:-\s+)?\?(\s|$)/.test(body)) say(n, "an explicit key (? key)");
    // A tag can only open a value (key: !tag, - !tag, or a line of its own); "a && !b" is an expression.
    if (/^(?:-\s+)?(?:[A-Za-z0-9_-]+\s*:\s+)?!{1,2}[A-Za-z<]/.test(bare)) say(n, "a YAML tag");
    if (indent === 0 && /^(---|\.\.\.)/.test(body)) say(n, "a second YAML document");
    // Input names are not case-sensitive in Actions, so neither is this.
    const key = ((/^(?:-\s+)?([A-Za-z0-9_-]+)\s*:/.exec(body) || [])[1] || "").toLowerCase() || undefined;
    const value = body.replace(/^(?:-\s+)?[A-Za-z0-9_-]+\s*:\s*/, "");
    if (/(^|\s)[&*][A-Za-z0-9_-]+/.test(body.replace(/'[^']*'|"[^"]*"/g, "")) || /^<<\s*:/.test(body)) say(n, "a YAML anchor, alias or merge key");
    if (key === "run") {
      if (/^["']/.test(value)) say(n, "a quoted run script; write it as a block (run: |)");
      if (/\$\{\{/.test(value)) say(n, "${{ }} inside a run script; pass the value through env");
      run = indent + (body.startsWith("-") ? 2 : 0);
      inScript = true;
    } else if (key && /^[|>][+-]?[1-9]?$/.test(value)) {
      run = indent + (body.startsWith("-") ? 2 : 0);
      inScript = false;
    }
    if (key === "uses") {
      const u = value.replace(/^["']|["']$/g, "");
      if (/(^|\/)cache(@|\/|$)/.test(u)) say(n, "a cache action: " + u);
      else if (u.startsWith("docker://")) { if (!/@sha256:[0-9a-f]{64}$/.test(u)) say(n, "a container not pinned to a digest: " + u); }
      else if (u.startsWith(".")) say(n, "a local action, which would come from whatever was checked out: " + u);
      else if (caller && CALLER.test(u)) { /* the fork's caller, at a release tag */ }
      else if (!PINNED.test(u)) say(n, "an action not pinned to a full commit: " + u);
      else if (!allowed.includes(u.split("@")[0])) say(n, "an action not on the list in tools/check-workflows.js: " + u.split("@")[0]);
      if (/^actions\/setup-node@/.test(u)) setupNode = true;
    }
    if (key === "package-manager-cache") { if (value === "false") nodeCacheOff = true; else say(n, "a cache setting: package-manager-cache"); }
    if (key === "image" || key === "container") {
      if (value && !/@sha256:[0-9a-f]{64}["']?$/.test(value)) say(n, "a container not pinned to a digest: " + value);
    }
    if (key === "cache" || key === "cache-dependency-path" || key === "restore-keys" || key === "lookup-only") say(n, "a cache setting: " + key);
    if (/actions\/cache\b/.test(body)) say(n, "actions/cache");
    if (key === "pull_request_target") say(n, "pull_request_target");
    if (indent === 0 && key === "permissions") topPermissions = /^\{\s*\}$/.test(value);
    if (indent === 0 && key === "jobs") { jobsIndent = 0; return; }
    if (indent === 0 && key !== "jobs") { endJob(n); job = null; jobsIndent = -1; }
    if (jobsIndent >= 0) {
      if (jobIndent < 0 && key) jobIndent = indent;
      if (indent === jobIndent && key) { endJob(n); job = key; jobHasPermissions = false; }
      else if (job && indent === jobIndent + 2 && key === "permissions") jobHasPermissions = true;
    }
  });
  endStep(lines.length - 1);
  endJob(lines.length - 1);
  if (!topPermissions) problems.unshift("permissions: {} is not at the top");
  return problems;
}

/* The rules for one file by name: build.yml keeps the narrow list of actions; publish.yml may call the publisher at a tag. */
function optionsFor(file) {
  const name = path.basename(file);
  return { allowed: name === "build.yml" ? ALLOWED : ALLOWED.concat(ELSEWHERE), caller: name === "publish.yml" };
}

module.exports = { check, optionsFor };
if (require.main === module) {
  const dir = path.join(ROOT, ".github", "workflows");
  const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => path.join(dir, f));
  let bad = 0;
  for (const f of files) {
    const problems = check(fs.readFileSync(f, "utf8"), optionsFor(f));
    for (const p of problems) console.error(path.relative(ROOT, f) + ": " + p);
    bad += problems.length;
  }
  if (bad) process.exit(1);
  console.log("workflows ok: " + files.map((f) => path.relative(ROOT, f)).join(", ") + ": no cache, every action and container pinned, permissions named, no ${{ }} in a script");
}
