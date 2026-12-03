#!/usr/bin/env node
/* Checks tools/mcp.js the way a client uses it: over stdio, one JSON-RPC
   message per line. It runs in a copy of the repository, so the tape tool can
   write a tape without touching the real one. Run by npm test.

     node tools/mcp-check.js */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const copy = fs.mkdtempSync(path.join(os.tmpdir(), "hocus-mcp-"));
process.on("exit", () => fs.rmSync(copy, { recursive: true, force: true }));
// The files git knows, as they are now, and this tool; node_modules is shared, not copied.
const listed = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
for (const rel of listed) {
  if (!fs.existsSync(path.join(ROOT, rel))) continue;
  fs.mkdirSync(path.dirname(path.join(copy, rel)), { recursive: true });
  fs.copyFileSync(path.join(ROOT, rel), path.join(copy, rel));
}
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(copy, "node_modules"));

const server = spawn(process.execPath, [path.join(copy, "tools", "mcp.js")], { cwd: copy, stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map(), stray = [];
let buffer = "";
server.stdout.on("data", (d) => {
  buffer += d;
  for (let at; (at = buffer.indexOf("\n")) >= 0;) {
    const line = buffer.slice(0, at);
    buffer = buffer.slice(at + 1);
    let m;
    try { m = JSON.parse(line); } catch (e) { stray.push(line); continue; }
    if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else stray.push(line);
  }
});
let next = 1;
function ask(method, params) {
  const id = next++;
  return new Promise((resolve) => { waiting.set(id, resolve); server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: id, method: method, params: params }) + "\n"); });
}
const call = (name, args) => ask("tools/call", { name: name, arguments: args }).then((m) => { assert(m.result, name + ": a result, not a protocol error"); return m.result; });
const said = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

(async () => {
  // The handshake, and a version it does not know.
  let m = await ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "mcp-check", version: "1" } });
  assert.strictEqual(m.result.protocolVersion, "2025-11-25");
  assert(m.result.capabilities.tools, "it offers tools");
  assert.strictEqual(m.result.serverInfo.name, "hocus-pocket-starter");
  m = await ask("initialize", { protocolVersion: "1999-01-01", capabilities: {}, clientInfo: { name: "mcp-check", version: "1" } });
  assert.strictEqual(m.result.protocolVersion, "2025-11-25", "an unknown version gets the latest it supports");
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  assert.deepStrictEqual((await ask("ping", {})).result, {});

  // The tools, and the errors that are the protocol's rather than a tool's.
  const tools = (await ask("tools/list", {})).result.tools;
  assert.deepStrictEqual(tools.map((t) => t.name), ["compile", "replay", "shot", "tape", "check"]);
  for (const t of tools) assert(t.description && t.inputSchema && t.inputSchema.type === "object", t.name + ": described, with a schema");
  assert.strictEqual((await ask("tools/call", { name: "fly", arguments: {} })).error.code, -32602, "an unknown tool");
  assert.strictEqual((await ask("server/discover", {})).error.code, -32601, "a 2026-07-28 probe finds a 2025-11-25 server");
  assert.strictEqual((await ask("tools/call", { name: "constructor", arguments: {} })).error.code, -32602, "a name every object has is not a tool");

  // A tools/call sent as a notification is not run: it could not be answered.
  const quietTape = path.join(copy, "games", "scarf-trick", "tape.json"), tapeBefore = fs.readFileSync(quietTape, "utf8");
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "tools/call", params: { name: "tape", arguments: { id: "scarf-trick", script: "wait:1" } } }) + "\n");
  await ask("ping", {});
  await new Promise((r) => setTimeout(r, 1500));
  assert.strictEqual(fs.readFileSync(quietTape, "utf8"), tapeBefore, "a tools/call notification left the tape alone");

  // A bad argument is the tool's error, in words the agent can act on.
  let r = await call("compile", { id: "../../etc" });
  assert(r.isError && /id is not allowed/.test(said(r)), "a path as an id");
  r = await call("shot", { id: "no-such-game" });
  assert(r.isError && /no game with the id/.test(said(r)));
  r = await call("tape", { id: "scarf-trick", script: "wait:10", bot: true });
  assert(r.isError && /not both/.test(said(r)));
  r = await call("tape", { id: "scarf-trick", script: "wait:10; rm -rf /" });
  assert(r.isError && /script is not allowed/.test(said(r)));
  r = await call("tape", { id: "scarf-trick", script: "" });
  assert(r.isError && /script is not allowed/.test(said(r)), "an empty script");
  r = await call("replay", JSON.parse('{"id": "scarf-trick", "__proto__": true}'));
  assert(r.isError && /unknown argument: __proto__/.test(said(r)), "__proto__ as an argument");
  r = await call("replay", { id: "scarf-trick", constructor: true });
  assert(r.isError && /unknown argument: constructor/.test(said(r)), "constructor as an argument");

  // Each tool does its work.
  r = await call("compile", { id: "curtain-call" });
  assert(!r.isError, "compile: " + said(r));
  r = await call("replay", { id: "scarf-trick" });
  assert(!r.isError, "replay: " + said(r));
  r = await call("shot", { id: "scarf-trick", ticks: [0, 120] });
  const images = r.content.filter((c) => c.type === "image");
  assert.strictEqual(images.length, 2, "two pictures");
  for (const im of images) {
    assert.strictEqual(im.mimeType, "image/png");
    assert(Buffer.from(im.data, "base64").subarray(1, 4).toString() === "PNG", "a PNG");
  }
  r = await call("shot", { id: "curtain-call", cover: true });
  assert.strictEqual(r.content.filter((c) => c.type === "image").length, 1, "the menu card");
  const tapeFile = path.join(copy, "games", "curtain-call", "tape.json");
  const before = fs.readFileSync(tapeFile, "utf8");
  r = await call("tape", { id: "curtain-call", script: "wait:60 start right:30 a", ticks: 900 });
  assert(!r.isError, "tape: " + said(r));
  assert.notStrictEqual(fs.readFileSync(tapeFile, "utf8"), before, "the tape was written, in the copy");
  r = await call("replay", { id: "curtain-call" });
  assert(r.isError, "a new tape no longer matches the old golden record");
  r = await call("replay", { id: "curtain-call", write: true });
  assert(!r.isError, "replay write: " + said(r));
  r = await call("check", {});
  assert(!r.isError, "check: " + said(r).slice(-2000));

  assert.deepStrictEqual(stray, [], "nothing but answers on stdout");
  server.stdin.end();
  console.log("mcp-check: handshake, five tools, protocol and tool errors, a tape written and blessed in a copy, and the checks, all over stdio");
  process.exit(0);
})().catch((e) => { console.error("mcp-check: " + (e && e.stack || e)); server.kill(); process.exit(1); });
