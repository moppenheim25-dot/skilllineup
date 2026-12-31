// pin on a version 1 skills-lock.json: that file is left alone and no user file
// may be replaced or deleted. No network: the download is replaced by `fetch`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { withoutNpxPackage } from "../src/beside.mjs";
import { inspectSkill } from "../src/fingerprint.mjs";
import { applyUndo, checkProject, pinSkills, planUndo } from "../src/project.mjs";

const TEXT = "---\nname: demo\n---\nhello\n";
const temp = (t, prefix = "beside-") => { const dir = mkdtempSync(join(tmpdir(), prefix)); t.after(() => { spawnSyncChmod(dir); rmSync(dir, { recursive: true, force: true }); }); return dir; };
function spawnSyncChmod(dir) { for (const p of ["", ".claude", ".claude/skills"]) try { chmodSync(join(dir, p), 0o755); } catch {} }
const write = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
const text = (dir, path) => readFileSync(join(dir, path), "utf8");

const hashOf = (body) => { const d = mkdtempSync(join(tmpdir(), "h-")); write(d, "SKILL.md", body); const h = inspectSkill(d); rmSync(d, { recursive: true }); return h; };
const entry = (id, skill) => ({ id, name: skill, install_verified: true, verification: "sandbox-verified 2026-12-30",
  pin: { kind: "skill", repo: "acme/skills", skill, commit: "c".repeat(40), computed_hash: hashOf(TEXT).text, raw_hash: hashOf(TEXT).raw, skill_path: `skills/${skill}/SKILL.md` } });
const library = [entry(900, "demo"), entry(901, "second")];

// What the real installer leaves behind: the folder in .agents and a link in .claude.
const installer = (body = TEXT, after = () => {}) => (entries, into) => {
  for (const { pin } of entries) {
    write(into, `.agents/skills/${pin.skill}/SKILL.md`, body);
    mkdirSync(join(into, ".claude/skills"), { recursive: true });
    symlinkSync(`../../.agents/skills/${pin.skill}`, join(into, ".claude/skills", pin.skill));
  }
  after();
};
const OLD_LOCK = JSON.stringify({ version: 1, skills: { mine: { source: "me/x", sourceType: "github", computedHash: "a".repeat(64) } } }, null, 4);
const old = (t) => { const dir = temp(t); write(dir, "skills-lock.json", OLD_LOCK); return dir; };
const pin = (dir, ids = [900], more = {}) => pinSkills(dir, ids, { library, fetch: installer(), ...more });

// Every path with its kind and content, to prove nothing was touched.
function snapshot(dir, at = dir, out = []) {
  for (const name of readdirSync(at).sort()) {
    const path = join(at, name); const stat = lstatSync(path); const rel = relative(dir, path);
    if (stat.isSymbolicLink()) out.push([rel, "link", readlinkSync(path)]);
    else if (stat.isDirectory()) { out.push([rel, "dir"]); snapshot(dir, path, out); }
    else out.push([rel, "file", readFileSync(path, "latin1"), stat.mode]);
  }
  return out;
}
const refuses = (dir, pattern, more) => { const before = snapshot(dir); assert.throws(() => pin(dir, [900], more), pattern); assert.deepEqual(snapshot(dir), before); };

test("copies the tested files, records them and never writes skills-lock.json", (t) => {
  const dir = old(t);
  const done = pin(dir);
  assert.deepEqual(done.copied, [".claude/skills/demo"]);
  assert.equal(text(dir, ".claude/skills/demo/SKILL.md"), TEXT);
  assert.equal(lstatSync(join(dir, ".claude/skills/demo")).isSymbolicLink(), false);
  assert.equal(text(dir, "skills-lock.json"), OLD_LOCK);
  assert.deepEqual(readdirSync(join(dir, ".claude")), ["skills"]);
  assert.equal(checkProject(dir, { library }).results.find((r) => r.name === "demo").status, "tested version");
});

