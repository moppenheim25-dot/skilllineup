// Entry fields end up in folder paths, the lock file and shell commands.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIBRARY } from "../src/finder.mjs";

const skills = LIBRARY.filter((e) => e.pin.kind === "skill");

test("no two skills share a folder name, whatever the case", () => {
  assert.equal(new Set(skills.map((e) => e.pin.skill.toLowerCase())).size, skills.length);
});

test("skill fields hold nothing but a plain name, repository and path", () => {
  for (const { name, pin } of skills) {
    assert.match(pin.skill, /^[a-z0-9][a-z0-9._-]{0,63}$/, name);
    assert.match(pin.repo, /^[A-Za-z0-9-]+\/[A-Za-z0-9_][A-Za-z0-9._-]*$/, name);
    assert.doesNotMatch(pin.skill_path, /(^|\/)\.\.(\/|$)|^\/|\\/, name);
  }
});

test("package names and versions cannot carry shell syntax", () => {
  for (const { name, pin } of LIBRARY) {
    for (const p of [...(pin.packages ?? []), ...(pin.next_packages ?? [])]) {
      assert.match(p.name, /^(@[a-z0-9-~][a-z0-9-._~]*\/)?([a-z0-9-~][a-z0-9-._~]*)?(<[a-z]+>)?$/, name);
      if (p.version) assert.match(p.version, /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, name);
    }
  }
});
