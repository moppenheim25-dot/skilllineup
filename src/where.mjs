// Where "check" looks when it starts in one folder of a bigger repository.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { checkProject } from "./project.mjs";

const SKILL_FOLDERS = [".agents/skills", ".claude/skills"];
const LOCK_FILES = ["skills-lock.json", "skill-lineup.lock.json"];
const MAX_CLIMB = 30;
const realHome = () => { try { return realpathSync(homedir()); } catch { return homedir(); } };

// An empty folder holds nothing. One we may not read might, so it counts.
function holdsSomething(folder) {
  try { return readdirSync(folder).length > 0; } catch (error) { return !["ENOENT", "ENOTDIR"].includes(error.code); }
}
const hasSkills = (folder) => SKILL_FOLDERS.some((path) => holdsSomething(join(folder, path))) || LOCK_FILES.some((path) => existsSync(join(folder, path)));

// This folder and the ones above it, up to the top of the git repository.
// Outside a repository there is no telling whose folders those are: stay put.
// The home folder is never reached from below: --global is for that one.
function repositoryFolders(start) {
  const folders = [start]; const home = realHome();
  while (folders.length <= MAX_CLIMB) {
    const folder = folders.at(-1);
    if (existsSync(join(folder, ".git"))) return folders;
    if (folder !== home && dirname(folder) === home && existsSync(join(home, ".git"))) return folders;
    if (dirname(folder) === folder || [folder, dirname(folder)].includes(home)) break;
    folders.push(dirname(folder));
  }
  return [start];
}

// The folders above this one with skills, nearest first. at: how to get there from here.
const foldersAbove = (start) => repositoryFolders(start).slice(1).filter(hasSkills).map((project) => ({ project, at: relative(start, project) }));

// For pin: null when this folder is the obvious place.
export function skillsKeptIn(cwd) {
  const start = realpathSync(cwd);
  return hasSkills(start) ? null : foldersAbove(start)[0]?.at ?? null;
}

// One report over this folder and every one above it with skills, so none can
// hide another. A folder that cannot be checked is reported, not skipped.
export function checkRepository(cwd, options) {
  const start = checkProject(cwd, options); // a broken starting folder stops here
  const root = realpathSync(cwd);
  const reports = [{ at: ".", ...start }, ...foldersAbove(root).map(({ project, at }) => {
    try { return { at, ...checkProject(project, options) }; }
    catch (error) { return { at, ok: false, results: [], not_checked: [], without_skill_file: 0, error: error.code ? `it could not be read (${error.code})` : error.message }; }
  })];
  return summarise(reports);
}
export const checkOne = (project, options) => summarise([{ at: ".", ...checkProject(project, options) }]);
const summarise = (reports) => ({ reports, ok: reports.every((r) => r.ok), results: reports.flatMap((r) => r.results.map((x) => ({ folder: r.at, ...x }))),
  folders: reports.map(({ at, not_checked, without_skill_file, error }) => ({ folder: at, not_checked, without_skill_file, ...(error ? { error } : {}) })) });
