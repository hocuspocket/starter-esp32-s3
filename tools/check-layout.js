#!/usr/bin/env node
/* Holds this repository to the Hocus Pocket starter standard, version 1
   (docs/STANDARD.md): the same things in the same places in every starter and
   in every fork of one, so a person, an AI agent and the portal all know where
   to look.

     node tools/check-layout.js            what npm test runs
     node tools/check-layout.js --share    also what a repository needs before it is shared:
                                           LICENSE and NOTICE, and for each game a licence
                                           named in its cart.json, with the licence's text

   It reads; it changes nothing. */
"use strict";
const fs = require("fs");
const path = require("path");
const carts = require("./carts.js");
const SG = require("./sim-common.js");

const ROOT = carts.ROOT;
const SHARE = process.argv.indexOf("--share") >= 0;
const STANDARD = 1;
/* What a game shared in the open may carry, and where the text of each is kept (docs/STANDARD.md, Licences). */
const OPEN = ["MIT-0", "MIT", "Apache-2.0"];
const licenceText = (name, dir) => name === "Apache-2.0" ? "LICENSE" : name === "MIT" ? dir + "LICENSE" : "LICENSES/" + name + ".txt";
const errs = [];
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
const isDir = (rel) => has(rel) && fs.statSync(path.join(ROOT, rel)).isDirectory();
const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === "string" && s.trim() !== "");

/* 1. the fixed places */
const FILES = [
  ["README.md", "what this repository is, for people"],
  ["AGENTS.md", "the briefing an AI agent reads first"],
  ["CREDITS.md", "who and what made it, models included"],
  ["hocus.json", "what the repository holds, for tools and the portal"],
  ["index.html", "the page that plays the games in a browser"],
  ["package.json", "npm test, the one command that proves the repository"],
  ["spellbook/SPELLBOOK.md", "the whole machine in one file, for AI agents"],
  ["docs/STANDARD.md", "this standard"]
];
FILES.forEach(([f, what]) => { if (!has(f) || isDir(f)) errs.push("missing " + f + " (" + what + ")"); });
[["docs", "the documentation for people"], ["spellbook", "the documentation for AI agents"], ["games", "one folder per game"]]
  .forEach(([d, what]) => { if (!isDir(d)) errs.push("missing " + d + "/ (" + what + ")"); });
if (isDir("hardware") && !has("hardware/README.md")) errs.push("hardware/ needs a README.md that lists what is in it");
if (has("AGENTS.md") && fs.readFileSync(path.join(ROOT, "AGENTS.md"), "utf8").indexOf("spellbook/SPELLBOOK.md") < 0) errs.push("AGENTS.md does not point at spellbook/SPELLBOOK.md");

/* Community files belong to this repository's maintainers, not to every fork. */
const COMMUNITY = ["SECURITY.md", "CODE_OF_CONDUCT.md", "MAINTAINERS", "CONTRIBUTING.md",
  ".github/CODEOWNERS", ".github/pull_request_template.md"];
if (isDir(".github/ISSUE_TEMPLATE")) fs.readdirSync(path.join(ROOT, ".github/ISSUE_TEMPLATE"))
  .filter((f) => f.endsWith(".yml"))
  .forEach((f) => COMMUNITY.push(".github/ISSUE_TEMPLATE/" + f));
COMMUNITY.forEach((f) => { if (has(f) && isDir(f)) errs.push(f + " should be a file"); });

/* Automation is optional in a fork, but keeps the same paths when present. */
[".github/workflows", ".devcontainer"].forEach((d) => {
  if (has(d) && !isDir(d)) errs.push(d + "/ should be a directory");
});
[".github/dependabot.yml", ".devcontainer/devcontainer.json", ".devcontainer/.nvmrc"].forEach((f) => {
  if (has(f) && isDir(f)) errs.push(f + " should be a file");
});

/* 2. the manifest */
let m = null;
if (has("hocus.json")) {
  try { m = carts.manifest(); } catch (e) { errs.push("hocus.json is not JSON: " + e.message); }
}
let ids = [];
if (m) {
  if (m.standard !== STANDARD) errs.push("hocus.json: \"standard\" should be " + STANDARD);
  if (typeof m.platform !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.platform)) errs.push("hocus.json: \"platform\" should be a short name such as \"esp32-s3\"");
  if (!strings(m.boards) || !m.boards.length) errs.push("hocus.json: \"boards\" should list at least one board");
  if (!Number.isInteger(m.console_spec)) errs.push("hocus.json: \"console_spec\" should be the number of the console spec the games are written for");
  if (typeof m.console_digest !== "string" || !/^[a-f0-9]{64}$/.test(m.console_digest)) errs.push("hocus.json: console_digest should be a SHA-256; run node tools/console-digest.js --write");
  if (typeof m.starter_version !== "string") errs.push("hocus.json: \"starter_version\" should be the version of the starter this repository is, or was forked from");
  if (!strings(m.carts) || !m.carts.length) errs.push("hocus.json: \"carts\" should list at least one game");
  else ids = m.carts;
  if (new Set(ids).size !== ids.length) errs.push("hocus.json: a game is listed twice");
}

