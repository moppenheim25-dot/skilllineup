#!/usr/bin/env node
// Skill Lineup remote MCP server: zero-auth Streamable HTTP, stateless.
// Endpoint: POST /mcp   Health: GET /healthz   Info: GET /
// No auth by design (read-only finder, executes nothing). Abuse controls:
// per-IP rate limit, body size cap, method/path allowlist, no cookies.
import { realpathSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { fileURLToPath } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, SERVER_INFO, TOOL_NAMES } from "./create-server.mjs";
import { libraryStats } from "./finder.mjs";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1"; // hosting configs set 0.0.0.0
const positive = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
const RATE_LIMIT = positive(process.env.RATE_LIMIT_PER_MINUTE, 120);
const MAX_BODY = positive(process.env.MAX_BODY_BYTES, 32768);
// Only a header the host itself sets can be trusted, e.g. fly-client-ip on Fly.
const CLIENT_IP_HEADER = process.env.CLIENT_IP_HEADER?.toLowerCase();

const buckets = new Map(); // ip -> {count, resetAt}
function rateLimited(ip) {
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || now >= b.resetAt) { b = { count: 0, resetAt: now + 60000 }; buckets.set(ip, b); }
  b.count += 1;
  if (buckets.size > 10000) for (const [key, bucket] of buckets) if (now >= bucket.resetAt) buckets.delete(key);
  return b.count > RATE_LIMIT;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(body);
}

export function createRemoteServer() {
  const http = createHttpServer({ requestTimeout: 10_000, headersTimeout: 5_000, connectionsCheckingInterval: 2_000 }, (req, res) => handle(req, res).catch((err) => {
    console.error("request failed:", err);
    if (!res.headersSent) sendJson(res, 500, { error: "internal error" });
    else res.destroy();
  }));
  http.maxConnections = 200;
  return http;
}

async function handle(req, res) {
    const [pathname] = String(req.url).split("?");
    const ip = String((CLIENT_IP_HEADER && req.headers[CLIENT_IP_HEADER]) || req.socket.remoteAddress || "unknown");

    // CORS preflight for browser-based MCP clients; zero-auth, no credentials.
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
        "access-control-allow-headers": "content-type, accept, mcp-session-id, mcp-protocol-version, last-event-id",
        "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
        "access-control-max-age": "86400",
      });
      return res.end();
    }
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-expose-headers", "mcp-session-id, mcp-protocol-version");

    if (pathname === "/healthz" && req.method === "GET")
      return sendJson(res, 200, { ok: true, ...SERVER_INFO });
    if (pathname === "/" && req.method === "GET") {
      const s = libraryStats();
      return sendJson(res, 200, {
        name: "Skill Lineup", tagline: "Your agent's starting lineup.",
        mcp_endpoint: "/mcp", transport: "streamable-http", auth: "none",
        tools: TOOL_NAMES,
        library: { total: s.total, install_verified: s.install_verified },
        connect: { claude_code: "claude mcp add --transport http skill-lineup https://YOUR-DOMAIN/mcp" },
      });
    }
    if (pathname !== "/mcp") return sendJson(res, 404, { error: "not found", mcp_endpoint: "/mcp" });
    if (rateLimited(ip)) return sendJson(res, 429, { error: "rate limit exceeded, retry in a minute" });
    if (req.method !== "POST") return sendJson(res, 405, { error: "use POST" }); // stateless: no streams to open or close

    const { status, message, body } = await readBody(req);
    if (status) return sendJson(res, status, { jsonrpc: "2.0", error: { code: -32700, message }, id: null });

    // Stateless: fresh server + transport per request, no session state to leak or pin.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const server = createServer();
    res.on("close", () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
}

// Read before building a server, so a slow sender costs little memory.
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY * 50) break; // hang up on a flood
    if (size > MAX_BODY) chunks.length = 0; // keep reading, so the sender gets the answer, but keep nothing
    else chunks.push(chunk);
  }
  if (size > MAX_BODY) return { status: 413, message: "request body too large" };
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return { status: 400, message: "not valid JSON" }; }
  return Array.isArray(body) ? { status: 400, message: "send one request at a time" } : { body };
}

// npm launches this through a symlink, so compare real paths.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createRemoteServer().listen(PORT, HOST, () =>
    console.log(`Skill Lineup remote MCP on http://${HOST}:${PORT}/mcp (zero-auth, stateless)`));
}
