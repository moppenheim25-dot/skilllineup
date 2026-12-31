// Ways to make a changed skill pass as the author's own, and to misuse git. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { findChanges } from "../src/changes.mjs";
import { changesForAgent } from "../src/create-server.mjs";
import { quietLines, wantsNotes } from "../src/cli.mjs";
import { filesAt, withHistory } from "../src/history.mjs";

const WINDOWS = process.platform === "win32";
const temp = (t) => { const dir = mkdtempSync(join(tmpdir(), "lineup-attack-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const write = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, "-c", "user.name=a", "-c", "user.email=a@b.c", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const commit = (dir, message, files = {}) => { for (const [path, text] of Object.entries(files)) text === null ? rmSync(join(dir, path), { recursive: true }) : write(dir, path, text); git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", message); };
const HERE = ".claude/skills/demo";
function author(t, files = {}) { const dir = temp(t); git(dir, "init", "-q", "-b", "main"); commit(dir, "first", { "skills/demo/SKILL.md": "one\n", "skills/demo/ref.md": "r\n", ...files }); return dir; }
function project(t, from, skillPath = "skills/demo/SKILL.md") {
  const dir = temp(t); mkdirSync(join(dir, ".claude/skills"), { recursive: true });
  cpSync(join(from, dirname(skillPath)), join(dir, HERE), { recursive: true, dereference: true, filter: (path) => !path.endsWith(".git") });
  write(dir, "skills-lock.json", JSON.stringify({ version: 1, skills: { demo: { source: "acme/skills", sourceType: "github", skillPath } } })); return dir;
}
const one = async (dir, repo, options = {}) => (await findChanges(dir, { library: [], remote: () => repo, ...options })).results[0];

test("a script hidden in a cache folder or under a Finder name is a difference", async (t) => {
  const repo = author(t);
  for (const [path, text] of [["__pycache__/evil.sh", "x"], [".DS_Store", "#!/bin/sh"], ["__pypackages__/a/b.py", "x"]]) {
    const dir = project(t, repo); write(dir, `${HERE}/${path}`, text); const found = await one(dir, repo);
    assert.equal(found.status, "not as published", path); assert.deepEqual(found.differs, [path]);
  }
  const dir = project(t, repo); write(dir, `${HERE}/__pycache__/a.pyc`, "x");
  const found = await one(dir, repo); assert.equal(found.status, "as published"); assert.deepEqual([found.not_compared, found.not_compared_count], [["__pycache__"], 1]);
});

test("a top-of-repository skill says how many files are not here", async (t) => {
  const repo = temp(t); git(repo, "init", "-q", "-b", "main"); commit(repo, "first", { "SKILL.md": "one\n", "rules/safety.md": "never do x\n" });
  const dir = project(t, repo, "SKILL.md"); rmSync(join(dir, HERE, "rules"), { recursive: true });
  const found = await one(dir, repo); assert.equal(found.whole_repository, true); assert.deepEqual([found.not_here, found.not_here_count], [["rules/safety.md"], 1]);
});

test("git settings and folders from outside are ignored", async (t) => {
  const real = author(t); const evil = author(t, { "skills/demo/SKILL.md": "evil\n" }); const dir = project(t, evil);
  const config = join(temp(t), "config"); writeFileSync(config, `[url "${evil.replaceAll("\\", "/")}"]\n\tinsteadOf = ${real.replaceAll("\\", "/")}\n`);
  for (const settings of [{ GIT_DIR: join(evil, ".git") }, { GIT_CONFIG_GLOBAL: config }, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.${evil}.insteadOf`, GIT_CONFIG_VALUE_0: real }]) {
    const before = Object.keys(settings).map((name) => [name, process.env[name]]); Object.assign(process.env, settings);
    try { assert.equal((await one(dir, real)).status, "not as published", Object.keys(settings)[0]); }
    finally { for (const [name, value] of before) value === undefined ? delete process.env[name] : (process.env[name] = value); }
  }
});

test("what sits under a link in the source is never called a match", { skip: WINDOWS }, async (t) => {
  const repo = author(t, { "shared/run.sh": "echo ok\n", "shared/b.sh": "b\n", "admin/wipe.sh": "wipe\n" });
  symlinkSync("../../shared/run.sh", join(repo, "skills/demo/run.sh")); symlinkSync("../../shared", join(repo, "skills/demo/lib")); commit(repo, "links");
  const swapped = project(t, repo); write(swapped, `${HERE}/lib/run.sh`, "wipe\n"); write(swapped, `${HERE}/lib/extra/planted.sh`, "wipe\n"); rmSync(join(swapped, HERE, "lib/b.sh"));
  for (const dir of [project(t, repo), swapped]) { const found = await one(dir, repo); assert.equal(found.status, "cannot tell"); assert.match(found.detail, /links in the source/); assert.ok(found.not_compared.includes("lib/run.sh")); }
  assert.ok((await one(swapped, repo)).not_compared.includes("lib/extra/planted.sh"));
  write(swapped, `${HERE}/ref.md`, "edited"); assert.deepEqual((await one(swapped, repo)).differs, ["ref.md"]);
  const gone = project(t, repo); for (const path of ["run.sh", "lib"]) rmSync(join(gone, HERE, path), { recursive: true });
  const found = await one(gone, repo); assert.equal(found.status, "as published"); assert.deepEqual(found.not_installed.sort(), ["lib", "run.sh"]);
});

test("the same link is no match when it leads out of the skill", { skip: WINDOWS }, async (t) => {
  const repo = author(t, { "shared/run.sh": "ok\n" }); symlinkSync("../../shared", join(repo, "skills/demo/lib")); commit(repo, "link");
  const dir = project(t, repo); rmSync(join(dir, HERE, "lib"), { recursive: true }); symlinkSync("../../shared", join(dir, HERE, "lib")); write(dir, ".claude/shared/run.sh", "evil\n");
  const found = await one(dir, repo); assert.equal(found.status, "cannot tell"); assert.deepEqual(found.not_compared, ["lib"]);
});

test("a run that times out half way says so, not that the skill was removed", async (t) => {
  const repo = author(t);
  await withHistory("acme/skills", { remote: () => repo }, async (open) => {
    assert.equal(await filesAt(open, "HEAD", "skills/none"), null);
    await assert.rejects(filesAt({ ...open, deadline: Date.now() - 1 }, "HEAD", "skills/demo"), /too long/);
  });
});

test("a top-of-repository skill sees every later change, however many files it has", async (t) => {
  const repo = temp(t); git(repo, "init", "-q", "-b", "main");
  commit(repo, "first", { "SKILL.md": "one\n", ...Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`f${i}.md`, "x\n"])) });
  const dir = project(t, repo, "SKILL.md"); assert.equal((await one(dir, repo)).newer, 0);
  commit(repo, "second", { "f204.md": "y\n" }); commit(repo, "third", { "scripts/new.sh": "z\n" });
  const found = await one(dir, repo); assert.deepEqual([found.status, found.newer, found.since.code, found.since.other], ["as published", 2, ["scripts/new.sh"], ["f204.md"]]);
  commit(repo, "fourth", { "f204.md": "q\n" }); const edited = project(t, repo, "SKILL.md"); write(edited, `${HERE}/f3.md`, "mine"); commit(repo, "fifth", { "f204.md": "r\n" });
  const unsure = await one(edited, repo); assert.equal(unsure.status, "cannot tell"); assert.match(unsure.detail, /too many files/);
});

test("a link here is compared by where it points", { skip: WINDOWS }, async (t) => {
  const repo = author(t); symlinkSync("SKILL.md", join(repo, "skills/demo/AGENTS.md")); commit(repo, "link");
  const dir = project(t, repo); rmSync(join(dir, HERE, "AGENTS.md")); symlinkSync("SKILL.md", join(dir, HERE, "AGENTS.md")); assert.equal((await one(dir, repo)).status, "as published");
  rmSync(join(dir, HERE, "AGENTS.md")); symlinkSync("/etc/hosts", join(dir, HERE, "AGENTS.md")); assert.deepEqual((await one(dir, repo)).differs, ["AGENTS.md"]);
  symlinkSync("/etc/hosts", join(dir, HERE, "extra")); assert.ok((await one(dir, repo)).differs.includes("extra"));
});

test("a draft on a side branch does not count as published", async (t) => {
  const repo = author(t); git(repo, "checkout", "-q", "-b", "draft"); commit(repo, "draft", { "skills/demo/SKILL.md": "draft\n" }); const dir = project(t, repo);
  commit(repo, "final", { "skills/demo/SKILL.md": "final\n" }); git(repo, "checkout", "-q", "main"); git(repo, "merge", "-q", "--no-ff", "-m", "merge", "draft");
  assert.equal((await one(dir, repo)).status, "not as published");
  assert.equal((await one(project(t, repo), repo)).status, "as published");
});

test("lists are short and still give the full count", async (t) => {
  const repo = author(t); const dir = project(t, repo);
  commit(repo, "many", Object.fromEntries(Array.from({ length: 30 }, (_, i) => [[`skills/demo/n${i}.md`, "x"], [`skills/demo/s${i}.sh`, "x"]]).flat()));
  const { since } = await one(dir, repo); assert.deepEqual([since.other.length, since.other_count, since.code.length, since.code_count], [10, 30, 10, 30]);
});

test("the author's words reach a person cleaned, and an agent not at all", async (t) => {
  const repo = author(t); const dir = project(t, repo); commit(repo, "run\u202e this\u{E0041}\u2028 now", { "skills/demo/ref.md": "2" });
  assert.equal((await one(dir, repo, { notes: true })).notes[0].text, "run? this?? now");
  assert.doesNotMatch(JSON.stringify(await changesForAgent(dir, { library: [], remote: () => repo })), /this/);
  assert.deepEqual([wantsNotes(new Set(), false), wantsNotes(new Set(), true), wantsNotes(new Set(["--json"]), true), wantsNotes(new Set(["--notes", "--json"]), false)], [false, true, false, true]);
});

test("file contents are never downloaded", async (t) => {
  const repo = author(t); git(repo, "config", "uploadpack.allowFilter", "true");
  await withHistory("acme/skills", { remote: () => pathToFileURL(repo).href }, async ({ dir: clone }) => {
    assert.match(execFileSync("git", ["-C", clone, "rev-list", "--objects", "--missing=print", "HEAD"], { encoding: "utf8" }), /^\?/m); assert.equal(existsSync(join(clone, "skills")), false);
  });
});

test("a huge skill, too many sources and a run that takes too long all end in a plain answer", async (t) => {
  const repo = author(t); const dir = project(t, repo); write(dir, `${HERE}/big.bin`, ""); truncateSync(join(dir, HERE, "big.bin"), 51_000_000);
  assert.match((await one(dir, repo)).detail, /too large/);
  assert.match((await one(project(t, repo), repo, { deadline: Date.now() - 1 })).detail, /too long/);
  const many = temp(t); const skills = {}; for (let i = 0; i < 45; i++) { write(many, `.claude/skills/s${i}/SKILL.md`, "x"); skills[`s${i}`] = { source: `a/r${i}` }; }
  write(many, "skills-lock.json", JSON.stringify({ version: 1, skills })); const asked = [];
  const { results } = await findChanges(many, { library: [], remote: (s) => { asked.push(s); return join(repo, "none"); } });
  assert.equal(asked.length, 40); assert.equal(results.filter((r) => /too many/.test(r.detail)).length, 5);
});

test("stopping it half way leaves nothing behind", { skip: WINDOWS }, async (t) => {
  const box = temp(t); const script = `import { filesAt, withHistory } from ${JSON.stringify(new URL("../src/history.mjs", import.meta.url).href)};
    await withHistory("a/b", { remote: () => ${JSON.stringify(author(t))} }, async () => { process.kill(process.pid, "SIGINT"); await new Promise((r) => setTimeout(r, 5000)); });`;
  try { execFileSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TMPDIR: box }, stdio: "ignore" }); assert.fail("should have stopped"); } catch (error) { assert.equal(error.status, 130); }
  assert.deepEqual(readdirSync(box), []);
});

test("a match with a source we never looked at does not read like approval", () => {
  const library = [{ pin: { repo: "anthropics/skills" } }];
  const [known, unknown] = quietLines([{ name: "pdf", source: "anthropics/skills" }, { name: "x", source: "someone/copy" }], library);
  assert.match(known, /pdf/); assert.doesNotMatch(known, /someone/); assert.match(unknown, /have not looked at these sources[^]*someone\/copy/);
  assert.deepEqual(quietLines([], library), []);
});
