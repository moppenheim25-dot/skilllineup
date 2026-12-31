// Finder logic, independent of how it is served. Reads the library, runs nothing.
import LIBRARY_DATA from "../data/library.json" with { type: "json" };
import { RESTORE_SKILLS, SHADCN_CLI, VERSION, isRevoked, isPythonTool, pinCommand, pinStatus, pinWarnings, pinnedCommands, revocationFor } from "./pins.mjs";
import { matcher, splitWishes } from "./relevance.mjs";
import { fitsStack, isNext, isTestedStack } from "./stack.mjs";

export const LIBRARY = LIBRARY_DATA;
export const CATEGORIES = [...new Set(LIBRARY.map((e) => e.category))];
export const byId = new Map(LIBRARY.map((e) => [e.id, e]));

const TESTED_ON = "Vite + React + TypeScript + Tailwind v4";
const PACK_VERDICT = `Tested as a set on 2026-12-30 (${TESTED_ON}): install, type check, build, and a look at desktop, mobile and reduced motion`;
const pack = (name, keywords, entry_ids) => ({ name, keywords, verdict: PACK_VERDICT, entry_ids });
export const PACKS = [
  pack("Film Room", ["film", "sport", "cinematic", "dark", "athletic", "video", "scroll"], [1, 33, 27, 44, 41, 2]),
  pack("Apple Clean", ["apple", "clean", "calm", "minimal", "quiet", "product", "saas"], [4, 20, 32, 40, 44, 11]),
  pack("Editorial Luxury", ["editorial", "luxury", "serif", "magazine", "refined", "premium"], [3, 14, 33, 44, 41]),
  pack("Dashboard Dense", ["dashboard", "dense", "analytic", "admin", "chart", "enterprise"], [6, 13, 45, 42, 50]),
  pack("Playful Consumer", ["playful", "consumer", "fun", "colorful", "brand", "landing"], [1, 24, 32, 41]),
  pack("AI Product", ["ai", "chat", "agent", "glass", "modern", "chatbot"], [22, 32, 40, 2]),
];

const relevance = matcher(LIBRARY);

// --- Which entries fit --------------------------------------------------------
function eligible({ verifiedOnly = true, licenseTolerance = "any", category, stack } = {}) {
  return LIBRARY.filter((e) => !isRevoked(e) && (!category || e.category === category) && fitsStack(e, stack) &&
    (!verifiedOnly || e.install_verified) && (licenseTolerance !== "strict" || e.trust_tier !== "C"));
}

const HOUSE_SCORE = { 29: -1, 5: -10 }; // 29 fails strict TypeScript, 5 stops to ask the owner questions
const TIER_SCORE = { A: 0.5, C: -0.5 };
const quality = (e) => (HOUSE_SCORE[e.id] ?? 0) + (TIER_SCORE[e.trust_tier] ?? 0) + (e.review?.verdict === "recommended" ? 1 : 0);
const rank = (list, wants, avoids) => list
  .map((e) => ({ e, match: relevance(e, wants, avoids) }))
  .filter(({ match }) => match > -Infinity)
  .sort((a, b) => (b.match + quality(b.e)) - (a.match + quality(a.e)) || a.e.id - b.e.id);

// --- What the agent sees --------------------------------------------------------
const TESTED = {
  render: "installed, built and shown in a browser", run: "installed and given one real task",
  install: "installed unattended, files scanned", none: "did not pass, or could not be tested",
};

const NEXT_NOTE = { pass: "Also built and shown on Next.js 16.5.3 (App Router, Turbopack)." };
// What only matters on Next.js, said only there.
const nextNotes = (e, stack) => (!isNext(stack) || !e.next_js ? [] : [NEXT_NOTE[e.next_js.render],
  ...(e.next_js.needs_client ? ["Use it in a file that starts with \"use client\"."] : []), ...(e.next_js.note ? [e.next_js.note] : [])]);

