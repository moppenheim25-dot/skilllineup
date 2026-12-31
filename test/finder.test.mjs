import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES, LIBRARY, PACKS, byId, findBundle, findEntry, getPack, installPlan, searchLibrary, warningsFor } from "../src/finder.mjs";
import { VERSION, isRevoked, pinnedCommands, pinStatus } from "../src/pins.mjs";
import { splitWishes } from "../src/relevance.mjs";
import { fitsStack } from "../src/stack.mjs";

const names = (goal, options = {}) => Object.values(findBundle({ goal, ...options }).picks).map((p) => p.name);
const search = (query, options = {}) => searchLibrary({ query, ...options }).results;

test("every entry is complete and uniquely named", () => {
  assert.equal(byId.size, LIBRARY.length);
  assert.equal(new Set(LIBRARY.map((e) => e.name)).size, LIBRARY.length);
  for (const e of LIBRARY) {
    for (const field of ["name", "job", "category", "slot", "stack", "needs", "install", "license", "trust_tier", "source", "pin", "verification_level"])
      assert.ok(e[field], `${e.name} lacks ${field}`);
    assert.equal(e.install_verified, e.verification_level !== "none", e.name);
    assert.doesNotMatch(e.license, /check repo/i, e.name);
  }
});

test("every skill pins a commit, a fingerprint and a path", () => {
  for (const { name, pin } of LIBRARY.filter((e) => e.pin.kind === "skill")) {
    assert.match(pin.commit, /^[0-9a-f]{40}$/, name);
    assert.match(pin.computed_hash, /^[0-9a-f]{64}$/, name);
    assert.match(pin.raw_hash, /^[0-9a-f]{64}$/, name);
    assert.match(pin.skill_path, /SKILL\.md$/, name);
  }
});

test("printed commands are commands, not prose", () => {
  for (const e of LIBRARY.filter((x) => x.install_verified)) {
    for (const command of pinnedCommands(e)) {
    assert.match(command, /^(npm install|npx|pipx install) /, e.name);
    assert.doesNotMatch(command, /, |&&|\bthen\b|copy component/, e.name);
    if (pinStatus(e) === "exact" && e.pin.kind === "npm") for (const { name, version } of e.pin.packages) assert.ok(pinnedCommands(e).join(" ").includes(`${name}@${version}`), name);
    }
  }
});

test("each pack gives each job to one verified entry", () => {
  for (const { name, entry_ids } of PACKS) {
    const entries = entry_ids.map((id) => byId.get(id));
    assert.ok(entries.every((e) => e?.install_verified), name);
    assert.equal(new Set(entries.map((e) => e.slot)).size, entries.length, name);
    assert.equal(getPack(name).entries.length, entries.length);
  }
});

test("words the library does not use still find something", () => {
  for (const query of ["authentication", "a11y", "sql injection", "vulnerabilities"]) assert.ok(search(query).length, query);
  assert.deepEqual(search("the of and zzzz"), []);
});

test("negated words are avoided, not matched", () => {
  assert.deepEqual(splitWishes("clean site, no heavy 3D, dark").avoids, ["heavy", "3d"]);
  assert.ok(!names("marketing page", { constraints: "no charts" }).some((n) => /chart/i.test(n)));
  assert.ok(!search("animation library without react").some((e) => /react/i.test(e.name)));
});

test("filler words do not pull in heavy libraries", () => {
  for (const goal of ["a website for a dentist", "website for dentist", "data privacy policy page"])
    assert.ok(!names(goal).some((n) => /Three|Remotion|Rive/.test(n)), goal);
});

test("bundles hold only design entries that need no approval", () => {
  for (const goal of ["dashboard with charts and auth", "secure marketing site", "AI chat product", "playful brand page"])
    for (const pick of Object.values(findBundle({ goal }).picks)) {
      assert.equal(pick.category, "design"); assert.equal(pick.needs_approval, undefined, pick.name);
    }
});

