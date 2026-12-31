// What was tested, and the command that installs exactly that.
import { createRequire } from "node:module";
import REVOCATIONS_DATA from "../data/revocations.json" with { type: "json" };

import { PACKAGE_MANAGERS } from "./stack.mjs";

export const VERSION = createRequire(import.meta.url)("../package.json").version;
export const SHADCN_CLI = "shadcn@4.24.1";
const SKILLS_CLI = "skills@1.13.1";
export const REVOCATIONS = REVOCATIONS_DATA.revocations ?? [];

const spec = (p) => (p.version ? `${p.name}@${p.version}` : p.name);

// Always the pin command first: it refuses when an install would overwrite something.
export const RESTORE_SKILLS = `npx -y ${SKILLS_CLI} install --frozen-lockfile -a claude-code`;
export const pinCommand = (ids) => `npx -y skilllineup@${VERSION} pin ${ids.join(" ")}`;

// One command per line: older Windows PowerShell does not know "&&".
function packageCommands({ packages, flags }, manager, versions) {
  const { add, dev } = PACKAGE_MANAGERS[manager];
  const install = (list, extra) => list.length ? [[add, extra, ...list.map((p) => spec({ name: p.name, version: p.version ?? versions.get(p.name) })), manager === "npm" ? flags : ""].filter(Boolean).join(" ")] : [];
  return [...install(packages.filter((p) => !p.dev)), ...install(packages.filter((p) => p.dev), dev)];
}

// Python command line tools: pipx gives each its own folder, for the whole computer.
export const isPythonTool = ({ pin }) => pin.kind === "pypi";
export const pipxInstall = ({ pin: { tool } }) => `pipx install ${tool.name}==${tool.version}`;

export function pinnedCommands(entry, { manager = "npm", versions = new Map(), next = false } = {}) {
  const { pin } = entry;
  if (pin.kind === "skill") return [pinCommand([entry.id]), RESTORE_SKILLS];
  if (isPythonTool(entry)) return [pipxInstall(entry)];
  if (pin.packages) return packageCommands({ ...pin, packages: (next && pin.next_packages) || pin.packages }, manager, versions);
  if (!pin.cli) return [entry.install];
  return [entry.install.replace(/(shadcn|storybook)@latest/, pin.cli)];
}

// exact: that version or nothing. partial: some of it can still change.
export function pinStatus({ pin }) {
  if (pin.kind === "blocked") return "blocked";
  if (pin.kind === "skill") return "exact";
  if (pin.kind === "pypi") return pin.tool.has_dependencies ? "partial" : "exact";
  if (pin.kind === "npm") return pin.packages.every((p) => p.version) ? "exact" : "partial";
  return pin.cli || pin.packages ? "partial" : "unpinned";
}

export function pinWarnings(entry) {
  const status = pinStatus(entry);
  if (status === "unpinned") return ["Not pinned: this installs whatever is newest, which may differ from what was tested."];
  if (status !== "partial") return [];
  if (isPythonTool(entry)) return ["Partly pinned: the tool is pinned, but the Python packages it needs can still change."];
  const floating = (entry.pin.packages ?? []).filter((p) => !p.version).map((p) => p.name);
  if (floating.length) return [`Partly pinned: ${floating.join(", ")} installs whatever is newest.`];
  return ["Partly pinned: the installer is pinned, but the files it copies in come from the author's site as they are today. Read them before you commit."];
}

const revokes = (r, { id, pin }) =>
  (r.entry_id != null && r.entry_id === id) ||
  (r.repo && pin.repo === r.repo && (!r.commit || pin.commit === r.commit)) ||
  (r.package && (pin.packages ?? []).some((p) => p.name === r.package && (!r.version || p.version === r.version)));
export const revocationFor = (entry, revocations = REVOCATIONS) => revocations.find((r) => revokes(r, entry)) ?? null;
export const isRevoked = (entry, revocations) => !!revocationFor(entry, revocations);
