// Does a skill folder still match its entry in skills-lock.json?
// Version 2 (skills CLI 1.8 and later) holds the `text` fingerprint from fingerprint.mjs.
// Version 1 (1.4 to 1.7) holds another one: file names in localeCompare order, each
// followed by its bytes. It counts line endings, so Git on Windows alone changes it.
// It also counts metadata.json and Python caches, and leaves out links and node_modules.
// It was taken from the source, before the installer dropped metadata.json, so an
// untouched skill that came with one never matches; we cannot rebuild those bytes.
// Nothing separates a name from its bytes, so a careful rename or merge can hide.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isFinderFile } from "./fingerprint.mjs";

export const MATCH = { SAME: "same", DIFFERENT: "different", TOO_BIG: "too big", FORBIDDEN: "forbidden" };
const MAX_TOTAL_BYTES = 20_000_000;
const MAX_COPIES_TRIED = 20;
// Reading a file costs about as much as hashing this many bytes.
const COST_PER_FILE = 1_000;
const MAX_WORK = 2_000_000_000;
const MAX_FILES = 20_000;
const MAX_DEPTH = 12;
const FINGERPRINT = /^[0-9a-f]{64}$/i;
const LEFT_OUT = new Set([".git", "node_modules"]);
const PYTHON_CACHES = new Set(["__pycache__", "__pypackages__"]);
// Noted by inspectSkill; no fingerprint of either version covers these.
const NEVER_COVERED = new Set(["an empty folder", "a file with special permissions"]);

const FINDER_FILE = "a Finder file";
const SECOND_COPY = "a second copy of a file";

class TooBig extends Error {}

// Null when the entry holds nothing we can compare: the official tool writes an
// empty fingerprint when it converts an old lock file and cannot find the skill.
export function lockedFingerprint(lock, entry) {
  const hash = entry?.computedHash;
  if (![1, 2].includes(lock?.version) || entry?.computedHashScope !== undefined) return null;
  return typeof hash === "string" && FINGERPRINT.test(hash) ? hash.toLowerCase() : null;
}

// `later` marks what often appears after an install, so it may be missing from the lock.
function laterFile(name, path, inCache) {
  if (inCache) return "a __pycache__ folder";
  if (name === "metadata.json") return "a metadata.json file";
  return isFinderFile(name, path) ? FINDER_FILE : null;
}

function walk(folder, prefix, depth, inCache, found) {
  if (depth > MAX_DEPTH) throw new TooBig();
  for (const name of readdirSync(folder)) {
    const path = join(folder, name); const stat = lstatSync(path);
    if (found.files.length + found.uncovered.size > MAX_FILES) throw new TooBig();
    if (stat.isDirectory()) {
      if (LEFT_OUT.has(name)) found.uncovered.add(`a ${name} folder`);
      else walk(path, `${prefix}${name}/`, depth + 1, inCache || PYTHON_CACHES.has(name), found);
    } else if (stat.isSymbolicLink()) found.uncovered.add("a link");
    else if (!stat.isFile()) found.uncovered.add("a special file");
    else {
      found.bytes += stat.size;
      if (found.bytes > MAX_TOTAL_BYTES) throw new TooBig();
      found.files.push({ name: prefix + name, path, later: laterFile(name, path, inCache) });
    }
  }
}

const CR = 13; const LF = 10;
const isBinary = (content) => content.includes(0);
function unixLines(content) {
  if (isBinary(content) || !content.includes("\r\n")) return content;
  const out = Buffer.allocUnsafe(content.length); let end = 0;
  for (let i = 0; i < content.length; i++) if (content[i] !== CR || content[i + 1] !== LF) out[end++] = content[i];
  return out.subarray(0, end);
}
function windowsLines(unix) {
  if (isBinary(unix) || !unix.includes(LF)) return unix;
  let lines = 0; for (const byte of unix) if (byte === LF) lines++;
  const out = Buffer.allocUnsafe(unix.length + lines); let end = 0;
  for (const byte of unix) { if (byte === LF) out[end++] = CR; out[end++] = byte; }
  return out;
}

