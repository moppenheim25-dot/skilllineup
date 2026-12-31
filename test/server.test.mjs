// Both servers, through a real MCP client.
import { test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { TOOL_NAMES } from "../src/create-server.mjs";
import { createRemoteServer } from "../src/remote.mjs";

const parse = (result) => JSON.parse(result.content[0].text);
const newClient = async (t, transport) => { const c = new Client({ name: "test", version: "1" }); await c.connect(transport); t.after(() => c.close()); return c; };
async function hosted(t) {
  const http = createRemoteServer(); await new Promise((r) => http.listen(0, "127.0.0.1", r));
  t.after(() => { http.closeAllConnections(); http.close(); });
  return http.address().port;
}

test("the local server lists read-only tools and answers", async (t) => {
  const client = await newClient(t, new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../src/server.mjs", import.meta.url))] }));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((x) => x.name), [...TOOL_NAMES, "check_installed_skills", "see_skill_changes"]);
  assert.match(parse(await client.callTool({ name: "check_installed_skills", arguments: { project: "relative" } })).error, /full path/);
  assert.ok(Array.isArray(parse(await client.callTool({ name: "check_installed_skills", arguments: { project: process.cwd() } })).results));
  assert.match(parse(await client.callTool({ name: "check_installed_skills", arguments: { project: "/no/such/folder" } })).error, /no such project folder/);
  assert.ok(tools.every((x) => x.annotations.readOnlyHint));
  assert.match(client.getInstructions(), /search_library/);
  const found = parse(await client.callTool({ name: "search_library", arguments: { query: "data table" } }));
  const plan = parse(await client.callTool({ name: "install_plan", arguments: { entry_ids: [found.results[0].id] } }));
  assert.match(plan.steps.at(-1).commands[0], /^npm install/);
  assert.equal(parse(await client.callTool({ name: "get_vibe_pack", arguments: {} })).packs.length, 6);
});

test("the hosted server answers without a login", async (t) => {
  const port = await hosted(t);
  const client = await newClient(t, new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  assert.ok(!(await client.listTools()).tools.some((x) => ["check_installed_skills", "see_skill_changes"].includes(x.name)), "a hosted server must not read disks");
  assert.ok(Object.keys(parse(await client.callTool({ name: "find_design_bundle", arguments: { goal: "film room" } })).picks).length >= 5);
  assert.equal((await fetch(`http://127.0.0.1:${port}/nope`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${port}/mcp`)).status, 405);
});

test("malformed addresses and oversized requests do not stop the hosted server", async (t) => {
  const port = await hosted(t);
  for (const line of ["GET // HTTP/1.1", "GET http://[ HTTP/1.1", "OPTIONS //[ HTTP/1.1"])
    await new Promise((done) => { const s = connect(port, "127.0.0.1", () => s.write(`${line}\r\nHost: x\r\nConnection: close\r\n\r\n`)); s.on("data", () => {}); s.on("close", done); s.on("error", done); });
  const huge = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "install_plan", arguments: { entry_ids: Array(80000).fill(1) } } });
  assert.equal((await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", body: huge })).status, 413);
  assert.equal((await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", body: "[]" })).status, 400);
  assert.equal((await fetch(`http://127.0.0.1:${port}/healthz`)).status, 200);
});