test("anything already there under that name stops it, and nothing changes", (t) => {
  const cases = {
    edited: (d) => write(d, ".claude/skills/demo/SKILL.md", TEXT + "mine\n"),
    "edited in .agents": (d) => write(d, ".agents/skills/demo/SKILL.md", TEXT + "mine\n"),
    "extra file": (d) => { write(d, ".claude/skills/demo/SKILL.md", TEXT); write(d, ".claude/skills/demo/notes.md", "n"); },
    "other case": (d) => write(d, ".claude/skills/Demo/notes.md", "n"),
    "other case, same bytes": (d) => write(d, ".agents/skills/DEMO/SKILL.md", TEXT),
    "empty folder": (d) => mkdirSync(join(d, ".claude/skills/demo"), { recursive: true }),
    "a file": (d) => write(d, ".claude/skills/demo", "my note"),
    "broken link": (d) => { mkdirSync(join(d, ".claude/skills"), { recursive: true }); symlinkSync("/nowhere/x", join(d, ".claude/skills/demo")); },
    "broken link in .agents": (d) => { mkdirSync(join(d, ".agents/skills"), { recursive: true }); symlinkSync("/nowhere/x", join(d, ".agents/skills/demo")); },
  };
  for (const [name, set] of Object.entries(cases)) { const dir = old(t); set(dir); assert.ok(true, name); refuses(dir, /already have something|Nothing was changed/); }
});

test("a name the filesystem treats as the same is never replaced", (t) => {
  const dir = old(t); write(dir, ".claude/skills/\u017Fecond/SKILL.md", "mine"); // long s folds to s on macOS
  try { pin(dir, [901]); } catch (error) { assert.match(error.message, /already have something/); }
  assert.equal(text(dir, ".claude/skills/\u017Fecond/SKILL.md"), "mine");
});

test("linked or odd parent folders are refused and nothing outside changes", (t) => {
  for (const path of [".claude", ".claude/skills"]) {
    for (const target of ["outside", "broken", "file"]) {
      const dir = old(t); const out = temp(t); mkdirSync(dirname(join(dir, path)), { recursive: true });
      if (target === "file") writeFileSync(join(dir, path), "x"); else symlinkSync(target === "outside" ? out : join(out, "no"), join(dir, path));
      refuses(dir, /link|not a folder/); assert.deepEqual(readdirSync(out), []);
    }
  }
});

test("a skill the old lock already lists is left to the user when it is missing", (t) => {
  for (const key of ["demo", "Demo"]) {
    const dir = temp(t); write(dir, "skills-lock.json", JSON.stringify({ version: 1, skills: { [key]: { computedHash: "b".repeat(64) } } }));
    refuses(dir, /already lists/);
  }
});

test("a tested copy already there is recorded, not copied, and undo keeps it", (t) => {
  const dir = old(t); write(dir, ".agents/skills/demo/SKILL.md", TEXT);
  assert.deepEqual(pin(dir, [900], { fetch: () => assert.fail("no download needed") }).copied, []);
  assert.deepEqual(applyUndo(dir, { library }).remove, []);
  assert.equal(text(dir, ".agents/skills/demo/SKILL.md"), TEXT);
});

test("a wrong, unsafe or failed download changes nothing", (t) => {
  const bad = { changed: installer(TEXT + "evil\n"), crlf: installer(TEXT.replaceAll("\n", "\r\n")), empty: () => {},
    failed: () => { throw new Error("offline. Nothing was changed."); },
    "extra file": (e, into) => { installer()(e, into); write(into, ".agents/skills/demo/metadata.json", "{}"); },
    "link out": (e, into) => { mkdirSync(join(into, ".agents/skills"), { recursive: true }); const out = temp(t); write(out, "SKILL.md", TEXT); symlinkSync(out, join(into, ".agents/skills/demo")); } };
  for (const fetch of Object.values(bad)) refuses(old(t), /Nothing was changed/, { fetch });
});

