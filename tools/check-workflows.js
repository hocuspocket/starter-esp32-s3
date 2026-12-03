#!/usr/bin/env node
/* The rules every workflow in .github/workflows/ keeps, above all build.yml, the
   verified build (the catalogue's docs/verified-build.md):

     - no cache: no actions/cache, and no cache, cache-dependency-path or
       restore-keys input to any action, because a cache restored in one run can
       be written by another, by a fork's code;
     - every action pinned to a full commit, and every container to a digest;
     - permissions: {} at the top, and each job naming its own;
     - no ${{ }} inside a run script: a value reaches a script through env, so it
       cannot become part of the script's text;
     - no pull_request_target, and no YAML anchors, aliases or merge keys, which
       would let one line stand for another.

     node tools/check-workflows.js [file...]      part of npm test

   It reads the YAML as text, line by line, which is enough for these rules and
   needs no dependency. actionlint checks the rest (docs/BUILDING-FIRMWARE.md). */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const PINNED = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/[A-Za-z0-9_./-]+)?@([0-9a-f]{40}|[0-9a-f]{64})$/;

function check(text) {
  const problems = [];
  const lines = text.split(/\r?\n/);
  let run = -1;                     // the indent of the run: key whose block we are in, or -1
  let jobsIndent = -1, jobIndent = -1, job = null, jobHasPermissions = true;
  let topPermissions = false;
  const say = (n, what) => problems.push("line " + (n + 1) + ": " + what);
  const endJob = (n) => { if (job && !jobHasPermissions) say(n, "the job " + job + " does not name its permissions"); };
  lines.forEach((line, n) => {
    const indent = line.search(/\S/);
    if (indent < 0 || /^\s*#/.test(line)) return;
    if (run >= 0 && indent > run) {
      if (/\$\{\{/.test(line)) say(n, "${{ }} inside a run script; pass the value through env");
      return;
    }
    run = -1;
    const body = line.slice(indent).replace(/\s+#.*$/, "");
    const key = (/^(?:-\s+)?([A-Za-z0-9_-]+)\s*:/.exec(body) || [])[1];
    const value = body.replace(/^(?:-\s+)?[A-Za-z0-9_-]+\s*:\s*/, "");
    if (/(^|\s)[&*][A-Za-z0-9_-]+/.test(body.replace(/'[^']*'|"[^"]*"/g, "")) || /^<<\s*:/.test(body)) say(n, "a YAML anchor, alias or merge key");
    if (key === "run") { if (/^[|>]/.test(value)) run = indent + (body.startsWith("-") ? 2 : 0); else if (/\$\{\{/.test(value)) say(n, "${{ }} inside a run script; pass the value through env"); }
    if (key === "uses") {
      const u = value.replace(/^["']|["']$/g, "");
      if (/(^|\/)cache(@|\/|$)/.test(u)) say(n, "a cache action: " + u);
      else if (u.startsWith("docker://")) { if (!/@sha256:[0-9a-f]{64}$/.test(u)) say(n, "a container not pinned to a digest: " + u); }
      else if (!u.startsWith("./") && !PINNED.test(u)) say(n, "an action not pinned to a full commit: " + u);
    }
    if (key === "image" || key === "container") {
      if (value && !/^\{?\s*$/.test(value) && !/@sha256:[0-9a-f]{64}["']?$/.test(value)) say(n, "a container not pinned to a digest: " + value);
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
  endJob(lines.length - 1);
  if (!topPermissions) problems.unshift("permissions: {} is not at the top");
  return problems;
}

module.exports = { check };
if (require.main === module) {
  const dir = path.join(ROOT, ".github", "workflows");
  const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => path.join(dir, f));
  let bad = 0;
  for (const f of files) {
    const problems = check(fs.readFileSync(f, "utf8"));
    for (const p of problems) console.error(path.relative(ROOT, f) + ": " + p);
    bad += problems.length;
  }
  if (bad) process.exit(1);
  console.log("workflows ok: " + files.map((f) => path.relative(ROOT, f)).join(", ") + ": no cache, every action and container pinned, permissions named, no ${{ }} in a script");
}