export function warningsFor(e) {
  const revoked = revocationFor(e);
  return [
    ...(revoked ? [`REVOKED: ${revoked.reason ?? "no reason recorded"}. Do not install; remove it if present.`] : []),
    ...(e.needs_approval ? [`ASK THE OWNER FIRST: ${e.needs_approval.join("; ")}.`] : []),
    ...(!e.install_verified ? [`NOT verified: ${e.verification}`] : []),
    ...(e.verification_level === "install" && !e.review ? ["Only the install was tested, not how good the advice is."] : []),
    ...(e.trust_tier === "C" ? [`License or terms limit use: ${e.license}`] : []),
    ...(/check repo/i.test(e.license) ? ["License not confirmed: check the repo before shipping."] : []),
    ...(e.compile_status && !/^pass/i.test(e.compile_status) ? [`Type check: ${e.compile_status}`] : []),
    ...(["medium", "high", "critical"].includes(e.scanner?.severity)
      ? [`Scanner rated this ${e.scanner.severity} (${e.scanner.summary}; ${e.scanner.observed}). Read the skill before use: it runs with your agent's permissions.`] : []),
    ...(e.usage_warnings ?? []), ...pinWarnings(e),
  ];
}

const RISKY = new Set(["high", "critical"]);
const reasonsToAsk = (e) => [...(e.needs_approval ?? []), ...(RISKY.has(e.scanner?.severity) ? [`an outside security scanner rated it ${e.scanner.severity}`] : [])];

const brief = (e, stack = "") => ({
  id: e.id, name: e.name, job: e.job, category: e.category,
  install: pinnedCommands(e, { next: isNext(stack) }), ...(nextNotes(e, stack).length ? { on_next_js: nextNotes(e, stack) } : {}), ...(e.prerequisite ? { also_needed: e.prerequisite } : {}),
  pinned: pinStatus(e), tested: TESTED[e.verification_level],
  ...(e.review ? { best_for: e.review.best_for, reviewer_verdict: e.review.verdict } : {}),
  license: e.license, ...(e.needs_approval ? { needs_approval: e.needs_approval } : {}), warnings: warningsFor(e),
});
const detail = (e) => ({
  ...brief(e), stack: e.stack, taste_tags: e.taste_tags, trust_tier: e.trust_tier, source: e.source,
  next_js: e.next_js ?? "not tested", verification: e.verification, scanner: e.scanner ?? null, review: e.review ?? null, pin: e.pin, original_install: e.install,
});

// --- Tools ------------------------------------------------------------------------
const MAX_RESULTS = 20;
const MIN_SHARE_OF_BEST = 0.3; // weaker matches are noise next to a good one
export function searchLibrary({ query = "", stack = "", category, verified_only = true, license_tolerance = "any", limit = 5 } = {}) {
  const { wants, avoids } = splitWishes(query);
  const project = stack || (/\breact[\s-]native\b|\bexpo\b/i.test(query) ? "React Native" : "");
  const browsing = !query.trim();
  const found = rank(eligible({ verifiedOnly: verified_only, licenseTolerance: license_tolerance, category, stack: project }), wants, avoids)
    .filter(({ match }) => browsing || match > 0);
  const strong = found.filter(({ match }) => browsing || match >= found[0].match * MIN_SHARE_OF_BEST);
  const results = strong.slice(0, Math.min(Math.max(limit, 1), MAX_RESULTS)).map(({ e }) => brief(e, project));
  return { results, total_matches: strong.length, ...stackNote(stack),
    ...(results.length ? {} : { note: "Nothing tested fits. That is not proof nothing exists; say so rather than guessing." }) };
}

export function findEntry({ id, name } = {}) {
  if (id != null) return byId.has(id) ? detail(byId.get(id)) : { error: `No entry with id ${id}` };
  const wanted = String(name ?? "").trim().toLowerCase();
  if (!wanted) return { error: "Pass an id or a name" };
  const exact = LIBRARY.find((e) => [e.name, e.pin.skill].some((n) => n?.toLowerCase() === wanted));
  const partial = LIBRARY.filter((e) => e.name.toLowerCase().includes(wanted));
  if (exact ?? partial.length === 1) return detail(exact ?? partial[0]);
  return partial.length ? { error: `"${name}" matches several entries`, choose_one: partial.map((e) => ({ id: e.id, name: e.name, job: e.job })) }
    : { error: `No entry named "${name}"` };
}

