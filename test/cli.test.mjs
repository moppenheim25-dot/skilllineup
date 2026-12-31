// What a first-time user sees when they run the commands. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectSkill } from "../src/fingerprint.mjs";
import { checkForAgent } from "../src/create-server.mjs";

const CLI = fileURLToPath(new URL("../src/server.mjs", import.meta.url));
const project = (t) => { const dir = mkdtempSync(join(tmpdir(), "lineup-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const write = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
const run = (dir, ...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" }); return { ...r, all: r.stdout + r.stderr }; };

test("a hand-written skill is not reported as failing, and its owner learns changes would go unseen", (t) => {
  const dir = project(t); write(dir, ".claude/skills/deploy/SKILL.md", "ours");
  const { status, all } = run(dir, "check");
  assert.equal(status, 0); assert.match(all, /not in our library/); assert.match(all, /deploy/);
  assert.match(all, /would not be noticed/); assert.doesNotMatch(all, /0 of 1/);
});

test("an unlisted skill with a lock entry is reported as unchanged since install, then as changed", (t) => {
  const dir = project(t); write(dir, ".claude/skills/other/SKILL.md", "theirs");
  const computedHash = inspectSkill(join(dir, ".claude/skills/other")).text;
  write(dir, "skills-lock.json", JSON.stringify({ version: 2, skills: { other: { source: "a/b", computedHash } } }));
  const before = run(dir, "check"); assert.equal(before.status, 0); assert.match(before.all, /same as when installed/i);
  assert.doesNotMatch(before.all, /would not be noticed/);
  write(dir, ".claude/skills/other/SKILL.md", "theirs, edited");
  const after = run(dir, "check"); assert.equal(after.status, 1); assert.match(after.all, /!! other: changed since install/);
});

test("check in a sub-folder of a repository finds the skills above it", (t) => {
  const dir = project(t); mkdirSync(join(dir, ".git")); write(dir, ".claude/skills/frontend-design/SKILL.md", "edited");
  write(dir, "apps/web/package.json", "{}");
  const { all } = run(join(dir, "apps/web"), "check");
  assert.match(all, /frontend-design/); assert.match(all, /\.\.[\\/]\.\./);
});

test("check does not climb out of the repository, or climb at all outside one", (t) => {
  const dir = project(t); write(dir, ".claude/skills/frontend-design/SKILL.md", "x"); write(dir, "loose/a.txt", ""); mkdirSync(join(dir, "repo/.git"), { recursive: true });
  for (const folder of ["loose", "repo"]) assert.doesNotMatch(run(join(dir, folder), "check").all, /frontend-design/);
});

test("check does not climb when the folder was named with --project", (t) => {
  const dir = project(t); mkdirSync(join(dir, ".git")); write(dir, ".claude/skills/frontend-design/SKILL.md", "x"); mkdirSync(join(dir, "sub"));
  assert.doesNotMatch(run(dir, "check", "--project", "sub").all, /frontend-design/);
});

test("finding nothing says where it looked and what it left out", (t) => {
  const dir = project(t); write(dir, ".cursor/skills/x/SKILL.md", "x");
  const { status, all } = run(dir, "check");
  assert.equal(status, 0); assert.match(all, /\.agents\/skills/); assert.match(all, /--global/); assert.match(all, /\.cursor\/skills/);
});

test("folders without a SKILL.md are mentioned, not hidden", (t) => {
  const dir = project(t); write(dir, ".claude/skills/team/deploy/SKILL.md", "x");
  assert.match(run(dir, "check").all, /1 folder without a SKILL\.md/);
});

test("arguments a command does not take stop it", (t) => {
  const dir = project(t);
  for (const args of [["check", "./nope"], ["check", "-g"], ["check", "--apply"], ["undo", "x"], ["undo", "--json"], ["pin", "92", "--apply"], ["list", "x"]]) {
    const { status, stderr } = run(dir, ...args); assert.equal(status, 2, args.join(" ")); assert.match(stderr, /does not take/);
  }
});

test("a library skill with other files is marked for a look and counted in the summary", (t) => {
  const dir = project(t); write(dir, ".claude/skills/frontend-design/SKILL.md", "edited");
  const { status, all } = run(dir, "check");
  assert.equal(status, 0); assert.match(all, /\?\? frontend-design/); assert.match(all, /1 needs a look/);
});

test("pin takes names, and says the skill still has to be installed", (t) => {
  const dir = project(t); const { status, all } = run(dir, "pin", "break-ui");
  assert.equal(status, 0); assert.match(all, /Pinned/);
  assert.match(run(dir, "check").all, /pinned, not installed yet/i);
  assert.match(run(dir, "pin", "no-such-skill").all, /skilllineup list/);
});

test("list shows entry numbers and names", (t) => {
  const { status, stdout } = run(project(t), "list");
  assert.equal(status, 0); assert.match(stdout, /92\s+break-ui/); assert.match(stdout, /frontend-design/);
});

const locked = (dir, key, folder) => write(dir, "skills-lock.json", JSON.stringify({ version: 2, skills: { [key]: { source: "a/b", computedHash: inspectSkill(join(dir, folder)).text } } }));

test("an empty skills folder or stray lock file cannot hide a problem further up", (t) => {
  const dir = project(t); mkdirSync(join(dir, ".git")); write(dir, ".claude/skills/other/SKILL.md", "theirs");
  locked(dir, "other", ".claude/skills/other"); write(dir, ".claude/skills/other/SKILL.md", "edited");
  mkdirSync(join(dir, "pkg/.claude/skills"), { recursive: true }); write(dir, "pkg/skills-lock.json", "{}"); write(dir, "pkg/.agents/skills/mine/SKILL.md", "x");
  const { status, all } = run(join(dir, "pkg"), "check");
  assert.equal(status, 1); assert.match(all, /!! other/); assert.match(all, /mine/);
  const json = JSON.parse(run(join(dir, "pkg"), "check", "--json").stdout);
  assert.equal(json.ok, false); assert.deepEqual(json.results.map((r) => [r.folder, r.name]), [[".", "mine"], ["..", "other"]]);
});

test("a locked skill with things the lock does not cover is not called unchanged", (t) => {
  for (const extra of ["metadata.json", "__pycache__/run.sh"]) {
    const dir = project(t); write(dir, ".claude/skills/other/SKILL.md", "theirs"); locked(dir, "other", ".claude/skills/other");
    write(dir, `.claude/skills/other/${extra}`, "{}");
    const { all } = run(dir, "check");
    assert.doesNotMatch(all, /Same as when installed/, extra); assert.match(all, /\?\? other/, extra);
  }
});

test("a lock key is matched the way the installer names the folder", (t) => {
  const dir = project(t); write(dir, ".claude/skills/my-skill/SKILL.md", "a"); locked(dir, "My Skill", ".claude/skills/my-skill");
  assert.match(run(dir, "check").all, /Same as when installed/);
  write(dir, ".claude/skills/my-skill/SKILL.md", "b"); assert.equal(run(dir, "check").status, 1);
});

test("pin in a sub-folder asks which folder when the repository keeps skills further up", (t) => {
  const dir = project(t); mkdirSync(join(dir, ".git")); write(dir, ".claude/skills/mine/SKILL.md", "x"); mkdirSync(join(dir, "pkg"));
  const { status, stderr } = run(join(dir, "pkg"), "pin", "break-ui"); assert.equal(status, 2); assert.match(stderr, /--project \.\./);
  assert.equal(run(join(dir, "pkg"), "pin", "break-ui", "--project", ".").status, 0);
});

test("pin and undo still accept --global, and check does not climb into the home folder", (t) => {
  const home = project(t); const env = { ...process.env, HOME: home, USERPROFILE: home };
  const at = (cwd, ...args) => spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: "utf8" });
  assert.equal(at(home, "pin", "break-ui", "--global").status, 0); assert.equal(at(home, "undo", "--global").status, 0);
  mkdirSync(join(home, ".git")); write(home, ".claude/skills/mine/SKILL.md", "x"); mkdirSync(join(home, "work/x"), { recursive: true });
  assert.doesNotMatch(at(join(home, "work/x"), "check").stdout, /mine/);
});

test("names with spaces are shown the way they must be typed", (t) => {
  const dir = project(t); assert.match(run(dir, "list").stdout, /"Tailwind CSS"/); assert.equal(run(dir, "pin", "Tailwind CSS").status, 0);
});

const tampered = (dir) => { mkdirSync(join(dir, ".git"), { recursive: true }); write(dir, ".claude/skills/other/SKILL.md", "theirs"); locked(dir, "other", ".claude/skills/other"); write(dir, ".claude/skills/other/SKILL.md", "edited"); };

test("the agent's check looks further up too, and passes on what was skipped", (t) => {
  const dir = project(t); tampered(dir); write(dir, "pkg/.cursor/skills/x/SKILL.md", "x");
  const report = checkForAgent(join(dir, "pkg"));
  assert.equal(report.ok, false); assert.equal(report.results[0].name, "other"); assert.equal(report.results[0].folder, "..");
  assert.deepEqual(report.folders.map((f) => [f.folder, f.not_checked]), [[".", [".cursor/skills"]], ["..", []]]);
});

test("an empty skills folder does not make pin choose the wrong place", (t) => {
  const dir = project(t); tampered(dir); mkdirSync(join(dir, "pkg/.claude/skills"), { recursive: true });
  assert.equal(run(join(dir, "pkg"), "pin", "break-ui").status, 2);
});

test("a folder that cannot be read is a problem, not an all-clear", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  const dir = project(t); tampered(dir); mkdirSync(join(dir, "pkg")); chmodSync(join(dir, ".claude"), 0o000);
  const seen = [dir, join(dir, "pkg")].map((at) => run(at, "check"));
  chmodSync(join(dir, ".claude"), 0o755); // before the cleanup, which has to get in
  for (const { status, all } of seen) { assert.equal(status, 2); assert.match(all, /EACCES/); }
});

test("a broken lock file further up is named, and the rest is still reported", (t) => {
  const dir = project(t); mkdirSync(join(dir, ".git")); write(dir, "skills-lock.json", "{"); write(dir, "pkg/.claude/skills/mine/SKILL.md", "x");
  const { status, all } = run(join(dir, "pkg"), "check");
  assert.equal(status, 2); assert.match(all, /mine/); assert.match(all, /could not check \.\./i); assert.match(all, /not valid JSON/);
  const json = JSON.parse(run(join(dir, "pkg"), "check", "--json").stdout); assert.equal(json.ok, false); assert.equal(json.results[0].name, "mine");
});

test("what was skipped in this folder is mentioned even when the skills are further up", (t) => {
  const dir = project(t); tampered(dir); write(dir, "pkg/.cursor/skills/x/SKILL.md", "x");
  assert.match(run(join(dir, "pkg"), "check").all, /Not looked at: \.cursor\/skills/);
});

test("when the home folder is the repository, the folders below it still count", (t) => {
  const home = project(t); tampered(home); write(home, "work/.claude/skills/mid/SKILL.md", "x"); mkdirSync(join(home, "work/x"), { recursive: true });
  const { stdout } = spawnSync(process.execPath, [CLI, "check"], { cwd: join(home, "work/x"), env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: "utf8" });
  assert.match(stdout, /mid/); assert.doesNotMatch(stdout, /other/);
});
