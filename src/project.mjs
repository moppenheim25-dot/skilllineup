// pin / check / undo for one project folder.
//
// The lineup file is written by us but anyone can edit it, so it is only trusted
// for entry numbers and for what existed before. Names, versions and
// fingerprints always come from the library shipped in this package, and undo
// deletes a skill folder only when its files are exactly the tested version.
import { existsSync, lstatSync, readFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { copyBeside, lockEntries } from "./beside.mjs";
import { LIBRARY } from "./finder.mjs";
import { inspectSkill } from "./fingerprint.mjs";
import { GH_NOTE, fromGh } from "./ghskill.mjs";
import { MATCH, compareWithLock, lockedFingerprint, uncoveredBy } from "./oldlock.mjs";
import { isPythonTool, pipxInstall, RESTORE_SKILLS, REVOCATIONS, VERSION, pinCommand, revocationFor } from "./pins.mjs";
import { sameAuthor, shownSource } from "./source.mjs";
import { PACKAGE_MANAGERS } from "./stack.mjs";

const LINEUP_FILE = "skill-lineup.lock.json";
const SKILLS_LOCK = "skills-lock.json";
const SKILL_FOLDERS = [".agents/skills", ".claude/skills"];
const SKILLS_LOCK_VERSION = 2;
const OLD_LOCK_VERSION = 1; // never written; see beside.mjs
const REMOVED = ".skill-lineup-removed"; // where undo puts what beside.mjs copied
const MAX_JSON_BYTES = 5_000_000;
// Things an install may create, deepest first, so undo can leave no empty shells.
const OUR_PATHS = [".agents/skills", ".agents", ".claude/skills", ".claude"];

// --- Files. What they hold never reaches a message: the reader may be an agent.
const statOf = (path) => lstatSync(path, { throwIfNoEntry: false });
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function readJsonIf(path) {
  const stat = statOf(path); const name = basename(path);
  if (!stat) return null;
  if (stat.isSymbolicLink()) throw new Error(`${name} is a link, so it was not read`);
  if (!stat.isFile() || stat.size > MAX_JSON_BYTES) throw new Error(`${name} is not a normal file, so it was not read`);
  let value;
  try { value = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")); } catch { throw new Error(`${name} is not valid JSON`); }
  if (!isPlainObject(value)) throw new Error(`${name} does not hold a JSON object`);
  return value;
}
export function requireFolder(project) {
  if (!statSync(project, { throwIfNoEntry: false })?.isDirectory()) throw new Error("there is no such project folder");
}
function refuseLink(path) {
  if (statOf(path)?.isSymbolicLink()) throw new Error(`refusing to write ${basename(path)}: it is a link`);
}
function writeJson(path, value) {
  refuseLink(path);
  const draft = `${path}.${process.pid}.tmp`;
  writeFileSync(draft, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  renameSync(draft, path);
}
export function readSkillsLock(project) {
  const lock = readJsonIf(join(project, SKILLS_LOCK));
  if (!lock) return null;
  if (!isPlainObject(lock.skills ?? {})) throw new Error(`${SKILLS_LOCK} has no usable skills list`);
  return { ...lock, skills: lock.skills ?? {} };
}
const lockedHash = (lock, name) => (lock && Object.hasOwn(lock.skills, name) ? lock.skills[name]?.computedHash : undefined);

// --- What is installed ----------------------------------------------------------
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;
export const shown = (name) => (PLAIN_NAME.test(name) ? name : "[unusual name]");
// statSync, not existsSync: a folder we may not read must stop us, not look empty.
const folderNames = (project, folder) => (statSync(join(project, folder), { throwIfNoEntry: false }) ? readdirSync(join(project, folder)) : []);
export const installedSkills = (project) => SKILL_FOLDERS.flatMap((folder) => folderNames(project, folder)
  .map((name) => ({ name, path: `${folder}/${shown(name)}`, full: join(project, folder, name) }))
  .filter(({ full }) => existsSync(join(full, "SKILL.md")) || isUnreadable(full)));
// Other agents' own folders. We say that we skipped them instead of staying silent.
const OTHER_FOLDERS = [".cursor/skills", ".codex/skills", ".gemini/skills", ".github/skills", ".windsurf/skills"];
const foldersWithoutSkill = (project) => SKILL_FOLDERS.flatMap((folder) => folderNames(project, folder).map((name) => join(project, folder, name)))
  .filter((full) => statOf(full)?.isDirectory() && !isUnreadable(full) && !existsSync(join(full, "SKILL.md"))).length;
function isUnreadable(folder) {
  try { if (statSync(folder).isDirectory()) readdirSync(folder); return false; }
  catch (error) { return ["EACCES", "EPERM"].includes(error.code); }
}

// Some entries use other packages on Next.js; go by what the project has.
function packagesOf({ pin }, declared) {
  const onlyNext = (pin.next_packages ?? []).filter((p) => !(pin.packages ?? []).some((q) => q.name === p.name));
  return (onlyNext.some((p) => declared.includes(p.name)) ? pin.next_packages : pin.packages) ?? [];
}

function declaredPackages(project) {
  const { dependencies, devDependencies } = readJsonIf(join(project, "package.json")) ?? {};
  return [dependencies, devDependencies].filter(isPlainObject).flatMap(Object.keys).filter((name) => name.length <= MAX_PACKAGE_NAME && PACKAGE_NAME.test(name));
}

// Some entries cover a family of packages: @fontsource-variable/<family>.
function packageNames(pinned, declared) {
  const at = pinned.indexOf("<");
  return at < 0 ? [pinned] : [...new Set(declared.filter((name) => name.startsWith(pinned.slice(0, at))))];
}
const MAX_PACKAGE_NAME = 60;
const PACKAGE_NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
const EXACT_VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const isTested = (seen, pin) => seen.text === pin.computed_hash && !seen.odd.length;

// --- pin ----------------------------------------------------------------------
function entriesFor(ids, library, revocations) {
  return [...new Set(ids)].map((id) => {
    const entry = library.find((e) => e.id === id);
    if (!entry) throw new Error(`unknown entry id: ${id}`);
    const revoked = revocationFor(entry, revocations);
    if (revoked) throw new Error(`${entry.name} is revoked: ${revoked.reason ?? "no reason recorded"}`);
    if (entry.pin.kind === "blocked") throw new Error(`${entry.name} could not be tested, so there is no version to pin`);
    if (isPythonTool(entry)) throw new Error(`${entry.name} is a Python tool that installs for the whole computer, so there is nothing in a project to pin. To get the tested version, run: ${pipxInstall(entry)}`);
    return entry;
  });
}

// macOS and Windows treat Demo and demo as one folder, so compare without case.
function refuseTakeover(project, { pin }, lock) {
  for (const folder of SKILL_FOLDERS)
    for (const name of folderNames(project, folder).filter((n) => n.toLowerCase() === pin.skill.toLowerCase())) {
      const full = join(project, folder, name);
      if (name === pin.skill && existsSync(join(full, "SKILL.md")) && isTested(inspectSkill(full), pin)) continue;
      throw new Error(`you already have something at ${folder}/${pin.skill}, and it is not the tested version. Move or rename it first; nothing was changed.`);
    }
  const locked = lockedHash(lock, pin.skill);
  if (locked !== undefined && locked !== pin.computed_hash)
    throw new Error(`${SKILLS_LOCK} already locks "${pin.skill}" to another version. Remove that entry first; nothing was changed.`);
}

// Where the skills CLI (1.13.1) puts a skill of this name. Null: a name it treats in a way we do not copy.
// Trimmed by hand: /[.-]+$/ takes quadratic time on a long key, and the key comes from the lock file.
const isEdge = (char) => char === "." || char === "-";
function installFolder(name) {
  const plain = name.toLowerCase().normalize("NFC").replace(/[^a-z0-9._]+/g, "-");
  let start = 0; let end = plain.length;
  while (start < end && isEdge(plain[start])) start++;
  while (end > start && isEdge(plain[end - 1])) end--;
  return plain.slice(start, end) || null;
}

// The skills installer restores every skill in the lock file, not only the new
// ones. So an edit to any of them would be lost without a word, and an entry
// somebody planted in a shared repo would be fetched along with ours.
function refuseSideEffects(project, lock, library, revocations) {
  for (const key of Object.keys(lock.skills)) {
    const locked = lockedHash(lock, key); const target = installFolder(key);
    const there = SKILL_FOLDERS.flatMap((folder) => folderNames(project, folder).filter((n) => n.toLowerCase() === target)
      .map((n) => ({ path: `${folder}/${shown(n)}`, full: join(project, folder, n) })));
    for (const { path, full } of there) {
      const seen = inspectSkill(full);
      if (seen.text !== locked || seen.odd.length)
        throw new Error(`${path} was changed after it was installed, and installing would overwrite those changes. Copy it under another name or remove its entry from ${SKILLS_LOCK} first; nothing was changed.`);
    }
    const tested = typeof locked === "string" && library.some((e) => e.pin.computed_hash === locked && !revocationFor(e, revocations));
    if (!there.length && !tested)
      throw new Error(`${SKILLS_LOCK} also lists "${shown(key)}", which is not installed here and is not a version we tested. The installer would fetch it too. If you trust it, install it first; if not, remove its entry. Nothing was changed.`);
  }
}

export function pinSkills(project, ids, { library = LIBRARY, revocations = REVOCATIONS, fetch } = {}) {
  requireFolder(project);
  for (const file of [LINEUP_FILE, SKILLS_LOCK]) refuseLink(join(project, file));
  const entries = entriesFor(ids, library, revocations);
  const skills = entries.filter((e) => e.pin.kind === "skill");
  const skillsLock = readSkillsLock(project) ?? { version: SKILLS_LOCK_VERSION, skills: {} };
  const beside = skills.length > 0 && skillsLock.version === OLD_LOCK_VERSION;
  if (skills.length && !beside && skillsLock.version !== SKILLS_LOCK_VERSION) throw new Error(`${SKILLS_LOCK} is not in the version ${SKILLS_LOCK_VERSION} format or the older version ${OLD_LOCK_VERSION}. Nothing was changed. Keep that file: it is the only record check has for your other skills.`);
  if (!beside) {
    for (const entry of skills) refuseTakeover(project, entry, skillsLock);
    if (skills.length) refuseSideEffects(project, skillsLock, library, revocations);
  }
  readLineup(project); // a record we cannot read stops us before anything happens
  const pathsNow = [...OUR_PATHS, SKILLS_LOCK].filter((path) => existsSync(join(project, path)));

  // Read again when writing: a download takes long enough for another run to finish.
  const record = (copied = []) => {
    const previous = readLineup(project);
    const pinnedBefore = new Set((previous?.ids ?? []).map((id) => library.find((e) => e.id === id)?.pin.skill).filter(Boolean));
    const lockedBefore = skills.map((e) => e.pin.skill).filter((name) => !pinnedBefore.has(name) && Object.hasOwn(skillsLock.skills, name));
    const allCopied = [...new Set([...(previous?.copied ?? []), ...copied])];
    writeJson(join(project, LINEUP_FILE), {
      lineup_version: 2, written_by: `skilllineup@${VERSION}`, ids: [...new Set([...(previous?.ids ?? []), ...entries.map((e) => e.id)])],
      skills_before: [...new Set([...(previous?.skills_before ?? []), ...installedSkills(project).map((s) => s.name).filter((name) => !pinnedBefore.has(name))])],
      locked_before: [...new Set([...(previous?.locked_before ?? []), ...lockedBefore])],
      packages_before: previous?.packages_before ?? declaredPackages(project),
      paths_before: previous?.paths_before ?? pathsNow,
      ...(allCopied.length ? { copied: allCopied } : {}),
    });
  };
  const pinned = entries.map((e) => e.name);
  if (beside) {
    const isListed = (name) => lockEntriesFor(skillsLock, name).length > 0;
    return { pinned, skills: 0, also: [], copied: copyBeside(project, skills, { isListed, record, fetch }) };
  }
  const added = lockEntries(skills);
  record();
  if (skills.length) writeJson(join(project, SKILLS_LOCK), { ...skillsLock, skills: { ...skillsLock.skills, ...added } });
  const also = Object.keys(skillsLock.skills).filter((name) => !Object.hasOwn(added, name)).map(shown);
  return { pinned, skills: skills.length, also: skills.length ? also : [] };
}

const strings = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);
function readLineup(project) {
  const lineup = readJsonIf(join(project, LINEUP_FILE));
  if (!lineup) return null;
  if (lineup.lineup_version !== 2) throw new Error(`${LINEUP_FILE} was written by an older version. Delete it and pin again.`);
  return { ids: [...new Set((Array.isArray(lineup.ids) ? lineup.ids : []).filter(Number.isInteger))], skills_before: strings(lineup.skills_before), locked_before: strings(lineup.locked_before),
    packages_before: strings(lineup.packages_before), paths_before: strings(lineup.paths_before), copied: strings(lineup.copied) };
}

// Built from our own library, never from the disk.
const originalOf = ({ pin }) => `https://github.com/${pin.repo}/tree/${pin.commit}/${dirname(pin.skill_path)}`;

// --- check ----------------------------------------------------------------------
export const UNKNOWN = "not in our library";
export const OTHER_SOURCE = "from another source";
export const PARTLY_LOCKED = "only partly covered by the lock file";
const PROBLEMS = new Set(["revoked", "changed since install", "differs from the lock file", "not the pinned version", "extra files", "unreadable", "wrong package", "not the tested version", "not installed", "unchecked Python cache", "not what the lock file claims"]);

// The skills CLI compares files with the lock file only, so editing both fools it.
// The folder counts too: one commit can hold several variants of a skill.
function claimsTestedCommit(lock, name, { pin }) {
  const same = (value, tested) => typeof value === "string" && value.toLowerCase() === tested.toLowerCase();
  return lockEntriesFor(lock, name).some((entry) => same(entry?.commit, pin.commit) && sameAuthor(entry.source, pin.repo) && entry.skillPath === pin.skill_path);
}
// The lock may say "My Skill" for the folder my-skill. The exact name goes first.
export function lockEntriesFor(lock, name) {
  const target = installFolder(name);
  const keys = Object.keys(lock?.skills ?? {}).filter((key) => key === name || (target && installFolder(key) === target));
  return keys.sort((a, b) => (b === name) - (a === name)).map((key) => lock.skills[key]);
}

function alsoThere(compared, seen) {
  const extra = compared?.uncovered ?? uncoveredBy(seen);
  return extra.length ? `. It also holds ${extra.join(", ")}, which nobody checked` : "";
}

// Older lock files also go out of step without an edit, so there we claim less.
function differsFromLock({ version }) {
  if (version !== 1) return { status: "changed since install", detail: "the files differ from what was installed. Read the changes before you use it." };
  return { status: "differs from the lock file", detail: `${SKILLS_LOCK} is in the older format, which can also be out of step after an update or a partial commit, or because the installer left a file out. Compare the files with the original before you use it.` };
}

function skillStatus({ name, full }, { library, lock, pinned, revocations, ghInstalls }) {
  const onDisk = inspectSkill(full);
  const direct = onDisk.text && library.find((e) => e.pin.computed_hash === onDisk.text);
  const gh = !direct && onDisk.text ? fromGh(full, library, ghInstalls) : null;
  const { seen, match } = gh ? { seen: gh.seen, match: gh.entry } : { seen: onDisk, match: direct };
  const known = match || library.find((e) => e.pin.skill === name);
  const revoked = known && revocationFor(known, revocations);
  if (revoked) return { status: "revoked", detail: revoked.reason ?? "no reason recorded" };
  if (!seen.text) return { status: "unreadable", detail: seen.odd.join(", ") };
  const pinnedHere = pinned.find((e) => e.pin.skill === name);
  if (pinnedHere && pinnedHere !== match) return { status: "not the pinned version", detail: "you pinned the tested version, and these files are different. Read them before you use it.", original: originalOf(pinnedHere) };
  const locked = lockedFingerprint(lock, lockEntriesFor(lock, name)[0]);
  const compared = !match && locked ? compareWithLock(full, seen, lock.version, locked) : null;
  if (compared?.match === MATCH.TOO_BIG) return { status: "unreadable", detail: `too many or too large files to compare with ${SKILLS_LOCK}` };
  if (compared?.match === MATCH.FORBIDDEN) return { status: "unreadable", detail: "you do not have permission to read all of it" };
  if (compared?.match === MATCH.DIFFERENT) return { ...differsFromLock(lock), ...(known ? { original: originalOf(known) } : {}) };
  if (match && seen.odd.length) return { status: "extra files", detail: `the tested version, plus something nobody checked: ${seen.odd.join(", ")}` };
  if (match && seen.cache) return { status: "unchecked Python cache", detail: "the tested version, plus a __pycache__ folder. Python makes one when a script runs, but a planted one can run other code. Delete that folder (nothing is lost) and check again" };
  if (match && match.pin.raw_hash && match.pin.raw_hash !== seen.raw) return { status: "different line endings", detail: "same text as the tested version, but the line endings changed. Git on Windows does this; it can also break scripts" };
  if (match) return { status: "tested version", detail: `files match what we tested on ${match.verification?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "an unrecorded date"}${gh ? GH_NOTE : ""}` };
  if (known && claimsTestedCommit(lock, name, known)) return { status: "not what the lock file claims",
    detail: `${SKILLS_LOCK} says this is the commit we tested, but the files are not from that commit. Somebody changed them and the lock file. Do not use it until you have read the changes.`, original: originalOf(known) };
  const from = lockEntriesFor(lock, name)[0]?.source;
  if (known && from !== undefined && !sameAuthor(from, known.pin.repo)) return { status: OTHER_SOURCE,
    detail: `same name as one we tested by ${known.pin.repo}, but ${SKILLS_LOCK} says this one came from ${shownSource(from)}. A bundle or an official copy can explain that. If you wanted the original, this may not be it` + alsoThere(compared, seen), original: originalOf(known) };
  if (known) return { status: "different version", detail: "same name as one we tested, but different files. That can be an ordinary update, or somebody's edit: compare them with the original" + alsoThere(compared, seen), original: originalOf(known) };
  if (compared?.uncovered.length) return { status: PARTLY_LOCKED,
    ...(lock.version === 1 ? { old_lock: true } : {}),
    detail: `we have not tested it. ${lock.version === 1 ? "No difference found in the rest, though its older format can miss a renamed or removed file" : "Its text is the same as when installed"}, but ${SKILLS_LOCK} does not cover ${compared.uncovered.join(", ")}` };
  if (compared && lock.version === 1) return { status: UNKNOWN, locked: true, old_lock: true, detail: `no difference found, going by ${SKILLS_LOCK}, but its older format can miss a renamed or removed file; we have not tested it` };
  if (compared) return { status: UNKNOWN, locked: true, detail: `same as when installed, going by ${SKILLS_LOCK}; we have not tested it` };
  return { status: UNKNOWN, locked: false, detail: "we have not tested it, and there is no lock entry we can compare with, so a change would not be noticed" };
}

// Workspaces keep shared packages, and the lock file, in a folder above.
const MAX_PARENTS = 6;
function andParents(project) {
  const folders = [realpathSync(project)];
  while (folders.length <= MAX_PARENTS && dirname(folders.at(-1)) !== folders.at(-1)) folders.push(dirname(folders.at(-1)));
  return folders;
}
function packageManager(project) {
  for (const folder of andParents(project))
    for (const [name, { locks }] of Object.entries(PACKAGE_MANAGERS)) if (locks.some((file) => existsSync(join(folder, file)))) return PACKAGE_MANAGERS[name];
  return PACKAGE_MANAGERS.npm;
}

function packageStatus(project, name, version) {
  const home = andParents(project).find((folder) => existsSync(join(folder, "node_modules", name, "package.json")));
  const installed = home && readJsonIf(join(home, "node_modules", name, "package.json"));
  if (!installed) return { status: "not installed", detail: `expected ${version ?? "any version"}` };
  if (installed.name !== name) return { status: "wrong package", detail: "a different package is installed under this name" };
  const found = EXACT_VERSION.test(installed.version) ? installed.version : "another version";
  if (!version) return { status: "not pinned", detail: `${found} installed; no tested version recorded` };
  return found === version ? { status: "tested version", detail: `${version} (version number only)` }
    : { status: "not the tested version", detail: `${found} installed, ${version} tested` };
}

export function checkProject(project, { library = LIBRARY, revocations = REVOCATIONS, ghInstalls } = {}) {
  requireFolder(project);
  const lineup = readLineup(project);
  const pinned = (lineup?.ids ?? []).flatMap((id) => library.filter((e) => e.id === id));
  const context = { library, revocations, pinned, ghInstalls, lock: readSkillsLock(project) };
  const seen = new Map(installedSkills(project).map((s) => [`${s.name}\0${realpathSync(s.full)}`, s]));
  const skills = [...seen.values()].map((s) => ({ kind: "skill", name: shown(s.name), path: s.path, ...skillStatus(s, context) }));
  const missing = pinned.filter((e) => e.pin.kind === "skill" && !skills.some((s) => s.name === e.pin.skill))
    .map((e) => ({ kind: "skill", name: e.pin.skill, status: "not installed",
      detail: `pinned, not installed yet. Run: ${context.lock?.version === OLD_LOCK_VERSION ? pinCommand([e.id]) : RESTORE_SKILLS}` }));
  const declared = declaredPackages(project);
  const packages = pinned.flatMap((e) => {
    const revoked = revocationFor(e, revocations);
    return packagesOf(e, declared).flatMap((p) => packageNames(p.name, declared).map((name) => ({ kind: "package", name,
      ...(revoked ? { status: "revoked", detail: revoked.reason ?? "no reason recorded" } : packageStatus(project, name, p.version)) })));
  });
  const results = [...skills, ...missing, ...packages];
  return { ok: !results.some((r) => PROBLEMS.has(r.status)), results: results.map((r) => ({ ...r, problem: PROBLEMS.has(r.status) })),
    without_skill_file: foldersWithoutSkill(project), not_checked: OTHER_FOLDERS.filter((folder) => existsSync(join(project, folder))) };
}

// --- undo -----------------------------------------------------------------------
function skillPaths(project, { pin }, before) {
  return SKILL_FOLDERS.flatMap((folder) => {
    const path = `${folder}/${pin.skill}`; const full = join(project, path);
    if (!statOf(full) || !folderNames(project, folder).includes(pin.skill)) return [];
    const keep = (why) => [{ path, keep: why }];
    const home = realpathSync(dirname(full)); const root = realpathSync(project);
    if (home !== join(root, folder) && SKILL_FOLDERS.some((other) => home === join(root, other))) return []; // the same folder, already covered
    if (home !== join(root, folder)) return keep("its folder is a link to somewhere else");
    if (before.some((name) => name.toLowerCase() === pin.skill.toLowerCase())) return [{ path, keep: "you had it before pinning", yours: true }];
    if (!existsSync(join(full, "SKILL.md"))) return keep("it has no SKILL.md");
    const seen = inspectSkill(full);
    if (!isTested(seen, pin) || (pin.raw_hash && seen.raw !== pin.raw_hash)) return keep("its files are not exactly the tested version, so they may be yours");
    return [{ path, full }];
  });
}

export function planUndo(project, { library = LIBRARY } = {}) {
  requireFolder(project);
  const lineup = readLineup(project);
  if (!lineup) throw new Error(`no ${LINEUP_FILE} here, so there is nothing to undo`);
  const skillsLock = readSkillsLock(project); // read now, so a broken file stops undo before anything is removed
  const entries = lineup.ids.flatMap((id) => library.filter((e) => e.id === id));
  const oldLock = skillsLock?.version === OLD_LOCK_VERSION;
  // What we copied in is moved aside, never deleted. Beside an old lock we touch nothing else.
  const paths = entries.filter((e) => e.pin.kind === "skill").flatMap((e) => skillPaths(project, e, lineup.skills_before)).map((p) => {
    if (p.keep) return p;
    if (lineup.copied.includes(p.path)) return { ...p, aside: true };
    return oldLock ? { path: p.path, keep: "we did not copy it there", yours: true } : p;
  });
  const declared = declaredPackages(project);
  const packages = [...new Set(entries.flatMap((e) => packagesOf(e, declared).flatMap((p) => packageNames(p.name, declared))))].filter((n) => declared.includes(n));
  const added = packages.filter((n) => !lineup.packages_before.includes(n));
  // An edited skill keeps its record, so check still reports it.
  const edited = new Set(paths.filter((p) => p.keep && !p.yours).map((p) => basename(p.path)));
  const unlock = oldLock ? [] : entries.filter((e) => e.pin.kind === "skill" && !edited.has(e.pin.skill) && !lineup.locked_before.includes(e.pin.skill) &&
    lockedHash(skillsLock, e.pin.skill) === e.pin.computed_hash).map((e) => e.pin.skill);
  return { unlock, still_pinned: entries.filter((e) => edited.has(e.pin.skill)).map((e) => e.id),
    remove: paths.filter((p) => !p.keep), keep: paths.filter((p) => p.keep), lineup, skillsLock,
    commands: added.length ? [`${packageManager(project).remove} ${added.join(" ")}`] : [],
    had_before: packages.filter((n) => lineup.packages_before.includes(n)),
    copied_in: entries.filter((e) => ["registry", "scaffold"].includes(e.pin.kind)).map((e) => e.name) };
}

export function applyUndo(project, options = {}) {
  const plan = planUndo(project, options);
  // Links first: once the real folder is gone they no longer resolve.
  const isLink = ({ full }) => statOf(full).isSymbolicLink();
  const remove = [...plan.remove.filter(isLink), ...plan.remove.filter((p) => !isLink(p))]
    .map((p) => { if (p.aside) return { ...p, moved_to: moveAside(project, p.full) }; rmSync(p.full, { recursive: true }); return p; });
  if (plan.unlock.length) forgetSkills(project, plan, new Set(plan.unlock));
  if (plan.remove.length) removeEmptyFolders(project, plan);
  if (plan.still_pinned.length) writeJson(join(project, LINEUP_FILE), { lineup_version: 2, written_by: `skilllineup@${VERSION}`, ...plan.lineup, ids: plan.still_pinned });
  else rmSync(join(project, LINEUP_FILE));
  return { ...plan, remove };
}

function moveAside(project, full) {
  const holding = join(project, REMOVED);
  refuseLink(holding);
  mkdirSync(holding, { recursive: true });
  if (!statOf(join(holding, ".gitignore"))) writeFileSync(join(holding, ".gitignore"), "*\n", { flag: "wx" });
  const box = mkdtempSync(join(holding, `${basename(full)}-`));
  renameSync(full, join(box, basename(full)));
  return `${REMOVED}/${basename(box)}/${basename(full)}`;
}

function forgetSkills(project, { skillsLock, lineup }, names) {
  const skills = Object.fromEntries(Object.entries(skillsLock.skills).filter(([name]) => !names.has(name)));
  const holdsNothingElse = !Object.keys(skills).length && Object.keys(skillsLock).every((key) => ["version", "skills"].includes(key));
  if (holdsNothingElse && !lineup.paths_before.includes(SKILLS_LOCK)) rmSync(join(project, SKILLS_LOCK));
  else writeJson(join(project, SKILLS_LOCK), { ...skillsLock, skills });
}

// Only folders we just took something out of, and only when nothing is left.
function removeEmptyFolders(project, { remove, lineup }) {
  const touched = new Set(remove.flatMap(({ path }) => [dirname(path), dirname(dirname(path))]));
  for (const path of OUR_PATHS.filter((p) => touched.has(p) && !lineup.paths_before.includes(p))) {
    const full = join(project, path);
    if (statOf(full)?.isDirectory() && !readdirSync(full).length) rmdirSync(full);
  }
}