/* 3. the games: each one folder, and each folder on the list */
if (isDir("games")) {
  fs.readdirSync(path.join(ROOT, "games"), { withFileTypes: true }).filter((e) => e.isDirectory()).forEach((e) => {
    if (ids.indexOf(e.name) < 0) errs.push("games/" + e.name + "/ is not listed in hocus.json");
  });
}
ids.forEach((id) => {
  const dir = "games/" + id + "/";
  let cfg;
  try { cfg = carts.config(id); } catch (e) { errs.push(e.message); return; }
  ["assets.js", "game.js", "tape.json", "golden.json"].forEach((f) => { if (!has(dir + f)) errs.push("missing " + dir + f); });
  const c = cfg.cart;
  ["title", "tagline"].forEach((k) => { if (typeof c[k] !== "string" || !c[k].trim()) errs.push(dir + "cart.json: \"" + k + "\" is missing"); });
  if (!strings(c.by) || !c.by.length) errs.push(dir + "cart.json: \"by\" should name who made the game");
  if (!strings(c.made_with)) errs.push(dir + "cart.json: \"made_with\" should list the models and tools that made the game (an empty list means it was made by hand)");
  if (m && c.console_spec !== m.console_spec) errs.push(dir + "cart.json: \"console_spec\" should be " + m.console_spec + ", as in hocus.json");
  /* the game's licence is its owner's choice, so the key may be absent until the game is shared */
  if (c.licence !== undefined) errs.push(dir + "cart.json: the key is \"license\", spelled as in package.json");
  const named = typeof c.license === "string" && c.license.trim() !== "";
  if (c.license !== undefined && !named) errs.push(dir + "cart.json: \"license\" should be a licence's short name, such as \"MIT-0\"");
  if (SHARE && c.license === undefined && c.licence === undefined) errs.push(dir + "cart.json: \"license\" is needed before the game is shared, and the game's owner chooses it");
  if (SHARE && named) {
    if (OPEN.indexOf(c.license) < 0) errs.push(dir + "cart.json: \"license\" is " + JSON.stringify(c.license) + "; a game shared in the open carries MIT-0, MIT or Apache-2.0");
    else if (!has(licenceText(c.license, dir))) errs.push("missing " + licenceText(c.license, dir) + ", the text of the licence that " + dir + "cart.json names");
  }
  if (!has(dir + "assets.js") || !has(dir + "game.js")) return;
  /* what cart.json says is what the game registers: the portal reads the first without running the second */
  try {
    const inst = SG.boot({ scripts: cfg.assets.concat([cfg.source]), base: dir, name: id }, {}, { text: true });
    if (inst.def.id !== id) errs.push(dir + "game.js registers the id " + JSON.stringify(inst.def.id));
    ["title", "tagline"].forEach((k) => {
      if (typeof c[k] === "string" && String(inst.def[k]) !== c[k]) errs.push(dir + "cart.json: \"" + k + "\" is " + JSON.stringify(c[k]) + " and game.js registers " + JSON.stringify(String(inst.def[k])));
    });
  } catch (e) { errs.push(dir + "game.js does not start: " + e.message); }
});

/* 4. before sharing */
if (SHARE && !has("LICENSE")) errs.push("missing LICENSE: nobody may copy or change a repository that has none");
if (SHARE && !has("NOTICE")) errs.push("missing NOTICE: the licence asks that a copy of the console keeps it");

if (errs.length) {
  console.error("layout: " + errs.length + " thing" + (errs.length > 1 ? "s" : "") + " out of place (docs/STANDARD.md)");
  errs.forEach((e) => console.error("  " + e));
  process.exit(1);
}
console.log("layout ok: standard " + STANDARD + ", " + m.platform + ", " + ids.length + " game" + (ids.length > 1 ? "s" : "") + (SHARE ? ", ready to share" : "") +
  (!SHARE && !has("LICENSE") ? " (no LICENSE yet: not ready to share)" : ""));
