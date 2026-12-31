// For each skill here: are these the files its author published, and what has the
// author changed since? Works for any skill with a public GitHub source on record.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { isAbsolute, join, posix } from "node:path";
import { LIBRARY } from "./finder.mjs";
import { isFinderFile, isOnlyCompiled } from "./fingerprint.mjs";
import { changesAfter, filesAt, shortList, skillFolders, versionsOf, withHistory } from "./history.mjs";
import { installedSkills, lockEntriesFor, readSkillsLock, requireFolder, shown } from "./project.mjs";
import { isRepository, repositoryName, sameAuthor } from "./source.mjs";

const AT_ONCE = 4;
const MAX_SOURCES = 40;
const MAX_RUN_MS = 300_000;
const MAX_NOTES = 3;
const MAX_NAMES = 10;
const MAX_PLACES = 8;
const MAX_TOTAL_BYTES = 50_000_000;
const MAX_FILES = 5_000;
const MAX_DEPTH = 12;
const CACHES = new Set(["__pycache__", "__pypackages__"]);
// Installers leave these out: metadata.json always, "_" and "." names in older versions.
const mayBeLeftOut = (path) => path.split("/").some((part) => part === "metadata.json" || /^[._]/.test(part));
const CODE = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|mts|tsx|jsx|rb|pl|php|ps1|psm1|bat|cmd|go|rs|exe|jar|lua|swift)$/i;
const FOLDER = /^(?!-)[A-Za-z0-9._@+-][A-Za-z0-9._@+ /-]{0,300}$/;
const PLAIN_PATH = /^[A-Za-z0-9._@+-]{1,60}(\/[A-Za-z0-9._@+-]{1,60}){0,8}$/;

const plainPath = (path) => (PLAIN_PATH.test(path) ? path : "[unusual name]");
const plainText = (text) => text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "?").slice(0, 100);

// The fingerprint git itself gives a file.
const gitId = (content) => createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
const unixLines = (content) => (content.includes(0) ? content : Buffer.from(content.toString("latin1").replaceAll("\r\n", "\n"), "latin1"));

const leadsOut = (path, target) => isAbsolute(target) || posix.join(posix.dirname(path), target).startsWith("..");
const isRealCache = (name, path) => CACHES.has(name) && isOnlyCompiled(path);
function filesHere(folder) {
  const files = new Map(); const caches = []; let bytes = 0;
  const walk = (dir, prefix, depth) => {
    if (depth > MAX_DEPTH) throw new Error("its folders go too deep to read");
    for (const name of readdirSync(dir)) {
      const path = join(dir, name); const stat = lstatSync(path); const shownPath = prefix + name;
      if (stat.isDirectory()) { if (isRealCache(name, path)) caches.push(shownPath); else walk(path, `${shownPath}/`, depth + 1); continue; }
      bytes += stat.isFile() ? stat.size : 0;
      if (bytes > MAX_TOTAL_BYTES || files.size >= MAX_FILES) throw new Error("it has too many or too large files to compare");
      if (stat.isSymbolicLink()) { const target = readlinkSync(path); files.set(shownPath, { link: true, leadsOut: leadsOut(shownPath, target), ids: [gitId(Buffer.from(target))] }); continue; }
      if (!stat.isFile()) { files.set(shownPath, { link: false, ids: [] }); continue; }
      if (isFinderFile(name, path)) continue;
      const content = readFileSync(path); files.set(shownPath, { link: false, ids: [gitId(content), gitId(unixLines(content))] });
    }
  };
  walk(folder, "", 0);
  return { files, caches };
}

// The installer turns a link into a copy. Links are not followed, so what sits
// under one is not compared, and a skill that has any is never called a match.
const underLink = (path, there) => path.split("/").some((_, i, parts) => there.get(parts.slice(0, i + 1).join("/"))?.link);
function verdictOn(path, file, there) {
  const original = there.get(path);
  if (original && original.link === file.link) return !file.ids.includes(original.id) ? "changed" : file.leadsOut ? "linked" : "same";
  return !file.link && underLink(path, there) ? "linked" : "changed";
}
function difference(here, there) {
  const holds = (path) => here.has(path) || [...here.keys()].some((name) => name.startsWith(`${path}/`));
  const missing = [...there].filter(([path, { link }]) => (link ? !holds(path) : !here.has(path)));
  const leftOut = ([path, { link }]) => link || mayBeLeftOut(path);
  const names = (list) => list.map(([path]) => path);
  return { missing: names(missing.filter((one) => !leftOut(one))), left_out: names(missing.filter(leftOut)),
    ...{ changed: [], linked: [] }, ...Object.groupBy(here.keys(), (path) => verdictOn(path, here.get(path), there)) };
}
const size = ({ missing, changed }) => missing.length + changed.length;

