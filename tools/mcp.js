#!/usr/bin/env node
/* The starter's tools as an MCP server, so an AI agent in any tool that speaks
   the Model Context Protocol can compile, replay, look at, record and check a
   game without a shell.

     claude mcp add hocus -- node tools/mcp.js               Claude Code, from the repository's folder
     codex mcp add hocus -- node /path/to/repo/tools/mcp.js  Codex

   It finds the repository from its own path, so it runs from any folder.

   Five tools, each the command a person would run (AGENTS.md):

     compile   npm run jsc -- <id>               the game's C, or where the compiler stops
     replay    node tools/replay.js <id>         the tape against the golden record, JavaScript and C
     shot      node tools/shot.js <id> [ticks]   pictures of the game, returned as images
     tape      node tools/tape.js <id> ...       record a tape from a script, or from the game's bot
     check     the repository's checks that need no browser

   It speaks MCP over stdio, version 2025-11-25: one JSON-RPC message per line
   in and out, nothing else on stdout, and its own log on stderr. Clients of
   version 2026-07-28 probe with server/discover, get "method not found", and
   talk to it as a 2025-11-25 server, as that version provides
   (https://modelcontextprotocol.io/specification/2025-11-25,
   https://modelcontextprotocol.io/specification/2026-07-28/changelog).
   No dependency. */
"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;            // the rule in tools/carts.js
const LIMIT = 20000;                                    // characters of a tool's output kept, from the end
const id = { type: "string", pattern: ID.source, description: "The game's id: its folder under games/" };

const TOOLS = [
  { name: "compile", title: "Compile a game to C",
    description: "Compile games/<id>/game.js to C for the console (npm run jsc -- <id>). Says where the compiler stops and why, with the line. Run it after every change to a game.",
    inputSchema: { type: "object", properties: { id: id }, required: ["id"], additionalProperties: false } },
  { name: "replay", title: "Replay a game's tape",
    description: "Play the game's tape and hold it to its golden record, in JavaScript and in C. With write: true, bless the current behaviour as the new golden record (node tools/replay.js <id> --write).",
    inputSchema: { type: "object", properties: { id: id, write: { type: "boolean", description: "Write the golden record instead of checking it" } }, required: ["id"], additionalProperties: false } },
  { name: "shot", title: "Look at a game",
    description: "Pictures of the game, played from its tape: five frames spread over it, or the frames at the ticks given, or the 46 by 40 menu card. Returned as PNG images. A test proves the game is the same everywhere; only a picture shows whether it is right.",
    inputSchema: { type: "object", properties: { id: id,
      ticks: { type: "array", items: { type: "integer", minimum: 0, maximum: 1000000 }, maxItems: 8, description: "Ticks of the tape to show; 60 ticks are a second" },
      cover: { type: "boolean", description: "The menu card instead of the game" } }, required: ["id"], additionalProperties: false },
    annotations: { readOnlyHint: true } },
  { name: "tape", title: "Record a tape",
    description: "Write games/<id>/tape.json from a script of button presses, such as \"wait:60 start right:40 a right+a:20\", or from the game's own player in games/<id>/bot.js. Then run replay with write: true to bless it.",
    inputSchema: { type: "object", properties: { id: id,
      script: { type: "string", pattern: "^ *[a-z][a-z0-9:+ ]*$", maxLength: 4000, description: "Steps separated by spaces: wait:N, button:N, button+button:N, or a button alone for a tap. Buttons: up down left right a b c d start select" },
      bot: { type: "boolean", description: "Use games/<id>/bot.js instead of a script" },
      ticks: { type: "integer", minimum: 1, maximum: 1000000 }, random: { type: "integer", minimum: 0, maximum: 2147483647 },
      repeat: { type: "integer", minimum: 1, maximum: 1000 } }, required: ["id"], additionalProperties: false } },
  { name: "check", title: "Check the repository",
    description: "The repository's checks that need no browser, in order, stopping at the first that fails: the layout, the cartridge lists, every game compiled strictly, every replay, and the Spellbook's sample game. npm test runs these and a browser test as well.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } }
];

/* Run one of the starter's commands; its output comes back as text, never on our stdout. */
function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const keep = (d) => { out = (out + d).slice(-LIMIT); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => { keep("\n(stopped after ten minutes)"); child.kill("SIGKILL"); }, 600000);
    child.on("close", (code) => { clearTimeout(timer); resolve({ ok: code === 0, out: out.trim() }); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ ok: false, out: e.message }); });
  });
}

const text = (t) => ({ type: "text", text: t });
const result = (r) => ({ content: [text(r.out || (r.ok ? "ok" : "failed"))], isError: !r.ok });