const BUNDLE_SLOTS = ["direction_skill", "component_source", "motion_runtime", "icon_set", "type_source", "review_qa"];
const VIDEO_ONLY = 39; // Remotion makes videos, not page motion
const REVIEW_STEPS = [2, 11, 49, 50];
export function findBundle({ goal = "", taste = [], stack = "React", constraints = "", license_tolerance = "any" } = {}) {
  const { wants, avoids } = splitWishes([goal, ...taste, constraints].join(", "));
  const isVideo = wants.includes("video");
  const pool = eligible({ licenseTolerance: license_tolerance, stack }).filter((e) => isVideo || e.id !== VIDEO_ONLY);
  const wantsCharts = wants.some((w) => ["dashboard", "chart", "analytic", "graph", "visualization"].includes(w)) && !avoids.includes("chart");
  const wantsMotion = !avoids.some((w) => ["animation", "motion", "scroll"].includes(w));
  const picks = [...BUNDLE_SLOTS.filter((slot) => wantsMotion || slot !== "motion_runtime"), ...(wantsCharts ? ["charts"] : [])].flatMap((slot) => {
    const [best] = rank(pool.filter((e) => e.slot === slot && (slot !== "review_qa" || REVIEW_STEPS.includes(e.id))), wants, avoids);
    return best ? [[slot, best.e]] : [];
  });
  const packs = PACKS.map((p) => ({ name: p.name, match: p.keywords.filter((k) => wants.includes(k)).length }))
    .filter((p) => p.match).sort((a, b) => b.match - a.match);
  return {
    note: "One pick per job. Take only the ones this project needs, skip any job it already has covered, then call install_plan with those ids.",
    ...stackNote(stack), picks: Object.fromEntries(picks.map(([slot, e]) => [slot, brief(e, stack)])),
    ...(packs.length ? { closest_tested_pack: packs[0].name } : {}),
  };
}

export function getPack(name, { stack = "React" } = {}) {
  const list = PACKS.map((p) => ({ name: p.name, entries: p.entry_ids.map((id) => byId.get(id).name) }));
  if (!name) return { packs: list };
  const found = PACKS.find((p) => p.name.toLowerCase().includes(String(name).trim().toLowerCase()));
  if (!found) return { error: `No pack named "${name}"`, packs: list };
  const entries = found.entry_ids.map((id) => byId.get(id)).filter((e) => !isRevoked(e) && fitsStack(e, stack));
  return { name: found.name, verdict: found.verdict, ...stackNote(stack), entries: entries.map((e) => brief(e, stack)),
    next: `install_plan with entry_ids ${JSON.stringify(entries.map((e) => e.id))}` };
}

function stackNote(stack = "") {
  if (isTestedStack(stack)) return {};
  return { stack_note: isNext(stack) ? `Tested on ${TESTED_ON}. UI libraries with on_next_js were also built and shown on Next.js; nothing else was. Rely on your own type check, build and a look at the result.`
    : `Tested on ${TESTED_ON}, not on ${stack}. Entries that cannot work there are left out. Rely on your own type check, build and a look at the result.` };
}

const ORDER = ["scaffold", "registry", "npm", "pypi"];
const usesShadcn = (e) => /shadcn/.test(e.pin.cli ?? "") || e.id === 13;
const SHADCN_OPTIONS = "-b radix -p nova --no-monorepo -y";
const shadcnSetup = { entry: "shadcn/ui setup", commands: [`npx ${SHADCN_CLI} init ${SHADCN_OPTIONS}`],
  note: "Skip this if the project has a components.json. It needs Tailwind and the @/ path alias set up first (ui.shadcn.com/docs/installation), or it stops without changing anything." };
const newProject = (stack) => `Starting from an empty folder? Run "npx ${SHADCN_CLI} init -t ${isNext(stack) ? "next" : "vite"} ${SHADCN_OPTIONS} -n <project-name>" first, ` +
  "do every step inside the new folder, and skip the Tailwind and shadcn/ui setup steps.";
const TAILWIND = 12;

function stepNote(e, stack) {
  if (isPythonTool(e)) return { note: `Installs for the whole computer, not this project, so pin, check and undo do not cover it. Needs pipx (pipx.pypa.io). To remove it: pipx uninstall ${e.pin.tool.name}` };
  const setup = usesShadcn(e) || (isNext(stack) && e.id === TAILWIND) ? [] : [e.prerequisite];
  const note = [...setup, ...nextNotes(e, stack).slice(1)].filter(Boolean).join(" ");
  return note ? { note } : {};
}

