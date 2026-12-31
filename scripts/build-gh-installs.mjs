// Records what `gh skill install` writes for each tested skill, using the real gh.
//   node scripts/build-gh-installs.mjs [path to gh]     (needs gh 2.90+ and GH_TOKEN)
// Run it after any pin changes. Skills are downloaded, never run.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ghFingerprint } from "../src/ghskill.mjs";

const gh = process.argv[2] ?? "gh";
const library = JSON.parse(readFileSync(new URL("../data/library.json", import.meta.url)));
const out = {};
const scratch = mkdtempSync(join(tmpdir(), "gh-installs-"));
try {
  for (const { id, pin } of library.filter((e) => e.pin.kind === "skill")) {
    const dir = join(scratch, String(id));
    execFileSync(gh, ["skill", "install", pin.repo, pin.skill_path, "--pin", pin.commit, "--dir", dir, "--allow-hidden-dirs"],
      { env: { ...process.env, HOME: scratch }, stdio: "pipe", maxBuffer: 20_000_000 });
    const [name, ...others] = readdirSync(dir);
    if (!name || others.length) throw new Error(`${id}: expected one folder`);
    const folder = join(dir, name);
    const tree_sha = readFileSync(join(folder, "SKILL.md"), "utf8").match(/^    github-tree-sha: ([0-9a-f]{40})$/m)?.[1];
    const { text, raw, odd } = ghFingerprint(folder, pin.commit);
    if (!tree_sha || odd.length) throw new Error(`${id}: cannot record (${odd.join(", ") || "no tree sha"})`);
    out[id] = { commit: pin.commit, tree_sha, text, raw };
  }
  writeFileSync(new URL("../data/gh-installs.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
  console.log(`recorded ${Object.keys(out).length}`);
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); // gh can still be writing in HOME
}