test("each kind of project is offered only what can work there", () => {
  const offered = (stack) => LIBRARY.filter((e) => fitsStack(e, stack)).map((e) => e.name);
  for (const stack of ["Svelte", "Vue 3 + Vite", "Nuxt", "Angular", "plain HTML", "Django", "Rails", "Laravel", "Go", "Flutter", "React Native", "Expo", "Python"]) {
    const list = offered(stack);
    assert.ok(!list.some((n) => ["shadcn/ui", "Lucide", "TanStack Table", "Sonner", "vercel-react-view-transitions"].includes(n)), stack);
    assert.ok(list.includes("systematic-debugging"), stack);
    assert.ok(findBundle({ goal: "site", stack }).stack_note, stack);
  }
  for (const stack of ["", "React", "Next.js 16", "Astro with React", "Vite + TypeScript + Tailwind", "Remix", "Django + React"])
    assert.ok(offered(stack).includes("TanStack Table"), stack);
  assert.ok(offered("Svelte").includes("GSAP")); assert.ok(offered("Django").includes("GSAP"));
  assert.ok(offered("Expo").includes("expo-animation")); assert.ok(!offered("React").includes("expo-animation"));
  assert.ok(offered("Next.js").includes("next-dev-loop")); assert.ok(!offered("Vue").includes("next-dev-loop"));
  assert.equal(findBundle({ goal: "site", stack: "React" }).stack_note, undefined);
});

test("a package that needs React says so", () => {
  for (const e of LIBRARY.filter((x) => (x.pin.packages ?? []).some((p) => /react/.test(p.name) && x.name !== "react-email"))) assert.equal(e.needs, "react", e.name);
});

test("an exact name wins, and an unclear one lists the choices", () => {
  assert.equal(findEntry({ name: "supabase" }).name, "supabase");
  assert.equal(findEntry({ name: "Motion" }).name, "Motion");
  assert.ok(findEntry({ name: "react" }).choose_one.length > 1);
  assert.match(findEntry({}).error, /id or a name/);
});

test("warnings name approval, scanner and license problems", () => {
  const warned = (name) => warningsFor(LIBRARY.find((e) => e.name === name)).join(" ");
  for (const name of ["supabase", "stripe-best-practices", "cf-cli"]) assert.match(warned(name), /ASK THE OWNER FIRST/, name);
  assert.match(warned("playwright-cli"), /Scanner rated this high/);
  assert.match(warned("Remotion"), /License or terms/);
});

test("nothing we say calls an entry safe", () => {
  for (const e of LIBRARY) assert.doesNotMatch(JSON.stringify(findEntry({ id: e.id })), /\bis safe\b|Gen Safe|Socket Safe|Snyk Safe/i, e.name);
});

test("the plan records everything first, then installs, in order", () => {
  const plan = installPlan([33, 92, 1, 26, 9999]);
  assert.deepEqual(plan.steps.map((s) => s.commands), [[`npx -y skilllineup@${VERSION} pin 33 92 1`],
    [], ["npm install --save-exact gsap@3.15.1"]]);
  assert.match(plan.steps[1].note, /pin command prints what to do next/);
  assert.deepEqual(plan.unknown_entry_ids, [9999]);
  assert.equal(plan.refused[0].id, 26);
  assert.match(plan.afterwards.join(" "), /check.*undo/);
});

test("the plan refuses what does not fit the project", () => {
  const plan = installPlan([19, 69, 33], { stack: "Vue" });
  assert.deepEqual(plan.refused.map((e) => e.id), [19, 69]);
  assert.ok(!plan.steps.some((s) => /shadcn/.test(s.commands.join())));
  assert.deepEqual(installPlan([69], { stack: "Python" }).steps, []);
});

test("shadcn setup comes after Tailwind and before what depends on it", () => {
  const plan = installPlan([19, 13, 12, 1]);
  assert.deepEqual(plan.steps.map((s) => s.entry), ["Record the tested versions", "Install the skills", "Tailwind CSS", "shadcn/ui setup", "Magic UI"]);
  assert.match(plan.steps[3].commands[0], /^npx shadcn@4\.24\.1 init (?!.*-n )/);
  assert.match(plan.steps[3].note, /components\.json.*path alias/);
  assert.match(plan.new_project, /empty folder.*-t vite.*-n <project-name>/);
  assert.match(installPlan([19], { stack: "Next.js" }).new_project, /-t next/);
  assert.equal(installPlan([33]).new_project, undefined);
});

test("the plan passes on the warnings of what it installs", () => {
  const { warnings, ask_owner_first } = installPlan([76, 127]);
  assert.match(warnings["playwright-cli"].join(), /Scanner rated this high/);
  assert.ok(ask_owner_first.some((e) => e.id === 127));
});

