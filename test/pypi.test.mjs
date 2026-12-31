// Python tools install for the whole computer, so a project has nothing to record or compare.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIBRARY, installPlan } from "../src/finder.mjs";
import { pinStatus, pinWarnings, pinnedCommands } from "../src/pins.mjs";
import { pinSkills } from "../src/project.mjs";

const tools = LIBRARY.filter((e) => e.pin.kind === "pypi");
const entry = { id: 950, name: "Toy", pin: { kind: "pypi", tool: { name: "toy-tool", version: "1.2.3", has_dependencies: false } } };
const loose = { ...entry, pin: { ...entry.pin, tool: { ...entry.pin.tool, has_dependencies: true } } };

test("a Python tool installs one exact version with pipx", () => {
  assert.deepEqual(pinnedCommands(entry), ["pipx install toy-tool==1.2.3"]);
});

test("a Python tool is exact only when nothing it pulls in can change", () => {
  assert.equal(pinStatus(entry), "exact");
  assert.deepEqual(pinWarnings(entry), []);
  assert.equal(pinStatus(loose), "partial");
  assert.match(pinWarnings(loose)[0], /packages it needs can still change/);
});

test("pin refuses a Python tool, says what to run and writes nothing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lineup-pypi-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => pinSkills(dir, [950], { library: [entry] }), /whole computer.*pipx install toy-tool==1\.2\.3/);
  assert.equal(existsSync(join(dir, "skill-lineup.lock.json")), false);
});

test("the library has a Python tool, each with an exact version", () => {
  assert.ok(tools.length > 0);
  for (const e of tools) {
    assert.match(e.pin.tool.version, /^\d+\.\d+\.\d+$/, e.name);
    assert.equal(e.install, pinnedCommands(e)[0], e.name);
    assert.equal(typeof e.pin.tool.has_dependencies, "boolean", e.name);
  }
});

test("a plan never tells an agent to pin a Python tool, and says how to remove it", () => {
  const [tool] = tools;
  const mixed = installPlan([33, tool.id]);
  assert.match(mixed.steps[0].commands[0], / pin 33$/);
  const step = mixed.steps.find((s) => s.entry === tool.name);
  assert.deepEqual(step.commands, pinnedCommands(tool));
  assert.match(step.note, new RegExp(`whole computer.*pipx uninstall ${tool.pin.tool.name}`));
  const alone = installPlan([tool.id]);
  assert.equal(alone.steps.length, 1);
  assert.doesNotMatch(JSON.stringify(alone), /skilllineup@\S+ (pin|check|undo)/);
});
