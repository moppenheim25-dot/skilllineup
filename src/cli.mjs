// Commands for people and agents: npx skilllineup check | list | pin | undo
import { sameAuthor } from "./source.mjs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { LIBRARY } from "./finder.mjs";
import { VERSION, RESTORE_SKILLS } from "./pins.mjs";
import { AS_PUBLISHED, CANNOT_TELL, findChanges } from "./changes.mjs";
import { OTHER_SOURCE, PARTLY_LOCKED, UNKNOWN, applyUndo, pinSkills, planUndo } from "./project.mjs";
import { checkOne, checkRepository, skillsKeptIn } from "./where.mjs";

const HELP = `skilllineup ${VERSION}

  npx skilllineup check            compare the skills in this project with the versions we tested
  npx skilllineup check --global   the same for the skills in your home folder
  npx skilllineup changes          is each skill what its author published, and what changed since? Reads GitHub
  npx skilllineup list             every skill, library and tool we tested, with its number
  npx skilllineup pin break-ui     lock an entry to its tested version, by name or number
  npx skilllineup undo             show what undo would remove; add --apply to remove it

Options: --project <folder>; for check and changes, --json; for changes, --notes
With no command it runs as an MCP server for your coding agent:
  claude mcp add --scope user skill-lineup -- npx -y skilllineup`;

// What each command takes. Anything else stops it: a typo must not pass as "all fine".
const TAKES = { check: ["--global", "--json", "--project"], changes: ["--json", "--notes", "--project"], list: [], pin: ["--global", "--project"], undo: ["--apply", "--global", "--project"] };

function parse(command, args) {
  const at = args.indexOf("--project");
  const folder = at >= 0 ? args[at + 1] : null;
  if (at >= 0 && (!folder || folder.startsWith("-"))) throw new Error("--project needs a folder");
  const rest = args.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
  const flags = new Set(rest.filter((a) => a.startsWith("-")));
  const values = rest.filter((a) => !a.startsWith("-")).flatMap((a) => a.split(",")).filter(Boolean);
  const wrong = [...(at >= 0 ? ["--project"] : []), ...flags].find((a) => !TAKES[command].includes(a)) ?? (command === "pin" ? undefined : values[0]);
  if (wrong !== undefined) throw new Error(`${command} does not take "${wrong}". Try: npx skilllineup help`);
  if (flags.has("--global") && folder) throw new Error("use --global or --project, not both");
  return { flags, folder, project: flags.has("--global") ? homedir() : resolve(folder ?? "."), values };
}

const DIFFERENT = "different version";
// project.mjs never returns raw text from disk; this is a second line of defence.
const printable = (value) => String(value).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "?");
const say = (text) => console.log(String(text).split("\n").map(printable).join("\n"));

const needsLook = (r) => [DIFFERENT, OTHER_SOURCE, PARTLY_LOCKED].includes(r.status);
const markOf = (r) => (r.problem ? "!!" : needsLook(r) ? "??" : "  ");
function sayUnknown(results, heading) {
  if (results.length) say(`\n   ${heading}\n   ${results.map((r) => r.name).join(", ")}`);
}
function saySkipped({ not_checked, without_skill_file }) {
  if (not_checked.length) say(`Not looked at: ${not_checked.join(", ")}. We only check .agents/skills and .claude/skills.`);
  if (without_skill_file) say(`Skipped ${without_skill_file} folder${without_skill_file === 1 ? "" : "s"} without a SKILL.md.`);
}
function sayResults({ results, ok }) {
  const unknown = results.filter((r) => r.status === UNKNOWN);
  for (const r of results.filter((x) => x.status !== UNKNOWN)) say(`${markOf(r)} ${r.name}: ${r.status}. ${r.detail}${r.original ? `\n     tested original: ${r.original}` : ""}`);
  sayUnknown(unknown.filter((r) => r.locked && !r.old_lock), "Not in our library. Same as when installed, going by skills-lock.json:");
  sayUnknown(unknown.filter((r) => r.old_lock), "Not in our library. No difference found, but this older lock file format can miss a renamed or removed file:");
  sayUnknown(unknown.filter((r) => !r.locked), "Not in our library, and no lock entry we can use. Changes to these would not be noticed:");
  const count = (test) => results.filter(test).length;
  const parts = [[count((r) => r.status === "tested version"), "tested version"], [count((r) => r.problem), "with a problem (!!)"],
    [count(needsLook), count(needsLook) === 1 ? "needs a look (??)" : "need a look (??)"],
    [unknown.length, "not in our library"]].filter(([n]) => n).map(([n, words]) => `${n} ${words}`);
  say(`\nChecked ${results.length}${parts.length ? `: ${parts.join(", ")}` : ""}. This compares files; it is not a malware scan.`);
  if (!ok) say("Look at the lines marked !! before you use those.");
  if (results.some((r) => r.kind === "skill")) say("Is each one what its author published, and what changed since? npx skilllineup changes");
}

