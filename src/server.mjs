#!/usr/bin/env node
// With a command: the pin/check/undo tool. Without one: the MCP server.
const OLDEST_NODE = [22, 20];
const [major, minor] = process.versions.node.split(".").map(Number);
const args = process.argv.slice(2);
process.stdout.on("error", () => process.exit(process.exitCode ?? 0)); // the reader went away
if (major < OLDEST_NODE[0] || (major === OLDEST_NODE[0] && minor < OLDEST_NODE[1])) {
  console.error(`Skill Lineup needs Node ${OLDEST_NODE.join(".")} or newer. This is Node ${process.versions.node}.`);
  process.exitCode = 2;
} else if (args.length) {
  const { runCli } = await import("./cli.mjs");
  process.exitCode = await runCli(args);
} else {
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { createServer } = await import("./create-server.mjs");
  await createServer({ local: true }).connect(new StdioServerTransport());
  if (process.stdin.isTTY) console.error("Skill Lineup is running as an MCP server and waiting for a coding agent. For commands: npx skilllineup --help");
}
