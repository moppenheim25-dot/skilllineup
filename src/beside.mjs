// pin for a version 1 skills-lock.json, which is never written. The installer
// downloads into an empty temp folder and each skill is copied in only where
// nothing of its name exists. Nothing here replaces or deletes a user's file.
import { spawnSync } from "node:child_process";
import { accessSync, constants, cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { inspectSkill } from "./fingerprint.mjs";
import { RESTORE_SKILLS } from "./pins.mjs";

const SKILL_FOLDERS = [".agents/skills", ".claude/skills"];
const TARGET = ".claude/skills"; // Claude Code reads this one
const DOWNLOAD_TIMEOUT_MS = 600_000; // some skills live in very large repositories
const statOf = (path) => lstatSync(path, { throwIfNoEntry: false });

export const lockEntries = (entries) => Object.fromEntries(entries.map(({ pin }) => [pin.skill,
  { source: pin.repo, sourceType: "github", skillPath: pin.skill_path, commit: pin.commit, computedHash: pin.computed_hash }]));

// Under "npx --package" these are set, and the inner npx would look for skills in that package.
export const withoutNpxPackage = (env) => Object.fromEntries(Object.entries(env).filter(([key]) => !/^npm_config_(package|call)$/i.test(key)));

function download(entries, into) {
  writeFileSync(join(into, "skills-lock.json"), JSON.stringify({ version: 2, skills: lockEntries(entries) }));
  const run = spawnSync(RESTORE_SKILLS, { cwd: into, env: withoutNpxPackage(process.env), shell: true, stdio: ["ignore", "ignore", "inherit"], timeout: DOWNLOAD_TIMEOUT_MS });
  if (run.status !== 0) throw new Error("the download failed. Nothing was changed.");
}

function isExactly(folder, pin) {
  const seen = inspectSkill(folder);
  return seen.text === pin.computed_hash && (!pin.raw_hash || seen.raw === pin.raw_hash) && !seen.odd.length && !seen.cache;
}

// The skills with nothing on disk yet. Throws if something else holds a name.
function missing(project, entries, isListed) {
  return entries.filter(({ pin }) => {
    const found = SKILL_FOLDERS.flatMap((folder) => (statSync(join(project, folder), { throwIfNoEntry: false }) ? readdirSync(join(project, folder)) : [])
      .filter((name) => name.toLowerCase() === pin.skill.toLowerCase()).map((name) => ({ name, full: join(project, folder, name) })));
    const tested = found.length > 0 && found.every(({ name, full }) => name === pin.skill && statSync(join(full, "SKILL.md"), { throwIfNoEntry: false }) && isExactly(full, pin));
    if (tested) return false;
    // lstat asks the filesystem itself, which folds more names together than toLowerCase does.
    if (found.length || SKILL_FOLDERS.some((folder) => statOf(join(project, folder, pin.skill))))
      throw new Error(`you already have something at a skills folder under the name ${pin.skill}, and it is not the tested version. Move or rename it first. Nothing was changed.`);
    if (isListed(pin.skill)) throw new Error(`skills-lock.json already lists ${pin.skill}, but it is not installed here. Install it your usual way or remove that entry. Nothing was changed.`);
    return true;
  });
}

function refuseOddParents(project) {
  for (const path of [".claude", TARGET]) {
    const stat = statOf(join(project, path));
    if (stat?.isSymbolicLink()) throw new Error(`${path} is a link, so nothing was copied through it. Nothing was changed.`);
    if (stat && !stat.isDirectory()) throw new Error(`${path} is not a folder. Nothing was changed.`);
  }
}

function copyOf(from, to, { pin }) {
  cpSync(from, to, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false });
  if (!isExactly(to, pin)) throw new Error("the copy does not match the tested version. Nothing was changed.");
}

// Checked and copied again, then moved in under a name that must still be free.
// A rename cannot replace a file, a link or a folder with anything in it.
function place(project, fetched, wanted, isListed, record) {
  refuseOddParents(project);
  mkdirSync(join(project, TARGET), { recursive: true });
  const drafts = mkdtempSync(join(project, ".claude", ".skill-lineup-")); // same disk as the target, outside skills
  try {
    for (const entry of wanted) copyOf(fetched.get(entry), join(drafts, entry.pin.skill), entry);
    refuseOddParents(project);
    if (missing(project, wanted, isListed).length !== wanted.length) throw new Error("the folder changed while downloading. Nothing was changed; run it again.");
    accessSync(join(project, TARGET), constants.W_OK);
    const copied = wanted.map(({ pin }) => `${TARGET}/${pin.skill}`);
    record(copied); // first, so a run cut short still knows what it meant to copy
    for (const { pin } of wanted) renameSync(join(drafts, pin.skill), join(project, TARGET, pin.skill));
    return copied;
  } finally { rmSync(drafts, { recursive: true, force: true }); }
}

export function copyBeside(project, entries, { isListed, record, fetch = download }) {
  refuseOddParents(project);
  const wanted = missing(project, entries, isListed);
  if (!wanted.length) { record([]); return []; }
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "skill-lineup-")));
  try {
    fetch(wanted, temp);
    const fetched = new Map(wanted.map((entry) => {
      const at = join(temp, ".agents/skills", entry.pin.skill);
      const from = statOf(at) && realpathSync(at);
      if (!from?.startsWith(temp + sep) || !isExactly(from, entry.pin)) throw new Error("the downloaded files are not the tested version. Nothing was changed.");
      return [entry, from];
    }));
    return place(project, fetched, wanted, isListed, record);
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
