// `gh skill install` rewrites the header of every SKILL.md and adds tracking
// lines to it, so its copies never match what the skills CLI installs.
// data/gh-installs.json holds fingerprints of what gh really writes for each
// tested commit (scripts/build-gh-installs.mjs). Nothing here parses YAML: a
// copy counts only if every byte is what gh wrote, apart from the two values
// that depend on which version the user asked for. Those must be the tested
// commit, the main branch or a number tag, so they cannot carry text.
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import GH_INSTALLS from "../data/gh-installs.json" with { type: "json" };
import { inspectSkill } from "./fingerprint.mjs";

export const GH_NOTE = ", as gh skill install writes them: it reorders the header of SKILL.md and adds its own tracking lines";

const MAX_SKILL_MD_BYTES = 1_000_000;
const TAG = String.raw`v?\d{1,4}(?:\.\d{1,4}){0,3}`;
// gh sorts keys, so these lines are always neighbours, in this order.
const TRACKING = new RegExp(String.raw`^(    github-path: [^\r\n]*(\r?\n))(?:    github-pinned: ("?)([0-9a-f]{7,40}|${TAG})\3\r?\n)?    github-ref: ([0-9a-f]{40}|refs/heads/(?:main|master)|refs/tags/${TAG})(?=\r?\n    github-repo: )`, "gm");

// One fixed spelling of the two values. Anything unexpected is left as it is,
// so the fingerprint will not match.
export function withoutRequest(content, commit) {
  const text = content.toString("latin1");
  const end = text.search(/\n---\r?\n/);
  if (!/^---\r?\n/.test(text) || end < 0) return content;
  const head = text.slice(0, end + 1);
  const found = [...head.matchAll(TRACKING)];
  if (found.length !== 1) return content;
  const [whole, pathLine, eol, , pinned, ref] = found[0];
  const isTag = (value) => new RegExp(`^${TAG}$`).test(value);
  if (pinned && !commit.startsWith(pinned) && !isTag(pinned)) return content;
  if (/^[0-9a-f]{40}$/.test(ref) && ref !== commit) return content;
  const fixed = `${pathLine}    github-pinned: ${commit}${eol}    github-ref: ${commit}`;
  return Buffer.from(text.slice(0, found[0].index) + fixed + text.slice(found[0].index + whole.length), "latin1");
}

const isSkillFile = (file) => file === "SKILL.md" || file.endsWith("/SKILL.md");
export const ghFingerprint = (folder, commit) => inspectSkill(folder, (file, content) => (isSkillFile(file) ? withoutRequest(content, commit) : content));

function treeShaIn(folder) {
  const path = join(folder, "SKILL.md");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > MAX_SKILL_MD_BYTES) return null;
  return readFileSync(path, "latin1").match(/^    github-tree-sha: ([0-9a-f]{40})\r?$/m)?.[1] ?? null;
}

// The entry whose gh install this folder is, or null. `seen` then reads like
// inspectSkill on the tested version, so the usual statuses apply.
export function fromGh(folder, library, installs = GH_INSTALLS) {
  const treeSha = treeShaIn(folder);
  if (!treeSha) return null;
  for (const entry of library) {
    const known = installs[entry.id];
    if (known?.tree_sha !== treeSha || known.commit !== entry.pin.commit) continue;
    const seen = ghFingerprint(folder, known.commit);
    if (seen.text !== known.text) continue;
    const raw = seen.raw === known.raw ? entry.pin.raw_hash : "line endings changed";
    return { entry, seen: { ...seen, text: entry.pin.computed_hash, raw } };
  }
  return null;
}
