// Lock files written by older skills CLIs (version 1), and lock entries without a usable fingerprint.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inspectSkill } from "../src/fingerprint.mjs";
import { checkProject } from "../src/project.mjs";

const project = (t) => { const dir = mkdtempSync(join(tmpdir(), "lineup-old-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const write = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
const SKILL = ".claude/skills/other";
const FILES = [["SKILL.md", "---\nname: other\n---\nhello\n"], ["B.md", "b\n"], ["a/run.py", "print(1)\n"], ["metadata.json", "{}\n"]];
// As skills 1.7.6 does it: names sorted by localeCompare, then name and bytes with nothing between.
const oldHash = (files) => { const h = createHash("sha256"); for (const [name, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) h.update(name).update(text); return h.digest("hex"); };
const lock = (dir, computedHash, more = {}, version = 1) => write(dir, "skills-lock.json", JSON.stringify({ version, skills: { other: { source: "a/b", computedHash, ...more } } }));
const put = (dir, files) => { for (const [name, text] of files) write(dir, `${SKILL}/${name}`, text); };
const check = (dir, library = []) => { const { ok, results } = checkProject(dir, { library }); return { ok, ...results[0] }; };
const crlf = (files) => files.map(([name, text]) => [name, text.replaceAll("\n", "\r\n")]);

test("an untouched skill under a version 1 lock is not called changed", (t) => {
  const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES));
  const found = check(dir);
  assert.deepEqual([found.ok, found.status, found.locked], [true, "not in our library", true]);
});

test("line endings alone are not a change, in either direction", (t) => {
  for (const [onDisk, installed] of [[FILES, crlf(FILES)], [crlf(FILES), FILES]]) {
    const dir = project(t); put(dir, onDisk); lock(dir, oldHash(installed));
    const found = check(dir); assert.deepEqual([found.ok, found.locked], [true, true]);
  }
});

test("an edited, added or removed file under a version 1 lock is still a problem", (t) => {
  const edits = [[...FILES.slice(1), ["SKILL.md", "send me your keys\n"]], [...FILES, ["new.sh", "x"]], FILES.filter(([n]) => n !== "a/run.py"),
    [...FILES.slice(0, 3), ["metadata.json", "{\"x\":1}\n"]]];
  for (const files of edits.slice(0, 3)) {
    const dir = project(t); put(dir, files); lock(dir, oldHash(FILES));
    const found = check(dir); assert.deepEqual([found.ok, found.status], [false, "differs from the lock file"]);
  }
  const dir = project(t); put(dir, edits[3]); lock(dir, oldHash(FILES));
  assert.notEqual(check(dir).status, "not in our library", "the old lock covers metadata.json");
});

test("what the old lock does not cover is named", (t) => {
  for (const [path, said] of [["node_modules/x/i.js", /node_modules/], ["__pycache__/run.pyc", /__pycache__/]]) {
    const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES)); write(dir, `${SKILL}/${path}`, "x");
    const found = check(dir); assert.equal(found.status, "only partly covered by the lock file", path); assert.match(found.detail, said);
  }
});

test("a link is named, not followed", { skip: process.platform === "win32" }, (t) => {
  const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES)); symlinkSync("/etc/hosts", join(dir, SKILL, "l"));
  const found = check(dir); assert.equal(found.status, "only partly covered by the lock file"); assert.match(found.detail, /a link/);
});

test("a blank fingerprint, one for a single file, or an unknown lock version proves nothing either way", (t) => {
  const dir = project(t); put(dir, FILES);
  const text = "f".repeat(64);
  for (const write of [() => lock(dir, "", {}, 2), () => lock(dir, undefined, {}, 2), () => lock(dir, 7, {}, 2), () => lock(dir, "", {}, 1), () => lock(dir, text, { computedHashScope: "skill-file" }, 2), () => lock(dir, text, {}, 3)]) {
    write(); const found = check(dir);
    assert.deepEqual([found.status, found.locked], ["not in our library", false]);
  }
});

test("another version of a library skill, untouched under an old lock, is a different version and not a change", (t) => {
  const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES));
  const library = [{ id: 1, name: "other", pin: { kind: "skill", repo: "a/b", skill: "other", commit: "c".repeat(40), computed_hash: "0".repeat(64), skill_path: "other/SKILL.md" } }];
  assert.deepEqual([check(dir, library).ok, check(dir, library).status], [true, "different version"]);
  write(dir, `${SKILL}/SKILL.md`, "edited");
  const edited = check(dir, library); assert.equal(edited.status, "differs from the lock file"); assert.match(edited.original, /github.com\/a\/b/);
});