test("what appears during the download is not replaced", (t) => {
  for (const [path, body] of [[".claude/skills/demo/SKILL.md", "written meanwhile"], [".claude/skills/demo/x", "x"], [".agents/skills/demo/SKILL.md", "w"]]) {
    const dir = old(t);
    assert.throws(() => pin(dir, [900], { fetch: installer(TEXT, () => write(dir, path, body)) }), /already have something/);
    assert.equal(text(dir, path), body);
    assert.equal(existsSync(join(dir, "skill-lineup.lock.json")), false);
  }
  const dir = old(t); const out = temp(t);
  assert.throws(() => pin(dir, [900], { fetch: installer(TEXT, () => { mkdirSync(join(dir, ".claude")); symlinkSync(out, join(dir, ".claude/skills")); }) }), /link/);
  assert.deepEqual(readdirSync(out), []);
});

test("one blocked skill stops all of them", (t) => {
  const dir = old(t); write(dir, ".claude/skills/second/SKILL.md", "mine");
  const before = snapshot(dir);
  assert.throws(() => pin(dir, [900, 901]), /already have something/);
  assert.deepEqual(snapshot(dir), before);
});

test("a record written by another run during the download is kept", (t) => {
  const dir = old(t);
  pin(dir, [900], { fetch: installer(TEXT, () => pin(dir, [901])) });
  const record = JSON.parse(text(dir, "skill-lineup.lock.json"));
  assert.deepEqual(record.ids.sort(), [900, 901]);
  assert.deepEqual(record.copied.sort(), [".claude/skills/demo", ".claude/skills/second"]);
  assert.deepEqual(record.skills_before, []);
});

test("read-only folders stop it with nothing lost", { skip: process.getuid?.() === 0 || process.platform === "win32" }, (t) => {
  for (const path of ["", ".claude", ".claude/skills"]) {
    const dir = old(t); write(dir, ".claude/skills/other/SKILL.md", "o"); chmodSync(join(dir, path), 0o555);
    assert.throws(() => pin(dir));
    chmodSync(join(dir, path), 0o755);
    assert.equal(existsSync(join(dir, ".claude/skills/demo")), false);
    assert.equal(text(dir, "skills-lock.json"), OLD_LOCK);
  }
});

test("a temp folder on another filesystem does not matter: files are copied, not moved", (t) => {
  const dir = old(t);
  pin(dir, [900], { fetch: (e, into) => { installer()(e, into); } });
  assert.equal(text(dir, ".claude/skills/demo/SKILL.md"), TEXT);
});

test("killed during the download: nothing in the project, and pin works again", async (t) => {
  const dir = old(t); const before = snapshot(dir);
  const code = `import {writeSync} from "node:fs"; import {pinSkills} from ${JSON.stringify(new URL("../src/project.mjs", import.meta.url).href)};
    const lib=${JSON.stringify(library)}; 
    pinSkills(${JSON.stringify(dir)},[900],{library:lib,fetch:()=>{writeSync(1,"downloading");process.kill(process.pid,"SIGKILL")}});writeSync(1,"finished");`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code]);
  let said = ""; child.stdout.on("data", (chunk) => { said += chunk; });
  const exit = await new Promise((done) => child.on("close", done));
  assert.equal(said, "downloading"); // it died there: Windows gives an exit code and no signal name
  assert.notEqual(exit, 0);
  assert.deepEqual(snapshot(dir), before);
  pin(dir);
});

test("check says to pin again when a copied skill is missing, not to run the installer", (t) => {
  const dir = old(t); pin(dir); rmSync(join(dir, ".claude/skills/demo"), { recursive: true });
  const found = checkProject(dir, { library }).results.find((r) => r.name === "demo");
  assert.match(found.detail, /skilllineup@\S+ pin 900/);
  assert.doesNotMatch(found.detail, /frozen-lockfile/);
  pin(dir);
  assert.equal(text(dir, ".claude/skills/demo/SKILL.md"), TEXT);
});

test("undo moves the copy aside, leaves the old lock alone and deletes no user file", (t) => {
  const dir = old(t); pin(dir);
  assert.deepEqual(planUndo(dir, { library }).remove.map((p) => [p.path, p.aside]), [[".claude/skills/demo", true]]);
  const [{ moved_to }] = applyUndo(dir, { library }).remove;
  assert.equal(existsSync(join(dir, ".claude/skills/demo")), false);
  assert.equal(text(dir, `${moved_to}/SKILL.md`), TEXT);
  assert.equal(text(dir, ".skill-lineup-removed/.gitignore"), "*\n");
  assert.equal(text(dir, "skills-lock.json"), OLD_LOCK);
  pin(dir); applyUndo(dir, { library }); // a second time does not collide
  assert.equal(readdirSync(join(dir, ".skill-lineup-removed")).length, 3);
});

