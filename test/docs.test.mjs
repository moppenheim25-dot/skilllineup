import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render } from "../scripts/build-readme.mjs";
import { VERSION } from "../src/pins.mjs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the README matches the library", () => {
  assert.equal(read("../README.md"), render(read("../scripts/README.template.md")), "run npm run readme");
  assert.doesNotMatch(read("../README.md"), /\{[A-Za-z]+\}/);
});

test("public text makes no promise of safety and uses no long dashes", () => {
  for (const file of ["../README.md", "../skills/skill-lineup/SKILL.md", "../package.json"]) {
    assert.doesNotMatch(read(file), /\u2014|guarantee|is safe\b|are safe\b/i, file);
    assert.doesNotMatch(read(file), /\/Users\/|\/private\/tmp/i, file);
  }
});

test("versions agree", () => assert.equal(JSON.parse(read("../package-lock.json")).version, VERSION));