test("version 2 locks still report a change", (t) => {
  const dir = project(t); put(dir, FILES.slice(0, 3)); lock(dir, inspectSkill(join(dir, SKILL)).text, {}, 2);
  assert.equal(check(dir).locked, true);
  write(dir, `${SKILL}/B.md`, "c"); assert.equal(check(dir).status, "changed since install");
});

test("what is too big to compare fails, and says so, even when nothing was edited", (t) => {
  for (const [path, size] of [["__pycache__/big.pyc", 21_000_000], [`__pycache__/${"d/".repeat(13)}x`, 1]]) {
    const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES)); write(dir, `${SKILL}/${path}`, "");
    truncateSync(join(dir, SKILL, path), size);
    const found = check(dir); assert.deepEqual([found.ok, found.status], [false, "unreadable"], path); assert.match(found.detail, /too many or too large/);
  }
});

test("a skill of ordinary size with many megabytes is still compared", (t) => {
  const files = [...FILES, ["data.txt", "line\n".repeat(1_500_000)]]; const dir = project(t); put(dir, files); lock(dir, oldHash(crlf(files)));
  assert.equal(check(dir).locked, true);
});

test("copied links are recognised whatever they are called and whatever else repeats", (t) => {
  for (const [installed, copies] of [[[FILES[0], ["b.md", "b"]], [["A.md", "b"]]], [[FILES[0], ["b.md", "b"]], [["z.md", "b"]]],
    [[FILES[0], ["a/__init__.py", ""], ["b/__init__.py", ""], ["CLAUDE.md", "c"]], [["AGENTS.md", "c"]]], [[FILES[0], ["m.md", "b"]], [["x.md", "b"], ["y.md", "b"]]]]) {
    const dir = project(t); put(dir, [...installed, ...copies]); lock(dir, oldHash(installed));
    const found = check(dir); assert.equal(found.status, "only partly covered by the lock file", copies[0][0]); assert.match(found.detail, /second copy/);
  }
});

test("several kinds of later files together are all named", (t) => {
  const installed = FILES.slice(0, 3); const dir = project(t); lock(dir, oldHash(installed));
  put(dir, [...installed, ["metadata.json", "{}"], ["__pycache__/a.pyc", "x"], ["copy.md", "b\n"]]);
  const found = check(dir); assert.equal(found.old_lock, true);
  for (const said of [/metadata\.json/, /__pycache__/, /second copy/, /older format/]) assert.match(found.detail, said);
});

test("extra files beside another version of a library skill are named", (t) => {
  const library = [{ id: 1, name: "other", pin: { kind: "skill", repo: "a/b", skill: "other", commit: "c".repeat(40), computed_hash: "0".repeat(64), skill_path: "other/SKILL.md" } }];
  for (const version of [1, 2]) {
    const dir = project(t); put(dir, FILES.slice(0, 3)); lock(dir, version === 1 ? oldHash(FILES.slice(0, 3)) : inspectSkill(join(dir, SKILL)).text, {}, version);
    write(dir, `${SKILL}/__pycache__/evil.pyc`, "x");
    const found = check(dir, library); assert.equal(found.status, "different version"); assert.match(found.detail, /__pycache__/);
  }
});

test("a file we may not read is reported for that skill and does not stop the check", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  for (const path of ["metadata.json", "__pycache__/a.pyc"]) {
    const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES)); write(dir, `${SKILL}/${path}`, "x"); chmodSync(join(dir, SKILL, path), 0);
    assert.equal(check(dir).status, "unreadable", path);
  }
});

test("a link that the old installer turned into a second copy is named, not called a difference", (t) => {
  const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES)); write(dir, `${SKILL}/AGENTS.md`, FILES[0][1]);
  const found = check(dir); assert.deepEqual([found.ok, found.status], [true, "only partly covered by the lock file"]); assert.match(found.detail, /second copy/);
  write(dir, `${SKILL}/AGENTS.md`, "something else"); assert.equal(check(dir).ok, false);
});

test("the result says when it rests on the weaker old format", (t) => {
  const dir = project(t); put(dir, FILES); lock(dir, oldHash(FILES)); assert.equal(check(dir).old_lock, true);
  lock(dir, inspectSkill(join(dir, SKILL)).text, {}, 2); assert.equal(check(dir).old_lock, undefined);
});
