// Plain requests, the way people type them, and what should come first.
// null means: nothing in the library does this, so say nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findBundle, searchLibrary } from "../src/finder.mjs";

const PRIMITIVES = ["Radix Primitives", "Base UI", "HeroUI", "Mantine", "React Aria Components"];
const FIRST = {
  "data table": "TanStack Table", "toast notifications": "Sonner", "postgres performance": "supabase-postgres-best-practices",
  "drag and drop": "dnd kit", "email templates": "react-email", "excel file": "xlsx", "unused files": "knip", "layout shift": "fix-layout-shift",
  "fill in a pdf form": "pdf", "check my site's seo": "seo-audit", "make a video": "remotion-best-practices", "date picker": "DayPicker",
  "carousel": "Embla Carousel", "rich text editor": "Tiptap", "code editor": "React CodeMirror", "command palette": "cmdk",
  "make my app faster": "vercel-react-best-practices", "my page is slow": "vercel-react-best-practices",
  "make it not look ai generated": ["Impeccable", "frontend-design (Anthropic)", "design-taste-frontend / Taste Skill"],
  "make it look better": ["Impeccable", "frontend-design (Anthropic)", "design-taste-frontend / Taste Skill"],
  "review the design": "web-design-guidelines (Vercel)", "audit my ui": "web-design-guidelines (Vercel)",
  "check accessibility": ["axe-playwright", "web-design-guidelines (Vercel)"], "the button is not accessible": ["axe-playwright", "web-design-guidelines (Vercel)", "React Aria Components", "dnd kit"],
  "modal dialog": PRIMITIVES, "popup": PRIMITIVES, "tooltip": PRIMITIVES, "dropdown menu": PRIMITIVES,
  "improve google ranking": "seo-audit", "my site is not ranking on google": "seo-audit", "write a plan": "writing-plans", "fix a bug": "systematic-debugging",
  "image upload": "react-dropzone", "users can not upload files": "react-dropzone", "image slider": "Embla Carousel",
  "infinite scroll": "TanStack Virtual", "dark mode": "better-colors", "add a login page": ["auth0", "supabase"], "my page is not responsive": ["better-layout", "mobile-native"],
  "not sure which date picker to use": "DayPicker", "no more layout shift": "fix-layout-shift", "stress test my ui with bad data": "break-ui",
  "audit animations": "improve-animations", "security review of my pull request": "Trail of Bits differential-review", "compress images": "sharp",
  "end to end tests": ["@playwright/test", "playwright-cli"], "unit tests": "vitest", "accept payments": "stripe-best-practices",
  "lint typescript": ["typescript-eslint", "biome"], "error monitoring": "sentry-instrument", "form validation": "React Hook Form",
  "a11y audit": ["axe-playwright", "web-design-guidelines (Vercel)"], "generate images": "flux-image-best-practices", "flowchart in docs": ["mermaid-cli", "React Flow"],
  "my images are too big": "sharp", "why is my react app rerendering": "vercel-react-best-practices", "debug memory leak": ["chrome-devtools-mcp", "systematic-debugging", "memory-leak-debugging (Chrome DevTools)"],
  "react native gestures": "expo-animation", "week view scheduler": "FullCalendar", "row level security": ["supabase-postgres-best-practices", "supabase"],
  "optimize svg icons": "svgo", "fuzz test my parser": "property-based-testing", "write tests for my functions": "vitest", "code review": "Trail of Bits differential-review",
  "show a success message": "Sonner", "sidebar": "shadcn/ui", "uuid generation": null, "push notifications": null, "git commit messages": null, "date formatting": null,
  "write my homepage text": "copywriting", "make my text easier to read": "better-typography", "sign in with google": ["auth0", "supabase"], "add a chatbot": "Kokonut UI",
  "tell me if a package is risky": "Trail of Bits supply-chain-risk-auditor", "my site takes forever to load": "vercel-react-best-practices", "track visitors": "analytics",
  "moving gradient background": "ShaderGradient", "shader effects for my hero": ["Shaders", "Paper Shaders"], "show a 3d scan of a product on my site": "Spark",
  "let users export a video in the browser": "Mediabunny", "turn html into a video": "HyperFrames CLI", "infographic from text": "AntV Infographic",
  "explain how an engine works in 3d": "Inkworks", "let the ai generate ui from my components": "json-render", "voice input without a server": "Moonshine Voice (web)",
  "build an app inside chatgpt or claude": "create-mcp-app (MCP Apps)", "let ai agents use my website": "use-webmcp-tool", "test my ai agent": "promptfoo-evals",
  "run several coding agents at once": "worktrunk", "is my github action with ai open to prompt injection": "Trail of Bits agentic auditor",
  "query a big csv in the browser": "DuckDB-Wasm", "linked charts over millions of rows": "Mosaic vgplot", "3d printable part": ["Manifold", "replicad"],
  "export a step file": "replicad", "design a circuit board": "tscircuit", "teach me something new": "teach",
  "check my postgres migration before deploy": ["safe-migrate", "squawk"], "see what my agent actually did": "Agent Trace (agent-strace)",
  "did the agent really run the tests": "Agent Trace (agent-strace)", "test my prompts": "promptfoo-evals", "show how a gearbox works": "Inkworks", "an interactive screen inside claude": "create-mcp-app (MCP Apps)", "test my app": ["test-driven-development", "@playwright/test", "playwright-cli", "vitest"],
  "copy to clipboard": null, "qr code": null, "web scraping": null, "the of and zzzz": null, "don't use stripe, need payments": null,
};
for (const [query, want] of Object.entries(FIRST)) test(`"${query}" finds ${want ?? "nothing"}`, () => {
  const [first] = searchLibrary({ query }).results;
  if (want === null) assert.equal(first, undefined, first?.name);
  else assert.ok([want].flat().includes(first?.name), `got ${first?.name}`);
});

