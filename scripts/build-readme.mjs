// Fills the numbers in README.md from the library, so they cannot go stale.
import { readFileSync, writeFileSync } from "node:fs";
import { LIBRARY } from "../src/finder.mjs";

const { engines } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const level = (name) => LIBRARY.filter((e) => e.verification_level === name).length;
const next = LIBRARY.filter((e) => e.next_js?.render === "pass").length;
const values = {
  SKILLS: LIBRARY.filter((e) => e.pin.kind === "skill").length,
  TOTAL: LIBRARY.length, VERIFIED: LIBRARY.filter((e) => e.install_verified).length,
  render: level("render"), run: level("run"), install: level("install"), reviewed: LIBRARY.filter((e) => e.review).length,
  NODE: engines.node.replace(">=", ""),
  NEXT: next ? `${next} of the UI libraries were also built and\nrendered on Next.js; each entry says so.` : "Next.js was not tested.",
};
export const render = (template) => template.replace(/\{(\w+)\}/g, (whole, key) => values[key] ?? whole);

if (process.argv[1]?.endsWith("build-readme.mjs"))
  writeFileSync(new URL("../README.md", import.meta.url), render(readFileSync(new URL("README.template.md", import.meta.url), "utf8")));