// At the top of a repository, the rest of the project is not part of the skill.
const ownFiles = (files, folder, here) => (files && folder === "." ? new Map([...files].filter(([path]) => here.has(path) || underLink(path, files))) : files);

async function closestVersion(repo, folder, here) {
  const versions = await versionsOf(repo, folder, [...here.keys()]); let best = null;
  for (const [index, version] of versions.entries()) {
    const all = await filesAt(repo, version.commit, folder);
    if (!all) continue;
    const there = ownFiles(all, folder, here); const diff = difference(here, there);
    if (!best || size(diff) < size(best.diff)) best = { index, version, there, all, diff, rest: [...all.keys()].filter((path) => !there.has(path)) };
    if (!size(diff)) break;
  }
  return best && { ...best, folder, versions };
}

const few = (paths) => paths.slice(0, MAX_NAMES).map(plainPath);
function whatChanged(before, after) {
  if (!after) return { instructions: false, code: [], code_count: 0, other: [], other_count: 0, removed: true };
  const paths = [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path)?.id !== after.get(path)?.id);
  const rest = paths.filter((path) => path !== "SKILL.md"); const code = rest.filter((path) => CODE.test(path)); const other = rest.filter((path) => !CODE.test(path));
  return { instructions: paths.includes("SKILL.md"), code: few(code), code_count: code.length, other: few(other), other_count: other.length, removed: false };
}

function recordedFolder(entry) {
  const path = typeof entry.skillPath === "string" ? entry.skillPath : "";
  if (path === "SKILL.md") return ".";
  const folder = path.endsWith("/SKILL.md") ? posix.dirname(path) : "";
  return FOLDER.test(folder) && !folder.split("/").includes("..") ? folder : null;
}

// The recorded folder may be missing, moved or wrong, so look for the files themselves too.
async function otherFolders(repo, name, here) {
  const mine = here.get("SKILL.md")?.ids ?? []; const all = [...await skillFolders(repo)];
  const same = all.filter(([, ids]) => mine.some((id) => ids.has(id))).map(([folder]) => folder);
  const named = all.map(([folder]) => folder).filter((folder) => posix.basename(folder).toLowerCase() === name.toLowerCase());
  return [...new Set([...same, ...named])].slice(0, MAX_PLACES);
}

async function findPublished(repo, name, entry, here) {
  const closer = (a, b) => (b && (!a || size(b.diff) < size(a.diff)) ? b : a);
  const recorded = recordedFolder(entry);
  let best = recorded ? await closestVersion(repo, recorded, here) : null;
  if (best && !size(best.diff)) return best;
  for (const folder of await otherFolders(repo, name, here)) if (folder !== recorded) best = closer(best, await closestVersion(repo, folder, here));
  return best;
}

// At the top of a repository every change to the project counts: which of its files
// belong to the skill is not written down anywhere.
async function sinceVersion(repo, { folder, version, versions, index, all }, notes) {
  const whole = folder === "." ? await changesAfter(repo, version.commit) : null;
  const newer = whole ? whole.count : index;
  if (!newer) return { newer: 0 };
  const latest = whole ? whole.latest : versions[0]; const files = await filesAt(repo, latest.commit, folder);
  const words = whole ? [latest] : versions.slice(0, Math.min(index, MAX_NOTES));
  return { newer, latest: latest.date, since: whatChanged(all, files?.has("SKILL.md") ? files : null),
    ...(notes ? { notes: words.map(({ date, text }) => ({ date, text: plainText(text) })) } : {}) };
}