test("I have no idea how to add charts", () => {
  assert.match(searchLibrary({ query: "I have no idea how to add charts" }).results[0].job, /chart|visualization/i);
  assert.match(searchLibrary({ query: "animation is not smooth" }).results[0].job, /scroll|motion|animation/i);
});

const picks = (goal, options = {}) => findBundle({ goal, ...options }).picks;
test("limits remove the job they rule out", () => {
  for (const constraints of ["no animation", "no motion", "without animations"]) assert.equal(picks("marketing page", { constraints }).motion_runtime, undefined, constraints);
  for (const { install } of Object.values(picks("site", { constraints: "no react" }))) assert.doesNotMatch(install.join(), /react|shadcn/);
  assert.doesNotMatch(picks("site", { constraints: "no tailwind" }).component_source.name, /shadcn|Magic|Cult/);
  assert.ok(picks("admin dashboard").charts); assert.ok(picks("sales page with charts").charts);
  for (const goal of ["recipe app for data entry", "data privacy policy page"]) assert.equal(picks(goal).charts, undefined, goal);
});

// Phrases about agents and explaining must not take over ordinary requests.
const NOT_FIRST = {
  "explain how auth works": "Inkworks", "show how our billing works": "Inkworks", "write tests for claude": "create-mcp-app (MCP Apps)",
  "deploy to vercel for claude": "create-mcp-app (MCP Apps)", "memory for claude": "create-mcp-app (MCP Apps)", "add auth for claude desktop": "create-mcp-app (MCP Apps)",
};
for (const [query, wrong] of Object.entries(NOT_FIRST)) test(`"${query}" does not start with ${wrong}`, () => {
  assert.notEqual(searchLibrary({ query }).results[0]?.name, wrong);
});

const COVERED = {
  "security holes": /Trail of Bits/, "security audit of my code": /Trail of Bits/, "people keep breaking into accounts": /Trail of Bits|supabase/,
  "make my website work properly on phones": /mobile-native|better-layout/, "buttons feel nice when you press them": /emil-design-eng|improve-animations|Motion/,
};
for (const [query, name] of Object.entries(COVERED)) test(`"${query}" reaches ${name}`, () => {
  const names = searchLibrary({ query }).results.map((e) => e.name);
  assert.ok(names.some((n) => name.test(n)), names.join() || "nothing");
});
test("a CI pipeline request is not a Postgres linter", () => assert.deepEqual(searchLibrary({ query: "set up a CI pipeline with GitHub Actions" }).results, []));