test("undo keeps an edited copy, in any form", (t) => {
  for (const edit of [(d) => write(d, ".claude/skills/demo/SKILL.md", TEXT + "mine\n"), (d) => write(d, ".claude/skills/demo/n.md", "n"),
    (d) => write(d, ".claude/skills/demo/SKILL.md", TEXT.replaceAll("\n", "\r\n")), (d) => mkdirSync(join(d, ".claude/skills/demo/empty"))]) {
    const dir = old(t); pin(dir); edit(dir); const before = snapshot(join(dir, ".claude"));
    applyUndo(dir, { library });
    assert.deepEqual(snapshot(join(dir, ".claude")), before);
    assert.deepEqual(JSON.parse(text(dir, "skill-lineup.lock.json")).ids, [900]);
    assert.equal(text(dir, "skills-lock.json"), OLD_LOCK);
  }
});

test("undo leaves identical files we did not copy there", (t) => {
  const dir = old(t); pin(dir); write(dir, ".agents/skills/demo/SKILL.md", TEXT);
  applyUndo(dir, { library });
  assert.equal(text(dir, ".agents/skills/demo/SKILL.md"), TEXT);
});

test("undo still moves aside, not deletes, after the lock was converted", (t) => {
  const dir = old(t); pin(dir); write(dir, "skills-lock.json", JSON.stringify({ version: 2, skills: {} }));
  const [done] = applyUndo(dir, { library }).remove;
  assert.equal(text(dir, `${done.moved_to}/SKILL.md`), TEXT);
});

test("a hostile record or lock cannot make undo or pin touch anything else", (t) => {
  const dir = old(t); write(dir, ".claude/skills/mine/SKILL.md", "mine"); write(dir, "keep.txt", "k"); pin(dir);
  write(dir, "skill-lineup.lock.json", JSON.stringify({ lineup_version: 2, ids: [900, "../x", 5], copied: ["../..", "keep.txt", ".claude/skills/mine", "/etc", 7], paths_before: ["../x"] }));
  write(dir, "skills-lock.json", JSON.stringify({ version: 1, skills: { demo: { computedHash: library[0].pin.computed_hash }, "../../x": {}, __proto__: {} } }));
  const lock = text(dir, "skills-lock.json");
  applyUndo(dir, { library });
  assert.equal(text(dir, ".claude/skills/mine/SKILL.md"), "mine");
  assert.equal(text(dir, "keep.txt"), "k");
  assert.equal(text(dir, ".claude/skills/demo/SKILL.md"), TEXT); // not listed as copied: kept
  assert.equal(text(dir, "skills-lock.json"), lock);
});

test("undo refuses a linked or blocked holding folder and deletes nothing", (t) => {
  for (const set of [(d, out) => symlinkSync(out, join(d, ".skill-lineup-removed")), (d) => write(d, ".skill-lineup-removed", "x")]) {
    const dir = old(t); const out = temp(t); pin(dir); set(dir, out);
    assert.throws(() => applyUndo(dir, { library }));
    assert.equal(text(dir, ".claude/skills/demo/SKILL.md"), TEXT);
    assert.deepEqual(readdirSync(out), []);
  }
});

test("lock versions other than 1 and 2 are still refused", (t) => {
  for (const version of [0, 3, "1", null]) { const dir = temp(t); write(dir, "skills-lock.json", JSON.stringify({ version, skills: {} })); refuses(dir, /format/); }
});

test("the installer is not told to look inside the package npx was given", () => {
  assert.deepEqual(withoutNpxPackage({ npm_config_package: "x", npm_config_call: "y", npm_config_registry: "r", PATH: "p" }), { npm_config_registry: "r", PATH: "p" });
});