async function describe(repo, { skill, entry, source }, { notes }) {
  const { files: here, caches } = filesHere(realpathSync(skill.full));
  const best = await findPublished(repo, skill.name, entry, here);
  if (!best) return { status: CANNOT_TELL, detail: `we could not find it in ${source}` };
  const { version, diff } = best;
  if (size(diff) && best.folder === "." && shortList(here.keys()).length < here.size) return { status: CANNOT_TELL, detail: "it is a whole repository with too many files to find its version" };
  const notCompared = [...diff.linked, ...caches]; const listed = notCompared.length ? { not_compared: few(notCompared), not_compared_count: notCompared.length } : {};
  if (!size(diff) && diff.linked.length) return { status: CANNOT_TELL, ...listed,
    detail: `${diff.linked.length} of its ${here.size} files come from links in the source, which this does not follow: ${few(diff.linked).join(", ")}${diff.linked.length > MAX_NAMES ? " and more" : ""}. The others match its version of ${version.date}` };
  const differs = [...diff.changed, ...diff.missing];
  return {
    status: differs.length ? NOT_PUBLISHED : AS_PUBLISHED, published: version.date, commit: version.commit, ...(await sinceVersion(repo, best, notes)),
    ...(differs.length ? { differs: few(differs), differs_count: differs.length, files_here: here.size, same_files: here.size - diff.changed.length } : {}),
    ...(diff.left_out.length ? { not_installed: few(diff.left_out), not_installed_count: diff.left_out.length } : {}),
    ...listed,
    ...(best.folder === "." ? { whole_repository: true, not_here: few(best.rest), not_here_count: best.rest.length } : {}),
    link: `https://github.com/${source}/commits/HEAD/${best.folder === "." ? "" : best.folder.split("/").map(encodeURIComponent).join("/")}`,
  };
}

export const AS_PUBLISHED = "as published";
export const NOT_PUBLISHED = "not as published";
export const CANNOT_TELL = "cannot tell";

// Where a skill came from: its lock entry, or for a name in our library the author we know.
function originOf(skill, lock, library) {
  const known = library.find((e) => e.pin.kind === "skill" && e.pin.skill === skill.name)?.pin;
  const entry = lockEntriesFor(lock, skill.name)[0];
  if (!entry && known) return { entry: { skillPath: known.skill_path }, source: known.repo };
  if (!entry) return { why: "there is no record of where it came from" };
  const source = repositoryName(entry.source);
  if (!isRepository(source) || (entry.sourceType ?? "github") !== "github") return { why: "it did not come from a public GitHub repository" };
  return { entry, source, ...(known && !sameAuthor(known.repo, source) ? { original_author: known.repo } : {}) };
}

async function describeAll(source, wanted, options) {
  const failed = (error) => ({ status: CANNOT_TELL, detail: error.code ? `its files could not be read (${error.code})` : error.message });
  try {
    return await withHistory(source, options, async (repo) => {
      const done = [];
      for (const one of wanted) done.push([one, await describe(repo, one, options).catch(failed)]);
      return done;
    });
  } catch (error) { return wanted.map((one) => [one, failed(error)]); }
}

async function inTurns(jobs, atOnce) {
  const results = []; const waiting = [...jobs.entries()];
  const worker = async () => { for (let next = waiting.shift(); next; next = waiting.shift()) results[next[0]] = await next[1](); };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return results;
}

export async function findChanges(project, { library = LIBRARY, ...options } = {}) {
  requireFolder(project);
  const lock = readSkillsLock(project);
  const skills = [...new Map(installedSkills(project).map((s) => [`${s.name}\0${realpathSync(s.full)}`, s])).values()];
  const all = skills.map((skill) => ({ skill, ...originOf(skill, lock, library) }));
  const bySource = Map.groupBy(all.filter((one) => one.source), (one) => one.source.toLowerCase());
  const limits = { deadline: Date.now() + MAX_RUN_MS, ...options };
  const jobs = [...bySource.values()].map((wanted, i) => async () => (i < MAX_SOURCES ? describeAll(wanted[0].source, wanted, limits)
    : wanted.map((one) => [one, { status: CANNOT_TELL, detail: `too many different sources; only the first ${MAX_SOURCES} were read` }])));
  const found = new Map((await inTurns(jobs, AT_ONCE)).flat());
  return { results: all.map((one) => ({ name: shown(one.skill.name), path: one.skill.path, ...(one.source ? { source: one.source } : {}),
    ...(one.original_author ? { original_author: one.original_author } : {}), ...(found.get(one) ?? { status: CANNOT_TELL, detail: one.why }) })) };
}