function withContents(file) {
  const content = readFileSync(file.path); const unix = unixLines(content);
  return { ...file, contents: [content, unix, windowsLines(unix)], digest: createHash("sha256").update(content).digest("hex") };
}
const LINE_ENDINGS = [0, 1, 2]; // as on disk, all Unix, all Windows
function fingerprint(files, ending) {
  const hash = createHash("sha256");
  for (const { name, contents } of files) hash.update(name).update(contents[ending]);
  return hash.digest("hex");
}

const subsets = (kinds) => kinds.reduce((sets, kind) => [...sets, ...sets.map((set) => [...set, kind])], [[]]);

// The old installer turned links inside a skill into copies but left them out of
// the fingerprint. We cannot see which of two equal files was the link, so try
// each one, then all but the first or last of each group. SKILL.md is never one.
function possibleCopies(files) {
  const groups = Map.groupBy(files.filter((file) => !file.later), (file) => file.digest);
  const repeated = [...groups.values()].filter((group) => group.length > 1);
  const allBut = (kept) => repeated.flatMap((group) => {
    const original = group.find((file) => file.name === "SKILL.md") ?? group.at(kept);
    return group.filter((file) => file !== original);
  });
  const single = repeated.flat().filter((file) => file.name !== "SKILL.md").slice(0, MAX_COPIES_TRIED).map((file) => [file]);
  return repeated.length ? [[], ...single, allBut(0), allBut(-1)] : [[]];
}

// What may be missing from the lock without an edit. Nothing missing goes first.
function* guesses(files) {
  const kinds = [...new Set(files.map((file) => file.later).filter(Boolean))];
  for (const copies of possibleCopies(files)) for (const added of subsets(kinds))
    yield { left: files.filter((file) => !added.includes(file.later) && !copies.includes(file)), added: [...added, ...(copies.length ? [SECOND_COPY] : [])] };
}

// Stops at a fixed amount of work. Giving up counts as different, so it never hides an edit.
function findMatch(files, locked) {
  let work = 0;
  for (const { left, added } of guesses(files)) for (const ending of LINE_ENDINGS) {
    work += left.reduce((sum, { contents }) => sum + contents[ending].length + COST_PER_FILE, 0);
    if (work > MAX_WORK) return null;
    if (fingerprint(left, ending) === locked) return added;
  }
  return null;
}

// What we cannot finish reading must not pass, or a huge file would hide an edit.
function compareOld(folder, locked, seen) {
  try { return compareFiles(folder, locked, seen); }
  catch (error) {
    if (error instanceof TooBig) return { match: MATCH.TOO_BIG, uncovered: [] };
    if (["EACCES", "EPERM"].includes(error.code)) return { match: MATCH.FORBIDDEN, uncovered: [] };
    throw error;
  }
}

function compareFiles(folder, locked, seen) {
  const found = { files: [], bytes: 0, uncovered: new Set(seen.odd.filter((odd) => NEVER_COVERED.has(odd))) };
  walk(realpathSync(folder), "", 0, false, found);
  const files = found.files.sort((a, b) => a.name.localeCompare(b.name)).map(withContents);
  const added = findMatch(files, locked);
  if (!added) return { match: MATCH.DIFFERENT, uncovered: [] };
  return { match: MATCH.SAME, uncovered: [...found.uncovered, ...added.filter((what) => what !== FINDER_FILE)] };
}

export const uncoveredBy = ({ odd, cache }) => [...odd, ...(cache ? ["a __pycache__ folder"] : [])];

export function compareWithLock(folder, seen, version, locked) {
  if (version === 1) return compareOld(folder, locked, seen);
  return { match: locked === seen.text ? MATCH.SAME : MATCH.DIFFERENT, uncovered: uncoveredBy(seen) };
}