test("a stack described by what it is not", () => {
  const next = byId.get(113); const native = byId.get(96);
  assert.ok(!fitsStack(next, "React (no Next)")); assert.ok(!fitsStack(native, "React, not React Native"));
  assert.ok(fitsStack(byId.get(71), "React, not React Native")); assert.ok(fitsStack(byId.get(71), "MERN"));
  assert.ok(!fitsStack(byId.get(50), "React Native"));
});

test("a tested version is never replaced by the newest one", () => {
  for (const [ids, name, version] of [[[35, 36], "three", "0.188.0"], [[20, 30], "motion", "15.0.3"]])
    assert.doesNotMatch(installPlan(ids).steps.flatMap((s) => s.commands).join(" ") + " ", new RegExp(` ${name}(@(?!${version.replaceAll(".", "\\.")})| )`));
});

test("each package manager gets its own command", () => {
  const command = (package_manager) => installPlan([33], { package_manager }).steps.at(-1).commands[0];
  assert.equal(command("pnpm"), "pnpm add --save-exact gsap@3.15.1");
  assert.equal(command("yarn"), "yarn add --exact gsap@3.15.1");
  assert.equal(command("bun"), "bun add --exact gsap@3.15.1");
  assert.match(installPlan([33]).note, /package_manager/);
});

test("replies stay small enough to read", () => {
  assert.ok(JSON.stringify(findBundle({ goal: "admin dashboard with charts" })).length < 6000);
  assert.ok(JSON.stringify(searchLibrary({ query: "design" })).length < 7000);
});

test("revocations match by entry, repo and package version", () => {
  const motion = byId.get(32);
  assert.ok(isRevoked(motion, [{ package: "motion", version: "15.0.3" }]));
  assert.ok(!isRevoked(motion, [{ package: "motion", version: "1.0.0" }]));
  assert.ok(isRevoked(byId.get(1), [{ repo: "anthropics/skills" }]));
});

test("every category can be browsed", () => {
  for (const category of CATEGORIES) assert.ok(searchLibrary({ category }).results.every((e) => e.category === category));
});

test("Next.js projects get the Next.js setup and its traps", () => {
  const plan = installPlan([12, 45, 71], { stack: "Next.js" });
  const step = (name) => plan.steps.find((s) => s.entry === name);
  assert.deepEqual(step("Tailwind CSS").commands, ["npm install --save-exact tailwindcss@4.3.5 @tailwindcss/postcss@4.3.5"]);
  assert.match(step("Tailwind CSS").note, /postcss\.config/); assert.doesNotMatch(step("Tailwind CSS").note, /vite/);
  assert.match(step("Recharts").note, /use client.*Suspense/); assert.match(step("TanStack Table").note, /use client/);
  assert.match(installPlan([12]).steps.at(-1).commands[0], /@tailwindcss\/vite@4\.3\.5/);
  assert.match(search("data table", { stack: "Next.js" })[0].on_next_js.join(" "), /16\.5\.3/);
  assert.equal(search("data table")[0].on_next_js, undefined);
});

test("an entry that did not pass its test gets no install commands, and says why", () => {
  for (const id of [23, 30, 46, 49]) {
    const plan = installPlan([id]);
    assert.deepEqual(plan.steps, [], `entry ${id}`); assert.equal(plan.refused[0].id, id); assert.match(plan.refused[0].why, /^NOT verified: /);
  }
  assert.deepEqual(installPlan([23, 33]).refused.map((e) => e.id), [23]);
});

test("a plan asks the owner first about every high or critical scanner rating, and about paid terms", () => {
  const risky = LIBRARY.filter((e) => e.install_verified && ["high", "critical"].includes(e.scanner?.severity));
  assert.ok(risky.length > 5);
  for (const e of risky) assert.match(installPlan([e.id]).ask_owner_first[0]?.why.join(" ") ?? "", /scanner rated it (high|critical)/, e.name);
  assert.match(installPlan([39]).ask_owner_first[0].why.join(" "), /paid or licensed use/);
  assert.deepEqual(installPlan([33]).ask_owner_first, []);
});

test("only a license that really limits use is said to limit it", () => {
  const plain = /^(MIT|ISC|Apache-2\.0|BSD-3-Clause|MIT OR Apache-2\.0)( \([^)]*\))?$/;
  for (const e of LIBRARY.filter((x) => plain.test(x.license))) assert.notEqual(e.trust_tier, "C", `${e.name}: ${e.license}`);
});
