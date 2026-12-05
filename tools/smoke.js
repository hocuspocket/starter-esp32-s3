#!/usr/bin/env node
/* The web shell in a real browser.

     node tools/smoke.js          exit 1 on a failure; writes tools/smoke-*.png

   Opens index.html from file:// with ?dev and checks:
   - nothing on the page throws or logs an error, and every resource, including
     its typefaces, comes from this repository. Any outside request fails;
   - the pad: four face buttons in the console's diamond, and D reaching the
     shell from the keyboard and from the on-screen button;
   - every cartridge on the menu: it launches, the status line shows its title,
     its ticks advance, the face buttons it does not label are dimmed, no
     <audio> element enters the document, Escape returns to the menu, and it
     launches a second time;
   - every cartridge with a tape (games/<id>/tape.json): replayed in the page, its
     state and pixel rolls are the golden's, the same golden tools/replay.js
     holds the JavaScript under node and the C to.
   Needs: npm install, then npx playwright install chromium */
"use strict";
const fs = require("fs");
const path = require("path");
const { fileURLToPath } = require("url");
const { chromium } = require("playwright");
const SG = require("./sim-common.js");

const ROOT = path.resolve(__dirname, "..");
const PAGE = "file://" + path.join(ROOT, "index.html");
function localResource(url) {
  if (!url.startsWith("file://")) return false;
  const rel = path.relative(ROOT, fileURLToPath(url));
  return rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

/* What each cartridge registers, read under node, so the page can be held to it. */
const CARTS = require("./carts.js").all().map((cfg) => {
  const inst = SG.boot({ scripts: cfg.assets.concat([cfg.source]), base: path.dirname(cfg.source) + "/", name: cfg.id }, {}, { text: true });
  return { id: cfg.id, title: String(inst.def.title), buttons: inst.def.buttons || {}, tape: cfg.tape, golden: cfg.golden };
});

(async () => {
  const errs = [];
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });

  /* A page with nothing stored, the network stopped and every error collected. */
  async function open(query, init) {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 950 }, deviceScaleFactor: 2, serviceWorkers: "block" });
    ctx.on("request", (request) => {
      if (!localResource(request.url())) errs.push("outside request: " + request.url());
    });
    await ctx.route("**/*", (route) => localResource(route.request().url()) ? route.continue() : route.abort());
    await ctx.routeWebSocket("**/*", (socket) => {
      errs.push("outside request: " + socket.url());
      socket.close();
    });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push("PAGE: " + e.message));
    p.on("console", (m) => {
      if (m.type() !== "error") return;
      errs.push("CONSOLE: " + m.text());
    });
    if (init) await p.addInitScript(init.fn, init.arg);
    await p.goto(PAGE + "?dev" + (query ? "&" + query : ""));
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(2600);                                          // the boot screen
    return { ctx: ctx, p: p };
  }
  const status = (p) => p.evaluate(() => document.getElementById("padState").textContent);
  const tick = (p) => p.evaluate(() => window.__HOCUS_TICK || 0);
  const audio = (p) => p.evaluate(() => document.querySelectorAll("audio").length);
  const menu = (p) => p.evaluate(() => Array.prototype.map.call(document.querySelectorAll(".cart[data-slot]"), (el) => ({
    slot: parseInt(el.getAttribute("data-slot"), 10), title: el.querySelector(".ctitle").textContent
  })));
  async function launch(p, cart) {
    await p.locator('.cart[data-slot="' + cart.slot + '"]').click();
    let s = "";
    for (let i = 0; i < 60 && s !== cart.title; i++) { await p.waitForTimeout(250); s = await status(p); }
    if (s !== cart.title) errs.push("slot " + (cart.slot + 1) + ": the status line says " + JSON.stringify(s) + " after launching " + cart.title);
    return s === cart.title;
  }

  /* ---------- the menu and the pad ---------- */
  const { ctx, p } = await open("");
  const screen = await p.$("#screen");
  await screen.screenshot({ path: path.join(__dirname, "smoke-menu.png") });
  if (await audio(p)) errs.push("an <audio> element is in the document on the menu");
  const pad = await p.evaluate(() => {
    const c = (k) => { const r = document.querySelector(".rbtn." + k).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
    return { a: c("a"), b: c("b"), c: c("c"), d: c("d"), n: document.querySelectorAll(".rbtn").length };
  });
  const near = (x, y) => Math.abs(x - y) <= 1;
  if (pad.n !== 4) errs.push("the pad has " + pad.n + " face buttons, not 4");
  if (!(near(pad.d.x, pad.a.x) && pad.d.y < pad.c.y && pad.c.y < pad.a.y)) errs.push("D is not straight above A with C between them: " + JSON.stringify(pad));
  if (!(near(pad.b.y, pad.c.y) && pad.c.x < pad.a.x && pad.a.x < pad.b.x)) errs.push("C and B are not level either side of A: " + JSON.stringify(pad));
  await p.locator(".console").screenshot({ path: path.join(__dirname, "smoke-pad.png") });
  const heldD = () => p.evaluate(() => (window.__HOCUS_INPUT ? window.__HOCUS_INPUT.held.d : null));
  for (const k of ["Semicolon", "KeyV"]) {
    await p.keyboard.down(k); await p.waitForTimeout(50);
    const on = await heldD();
    await p.keyboard.up(k); await p.waitForTimeout(50);
    const off = await heldD();
    if (on !== true || off !== false) errs.push(k + " should hold D while down and release it on up (down " + on + ", up " + off + ")");
  }
  await p.locator(".rbtn.d").scrollIntoViewIfNeeded();
  const dAt = await p.evaluate(() => { const r = document.querySelector(".rbtn.d").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(dAt.x, dAt.y); await p.mouse.down(); await p.waitForTimeout(50);
  const padOn = await heldD();
  await p.mouse.up(); await p.waitForTimeout(50);
  if (padOn !== true || (await heldD()) !== false) errs.push("the on-screen D button should hold D while pressed (" + padOn + ")");
  await p.evaluate(() => window.scrollTo(0, 0));

  /* ---------- every cartridge on the menu ---------- */
  const carts = await menu(p);
  if (!carts.length) errs.push("the menu lists no cartridge");
  for (const known of CARTS) if (!carts.some((c) => c.title === known.title)) errs.push(known.id + " is listed in hocus.json but is not on the menu");
  for (const cart of carts) {
    const known = CARTS.find((c) => c.title === cart.title);
    for (const round of [1, 2]) {
      if (!(await launch(p, cart))) break;
      await p.keyboard.press("Enter");                                     // Start: most cartridges open on a title card
      // The status line names the game a moment before its tick counter starts again from 0, so a
      // count that goes backwards is the game starting: count from there.
      let from = await tick(p), now = from;
      const deadline = Date.now() + 15000;
      while (now < from + 180 && Date.now() < deadline) { await p.waitForTimeout(200); now = await tick(p); if (now < from) from = 0; }
      if (now < from + 180) errs.push(cart.title + " ran " + (now - from) + " ticks in 15 seconds, wanted 180");
      if (await audio(p)) errs.push("an <audio> element is in the document while " + cart.title + " runs");
      if (known) {
        const lit = await p.evaluate(() => ["a", "b", "c", "d"].map((k) => !document.querySelector(".rbtn." + k).classList.contains("dim")));
        ["a", "b", "c", "d"].forEach((k, i) => {
          if (lit[i] !== !!known.buttons[k]) errs.push(cart.title + ": button " + k.toUpperCase() + " is " + (lit[i] ? "lit" : "dimmed") + " and the cartridge " + (known.buttons[k] ? "labels it" : "does not label it"));
        });
      }
      if (round === 1) await screen.screenshot({ path: path.join(__dirname, "smoke-" + (known ? known.id : "slot" + (cart.slot + 1)) + ".png") });
      await p.keyboard.press("Escape"); await p.waitForTimeout(600);
      const home = await status(p);
      if (home === cart.title) errs.push(cart.title + " did not return to the menu on Escape");
      console.log("smoke: " + cart.title + ", launch " + round + ": " + (now - from) + " ticks, home says " + JSON.stringify(home));
    }
  }
  await ctx.close();

  /* ---------- the tapes, replayed in the page ---------- */
  for (const known of CARTS) {
    const tapeFile = path.join(ROOT, known.tape), goldFile = path.join(ROOT, known.golden);
    if (!fs.existsSync(tapeFile) || !fs.existsSync(goldFile)) { console.log("smoke: " + known.id + " has no tape and golden, so no page replay"); continue; }
    const T = JSON.parse(fs.readFileSync(tapeFile, "utf8")), G = JSON.parse(fs.readFileSync(goldFile, "utf8"));
    const r = await open(T.query || "", {
      fn: (cfg) => { window.__HOCUS_REPLAY = cfg; },
      arg: { on: true, ticks: T.tape, limit: T.ticks, batch: 64, sample: T.sample, drawEvery: T.drawEvery }
    });
    const cart = (await menu(r.p)).find((c) => c.title === known.title);
    if (!cart || !(await launch(r.p, cart))) { await r.ctx.close(); continue; }
    let out = null;
    for (const deadline = Date.now() + 120000; Date.now() < deadline;) {
      out = await r.p.evaluate(() => { const o = window.__HOCUS_REPLAY_OUT; return o ? { done: o.done, ticks: o.ticks, stateRoll: o.stateRoll, pixRoll: o.pixRoll, state: o.done ? o.state : null, pix: o.done ? o.pix : null } : null; });
      if (out && out.done) break;
      await r.p.waitForTimeout(250);
    }
    if (!out || !out.done) errs.push(known.id + ": the page replay did not finish (" + (out ? out.ticks : 0) + " of " + T.ticks + " ticks)");
    else {
      const first = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return i * T.sample; return a.length === b.length ? -1 : Math.min(a.length, b.length) * T.sample; };
      const st = first(G.state, out.state), px = first(G.pix, out.pix);
      const ok = st < 0 && px < 0 && out.stateRoll === G.stateRoll && out.pixRoll === G.pixRoll;
      if (!ok) errs.push(known.id + ": the page replay left the golden, state " + (st >= 0 ? "at tick " + st : "roll " + out.stateRoll + " for " + G.stateRoll) + ", pixels " + (px >= 0 ? "at tick " + px : "roll " + out.pixRoll + " for " + G.pixRoll));
      console.log("smoke: " + known.id + " replayed in the page over " + out.ticks + " ticks: " + (ok ? "ok" : "FAILED") + ", state roll " + out.stateRoll + ", pixel roll " + out.pixRoll);
    }
    await r.ctx.close();
  }

  await browser.close();
  if (errs.length) { console.error("smoke FAILED:\n  " + errs.join("\n  ")); process.exit(1); }
  console.log("smoke ok: " + carts.length + " cartridge(s) on the menu, " + CARTS.length + " held to what they register");
})().catch((e) => { console.error("smoke FAILED: " + (e && e.stack || e)); process.exit(1); });