function whyNot(e, stack) {
  if (isRevoked(e)) return warningsFor(e)[0];
  if (!e.install_verified) return `NOT verified: ${e.verification}`;
  return fitsStack(e, stack) ? null : `needs ${e.stack}, so it does not fit ${stack}`;
}

export function installPlan(entryIds, { stack = "", package_manager: manager } = {}) {
  const known = [...new Set(entryIds)].filter((id) => byId.has(id)).map((id) => byId.get(id));
  const refused = known.filter((e) => whyNot(e, stack));
  const usable = known.filter((e) => !refused.includes(e));
  const ids = usable.filter((e) => !isPythonTool(e)).map((e) => e.id); // the rest leave nothing in the project to pin
  const others = usable.filter((e) => e.pin.kind !== "skill" && e.id !== 13)
    .sort((a, b) => ORDER.indexOf(a.pin.kind) - ORDER.indexOf(b.pin.kind) || a.id - b.id);
  // When one entry names a version and another does not, both get the tested one.
  const versions = new Map(usable.flatMap((e) => e.pin.packages ?? []).filter((p) => p.version).map((p) => [p.name, p.version]));
  const npmStep = (e) => ({ entry: e.name, commands: pinnedCommands(e, { manager: manager ?? "npm", versions, next: isNext(stack) }), ...stepNote(e, stack) });
  const steps = [
    ...(ids.length ? [{ entry: "Record the tested versions", commands: [pinCommand(ids)],
      note: "Before installing, so check and undo know what was there first. If it refuses, stop and tell the owner why." }] : []),
    ...(usable.some((e) => e.pin.kind === "skill") ? [{ entry: "Install the skills", commands: [],
      note: `The pin command prints what to do next. Run exactly that. In most projects it is "${RESTORE_SKILLS}"; with an older skills-lock.json pin copies the files itself, and that install command could delete edits. ` +
        "Needs Node 22.20 or newer. Drop \"-a claude-code\" for agents that read .agents/skills." }] : []),
    ...others.filter((e) => e.id === TAILWIND).map(npmStep), // shadcn/ui setup stops when Tailwind is missing
    ...(usable.some(usesShadcn) ? [shadcnSetup] : []),
    ...others.filter((e) => e.id !== TAILWIND).map(npmStep),
  ].map((step, i) => ({ step: i + 1, ...step }));
  const unknown = entryIds.filter((id) => !byId.has(id));
  return {
    note: "Nothing has been run. Run the commands one at a time in the project folder and stop at the first failure. Replace <placeholders>. Commit your work first so git can undo everything." +
      (manager || !others.some((e) => e.pin.packages) ? "" : " Commands are for npm: if the project uses pnpm, yarn or bun, ask again with package_manager."),
    ...(usable.some(usesShadcn) ? { new_project: newProject(stack) } : {}),
    ...stackNote(stack), ...(unknown.length ? { unknown_entry_ids: unknown } : {}),
    ...(refused.length ? { refused: refused.map((e) => ({ id: e.id, name: e.name, why: whyNot(e, stack) })) } : {}),
    ask_owner_first: usable.map((e) => ({ id: e.id, name: e.name, why: reasonsToAsk(e) })).filter((e) => e.why.length),
    steps, warnings: Object.fromEntries(usable.map((e) => [e.name, warningsFor(e)]).filter(([, w]) => w.length)),
    afterwards: !ids.length ? [] : ["Type check and build: installing is not the same as working.",
      "Look at the page at desktop and phone width before calling it done.",
      `npx -y skilllineup@${VERSION} check   # are the installed files still the tested versions?`,
      `npx -y skilllineup@${VERSION} undo    # shows what it would remove; add --apply to do it`],
  };
}

export function libraryStats() {
  const count = (list, key) => Object.fromEntries([...new Set(list.map(key))].map((k) => [k, list.filter((e) => key(e) === k).length]));
  const verified = LIBRARY.filter((e) => e.install_verified);
  return { version: VERSION, total: LIBRARY.length, install_verified: verified.length,
    by_category: count(LIBRARY, (e) => e.category), by_test: count(verified, (e) => e.verification_level), by_pin: count(verified, pinStatus) };
}