function sayReport(report, alone) {
  if (report.error) return say(`\n!! Could not check ${report.at}: ${report.error}`);
  if (report.at !== ".") say(`\nIn ${report.at}, in the same repository (run commands about these there):`);
  if (report.results.length) sayResults(report);
  else if (alone) say(`No skills or pinned packages here. Looked in .agents/skills and .claude/skills.\nTry --global for the skills in your home folder, or --project <folder>.`);
  else say("No skills in this folder itself.");
  return saySkipped(report);
}

function check({ project, folder, flags }) {
  const { reports, ok, results, folders } = folder || flags.has("--global") ? checkOne(project) : checkRepository(project);
  if (flags.has("--json")) console.log(JSON.stringify({ ok, results, folders }, null, 2));
  else for (const report of reports) sayReport(report, reports.length === 1);
  if (reports.some((r) => r.error)) return 2;
  return ok ? 0 : 1;
}

const some = (names, count = names.length, max = 5) => names.slice(0, max).join(", ") + (count > max ? ` and ${count - max} more` : "");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function sinceThen({ newer, latest, since }) {
  if (!newer) return "The author has not changed it since.";
  if (since.removed) return `Since then the author moved or removed it (${latest}).`;
  const parts = [...(since.instructions ? ["its instructions (SKILL.md)"] : []), ...(since.code.length ? [`code: ${some(since.code, since.code_count)}`] : []), ...(since.other.length ? [`other files: ${some(since.other, since.other_count)}`] : [])];
  return `Since then: ${plural(newer, "change")}, the last on ${latest}. ${parts.length ? `Different now: ${parts.join("; ")}.` : "The files ended up the same."}`;
}
function sayChanges(r) {
  if (r.status === CANNOT_TELL) return say(`   ${r.name}: cannot tell. ${r.detail}.`);
  const same = r.status === AS_PUBLISHED;
  say(`${same && !r.original_author ? "  " : "??"} ${r.name}: ${same ? `the same files ${r.source} published on ${r.published}` : `not the same as any version we found in ${r.source}. ${r.same_files} of the ${plural(r.files_here, "file")} here ${r.same_files === 1 ? "is" : "are"} the same as in its version of ${r.published}. Different or missing: ${some(r.differs, r.differs_count)}`}.`);
  if (r.original_author) say(`     The skill we tested under this name is by ${r.original_author}, not ${r.source}.`);
  if (r.not_compared) say(`     Not compared: ${some(r.not_compared, r.not_compared_count)}. These are Python caches or links; either can hide other code.`);
  if (r.not_installed) say(`     In the original but not here: ${some(r.not_installed, r.not_installed_count)}. Installers skip some files, so this can be normal.`);
  if (r.whole_repository) say(`     This skill is a whole repository. ${plural(r.not_here_count, "file")} in that version ${r.not_here_count === 1 ? "is" : "are"} not here${r.not_here_count ? ` (${some(r.not_here, r.not_here_count)})` : ""}, and changes to any part of the project are counted.`);
  say(`     ${sinceThen(r)}`);
  for (const { date, text } of r.notes ?? []) say(`     ${date}, the author wrote: ${text}`);
  if (r.newer) say(`     ${r.link}`);
}
// A faithful copy of a harmful repository matches too, so a source we never looked at is named as such.
export function quietLines(results, library = LIBRARY) {
  const isKnown = ({ source }) => library.some((e) => e.pin.repo && sameAuthor(e.pin.repo, source));
  const names = (list) => list.map((r) => `${r.name} (${r.source})`).join(", ");
  const known = results.filter(isKnown); const unknown = results.filter((r) => !isKnown(r));
  return [...(known.length ? [`   Same files as the source, and not changed there since:\n   ${names(known)}`] : []),
    ...(unknown.length ? [`   Same files as the source, and not changed there since. We have not looked at these sources, so check that each is the author you expect:\n   ${names(unknown)}`] : [])];
}
// An agent reads what is not a terminal, and the author's words are not for it to follow.
export const wantsNotes = (flags, isTerminal) => flags.has("--notes") || (isTerminal && !flags.has("--json"));
async function changes({ project, folder, flags }) {
  const at = folder ? null : skillsKeptIn(project);
  if (at) throw new Error(`this repository keeps its skills in ${at}. Run it there, or add --project ${at}.`);
  const { results } = await findChanges(project, { notes: wantsNotes(flags, Boolean(process.stdout.isTTY)) });
  if (flags.has("--json")) { console.log(JSON.stringify({ results }, null, 2)); return 0; }
  if (!results.length) { say("No skills here. Looked in .agents/skills and .claude/skills."); return 0; }
  const isQuiet = (r) => r.status === AS_PUBLISHED && !r.newer && !r.original_author && !r.not_compared && !r.not_installed && !r.whole_repository;
  const quiet = results.filter(isQuiet);
  for (const r of results.filter((x) => !isQuiet(x))) sayChanges(r);
  quietLines(quiet).forEach(say);
  const behind = results.filter((r) => r.newer).length; const told = results.filter((r) => r.status !== CANNOT_TELL).length;
  say(`\nCompared ${told} of ${results.length} with what their sources published; ${behind} changed there since. A match means the files are that repository's own, not that they are harmless.`);
  return 0;
}

