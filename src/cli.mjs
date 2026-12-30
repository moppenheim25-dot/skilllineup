// Commands for people and agents: npx skilllineup pin | check | undo
import { homedir } from "node:os";
import { resolve } from "node:path";
import { VERSION, RESTORE_SKILLS } from "./pins.mjs";
import { UNKNOWN, applyUndo, checkProject, pinSkills, planUndo } from "./project.mjs";

const HELP = `skilllineup ${VERSION}

  npx skilllineup check            compare every skill in this project with the versions we tested
  npx skilllineup check --global   the same for the skills in your home folder
  npx skilllineup pin 92 93        lock entries to their tested versions, by entry number
  npx skilllineup undo             show what undo would remove; add --apply to remove it

Options: --project <folder>, --json
With no command it runs as an MCP server for your coding agent:
  claude mcp add --scope user skill-lineup -- npx -y skilllineup`;

function parse(args) {
  const flags = new Set(args.filter((a) => ["--apply", "--json", "--global"].includes(a)));
  const at = args.indexOf("--project");
  const folder = at >= 0 ? args[at + 1] : null;
  if (at >= 0 && (!folder || folder.startsWith("--"))) throw new Error("--project needs a folder");
  const rest = args.filter((a, i) => !flags.has(a) && (at < 0 || (i !== at && i !== at + 1)));
  const unknown = rest.find((a) => a.startsWith("--"));
  if (unknown) throw new Error(`unknown option ${unknown}`);
  return { flags, project: flags.has("--global") ? homedir() : resolve(folder ?? "."), values: rest.flatMap((a) => a.split(",")).filter(Boolean) };
}

// project.mjs never returns raw text from disk; this is a second line of defence.
const printable = (value) => String(value).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "?");
const say = (text) => console.log(String(text).split("\n").map(printable).join("\n"));

function check({ project, flags }) {
  const report = checkProject(project);
  if (flags.has("--json")) console.log(JSON.stringify(report, null, 2));
  else if (!report.results.length) say("No skills or pinned packages found here.");
  else {
    const unknown = report.results.filter((r) => r.status === UNKNOWN).map((r) => r.name);
    for (const r of report.results.filter((x) => x.status !== UNKNOWN)) say(`${r.problem ? "!!" : "  "} ${r.name}: ${r.status}. ${r.detail}${r.original ? `\n     tested original: ${r.original}` : ""}`);
    if (unknown.length) say(`\n   ${unknown.length} we have never tested, so we can say nothing about them:`);
    if (unknown.length) say(`   ${unknown.join(", ")}`);
    const tested = report.results.filter((r) => r.status === "tested version").length;
    say(`\n${tested} of ${report.results.length} match a version we tested. This compares files; it is not a malware scan.`);
    if (!report.ok) say("Look at the lines marked !! before you use those.");
  }
  return report.ok ? 0 : 1;
}

function pin({ project, values }) {
  const ids = values.map(Number);
  if (!ids.length || ids.some((id) => !Number.isInteger(id))) throw new Error("pin needs entry numbers, for example: pin 92 93");
  const { pinned, skills, also } = pinSkills(project, ids);
  say(`Pinned ${pinned.join(", ")}.`);
  if (also.length) say(`The installer will also restore what ${also.length === 1 ? "is" : "was"} already in skills-lock.json: ${also.join(", ")}. We did not choose ${also.length === 1 ? "that one" : "those"}; run check to see what we know about ${also.length === 1 ? "it" : "them"}.`);
  if (skills) say(`Nothing is installed yet. Next: ${RESTORE_SKILLS}`);
  return 0;
}

function undo({ project, flags }) {
  const apply = flags.has("--apply");
  const plan = apply ? applyUndo(project) : planUndo(project);
  for (const { path } of plan.remove) say(`${apply ? "removed" : "would remove"} ${path}`);
  if (plan.unlock.length) say(`${apply ? "removed" : "would remove"} from skills-lock.json: ${plan.unlock.join(", ")}`);
  for (const { path, keep } of plan.keep) say(`kept ${path}: ${keep}`);
  if (plan.commands.length) say(`Packages are left for you to remove:\n  ${plan.commands.join("\n  ")}`);
  if (plan.had_before.length) say(`You already used ${plan.had_before.join(", ")}. If the version changed, restore package.json and your lock file with git.`);
  if (plan.copied_in.length) say(`Files copied in by ${plan.copied_in.join(", ")} are left alone; use git to undo those.`);
  if (!plan.remove.length && !plan.unlock.length && !plan.commands.length && !plan.keep.length) say("There is nothing to remove.");
  if (!apply) say("Nothing was changed. Run again with --apply to remove the lines marked \"would remove\".");
  return 0;
}

const COMMANDS = { check, pin, undo };
export function runCli([name, ...args]) {
  if (["help", "--help", "-h"].includes(name)) { console.log(HELP); return 0; }
  if (["version", "--version", "-v"].includes(name)) { console.log(VERSION); return 0; }
  if (!Object.hasOwn(COMMANDS, name)) { console.error(`Unknown command: ${printable(name)}\n\n${HELP}`); return 2; }
  try { return COMMANDS[name](parse(args)); }
  catch (error) { console.error(error.code ? `Could not read or write a file here (${error.code}).` : printable(error.message)); return 2; }
}