/* Each tool checks its own arguments, so a bad one is the tool's error, which the agent can read and fix. */
function argsError(name, a) {
  const tool = TOOLS.find((t) => t.name === name), props = tool.inputSchema.properties;
  for (const key of Object.keys(a)) if (!Object.hasOwn(props, key)) return "unknown argument: " + key;
  for (const key of tool.inputSchema.required || []) if (a[key] === undefined) return "missing argument: " + key;
  for (const [key, value] of Object.entries(a)) {
    const p = props[key];
    if (p.type === "string" && (typeof value !== "string" || !new RegExp(p.pattern).test(value) || value.length > (p.maxLength || 200))) return key + " is not allowed: " + JSON.stringify(value).slice(0, 80);
    if (p.type === "boolean" && typeof value !== "boolean") return key + " must be true or false";
    if (p.type === "integer" && !(Number.isInteger(value) && value >= p.minimum && value <= p.maximum)) return key + " must be a whole number from " + p.minimum + " to " + p.maximum;
    if (p.type === "array" && !(Array.isArray(value) && value.length <= p.maxItems && value.every((v) => Number.isInteger(v) && v >= 0 && v <= p.items.maximum))) return key + " must be up to " + p.maxItems + " whole numbers";
  }
  if (!fs.existsSync(path.join(ROOT, "games", a.id || "", "cart.json")) && a.id !== undefined) return "no game with the id " + a.id + " (games/" + a.id + "/cart.json does not exist)";
  if (name === "tape" && !!a.bot === (a.script !== undefined)) return "give a script or bot: true, not both and not neither";
  return null;
}

const CALLS = {
  compile: (a) => run(["tools/jsc/cli.js", a.id]).then(result),
  replay: (a) => run(["tools/replay.js", a.id].concat(a.write ? ["--write"] : [])).then(result),
  tape: (a) => {
    const args = ["tools/tape.js", a.id].concat(a.bot ? ["--bot"] : [a.script]);
    for (const k of ["ticks", "random", "repeat"]) if (a[k] !== undefined) args.push("--" + k, String(a[k]));
    return run(args).then(result);
  },
  shot: async (a) => {
    const r = await run(["tools/shot.js", a.id].concat(a.cover ? ["--cover"] : (a.ticks || []).map(String)));
    if (!r.ok) return result(r);
    const files = (/shot: (.*)/.exec(r.out) || [])[1] || "";
    const names = (files.match(/shots\/[a-z0-9-]+\.png/g) || []);
    const content = [text(r.out)];
    for (const name of names) content.push({ type: "image", data: fs.readFileSync(path.join(ROOT, name)).toString("base64"), mimeType: "image/png" });
    return { content: content, isError: false };
  },
  check: async () => {
    const steps = [["tools/check-layout.js"], ["tools/carts.js", "--check"], ["tools/jsc/cli.js", "--check-all", "--strict"], ["tools/replay.js", "--all"], ["tools/check-spellbook.js"]];
    const said = [];
    for (const step of steps) {
      const r = await run(step);
      said.push("$ node " + step.join(" ") + "\n" + r.out);
      if (!r.ok) return { content: [text(said.join("\n\n"))], isError: true };
    }
    return { content: [text(said.join("\n\n"))], isError: false };
  }
};

function send(message) { process.stdout.write(JSON.stringify(message) + "\n"); }
const reply = (rid, res) => send({ jsonrpc: "2.0", id: rid, result: res });
const fail = (rid, code, message) => send({ jsonrpc: "2.0", id: rid, error: { code: code, message: message } });
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

async function handle(m) {
  const rid = m.id, params = m.params || {};
  const isRequest = rid !== undefined && rid !== null;
  // A notification gets no reply, so only a notification's own methods are acted on.
  if (!isRequest && !m.method.startsWith("notifications/")) return;
  switch (m.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      return reply(rid, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "hocus-pocket-starter", title: "Hocus Pocket starter", version: pkg.version || "0.0.0" },
        instructions: "Tools for a Hocus Pocket game in this repository. Read AGENTS.md and spellbook/SPELLBOOK.md first. After changing a game: compile, then shot and look at the pictures, then replay. Before finishing: check."
      });
    }
    case "notifications/initialized": return;
    case "ping": return reply(rid, {});
    case "tools/list": return reply(rid, { tools: TOOLS });
    case "tools/call": {
      const name = params.name, a = params.arguments || {};
      if (!Object.hasOwn(CALLS, name)) return fail(rid, -32602, "Unknown tool: " + name);
      if (typeof a !== "object" || Array.isArray(a)) return fail(rid, -32602, "arguments must be an object");
      const bad = argsError(name, a);
      if (bad) return reply(rid, { content: [text(name + ": " + bad)], isError: true });
      try { return reply(rid, await CALLS[name](a)); }
      catch (e) { return reply(rid, { content: [text(name + ": " + e.message)], isError: true }); }
    }
    default:
      if (isRequest) return fail(rid, -32601, "Method not found: " + m.method);
  }
}

if (require.main === module) {
  const lines = readline.createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    if (!line.trim()) return;
    let m;
    try { m = JSON.parse(line); } catch (e) { return fail(null, -32700, "Parse error"); }
    if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return fail(m && m.id !== undefined ? m.id : null, -32600, "Invalid request");
    handle(m).catch((e) => { process.stderr.write("mcp: " + e.stack + "\n"); if (m.id !== undefined) fail(m.id, -32603, "Internal error"); });
  });
}
module.exports = { TOOLS, VERSIONS };