const nameOf = ({ name, pin: { skill } }) => skill ?? name;
const typed = (name) => (/\s/.test(name) ? `"${name}"` : name);
function list() {
  for (const e of LIBRARY.filter((x) => x.install_verified)) say(`${String(e.id).padStart(4)}  ${typed(nameOf(e))}: ${e.job}`);
  return 0;
}

function entryId(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const found = LIBRARY.find((e) => [e.name, e.pin.skill].some((name) => name?.toLowerCase() === value.toLowerCase()));
  if (!found) throw new Error(`nothing in the library is called "${value}". See the names with: npx skilllineup list`);
  return found.id;
}

function refuseWrongFolder(project) {
  const at = skillsKeptIn(project);
  if (at) throw new Error(`this repository keeps its skills in ${at}. Add --project ${at} to pin there, or --project . to pin in this folder. Nothing was changed.`);
}

function pin({ project, folder, flags, values }) {
  if (!values.length) throw new Error("pin needs a name or number, for example: pin break-ui. See them with: npx skilllineup list");
  if (!folder && !flags.has("--global")) refuseWrongFolder(project);
  const { pinned, skills, also, copied } = pinSkills(project, values.map(entryId));
  say(`Pinned ${pinned.join(", ")}.`);
  if (also.length) say(`The installer will also restore what ${also.length === 1 ? "is" : "was"} already in skills-lock.json: ${also.join(", ")}. We did not choose ${also.length === 1 ? "that one" : "those"}; run check to see what we know about ${also.length === 1 ? "it" : "them"}.`);
  if (skills) say(`Nothing is installed yet. Next: ${RESTORE_SKILLS}`);
  if (copied) say(`Your skills-lock.json is in the older format, so it was not changed. ${copied.length ? `Copied the tested files to ${copied.join(", ")}; commit them so your teammates get them.` : "The tested files were already there."}\nDo not run "skills install" for this: with an older lock file it can delete your edits.`);
  return 0;
}

function undo({ project, flags }) {
  const apply = flags.has("--apply");
  const plan = apply ? applyUndo(project) : planUndo(project);
  for (const { path, aside, moved_to } of plan.remove)
    say(aside ? `${apply ? "moved" : "would move"} ${path} ${apply ? `to ${moved_to}` : "aside"}` : `${apply ? "removed" : "would remove"} ${path}`);
  if (plan.unlock.length) say(`${apply ? "removed" : "would remove"} from skills-lock.json: ${plan.unlock.join(", ")}`);
  for (const { path, keep } of plan.keep) say(`kept ${path}: ${keep}`);
  if (plan.commands.length) say(`Packages are left for you to remove:\n  ${plan.commands.join("\n  ")}`);
  if (plan.had_before.length) say(`You already used ${plan.had_before.join(", ")}. If the version changed, restore package.json and your lock file with git.`);
  if (plan.copied_in.length) say(`Files copied in by ${plan.copied_in.join(", ")} are left alone; use git to undo those.`);
  if (!plan.remove.length && !plan.unlock.length && !plan.commands.length && !plan.keep.length) say("There is nothing to remove.");
  if (!apply) say("Nothing was changed. Run again with --apply to remove the lines marked \"would remove\".");
  return 0;
}

const COMMANDS = { check, changes, list, pin, undo };
export async function runCli([name, ...args]) {
  if (["help", "--help", "-h"].includes(name)) { console.log(HELP); return 0; }
  if (["version", "--version", "-v"].includes(name)) { console.log(VERSION); return 0; }
  if (!Object.hasOwn(COMMANDS, name)) { console.error(`Unknown command: ${printable(name)}\n\n${HELP}`); return 2; }
  try { return await COMMANDS[name](parse(name, args)); }
  catch (error) { console.error(error.code ? `Could not read or write a file here (${error.code}).` : printable(error.message)); return 2; }
}
