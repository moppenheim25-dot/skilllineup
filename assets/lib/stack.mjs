// Which entries work in which kind of project. Each entry's `needs` field is one of:
//   any  web  node  react  next  react-native
const REACT = /\b(react|mern|t3|next(\.?js)?|remix|preact|gatsby|shadcn)\b/i;
const NATIVE = /\breact[\s-]?native\b|\bexpo\b/gi;
const OTHER_WEB = /\b(vue|nuxt|svelte(kit)?|angular|solid(\.?js)?|astro|qwik|ember|lit|html|vanilla|jquery|wordpress|eleventy)\b/i;
const NODE = /\b(node|express|fastify|nestjs|hono|bun|deno|electron)\b/i;
const NATIVE_APP = /\b(flutter|swift(ui)?|ios|android|kotlin|unity)\b/i;
// Words that say nothing about the framework; the tested setup is then the best guess.
const NEUTRAL = /\b(vite|typescript|javascript|ts|js|tailwind(\s?css)?|css|web|site|app|v?\d+(\.\d+)*)\b/gi;

const NOT_THIS = /\b(no|not|without)\s+(react[\s-]?native|next(\.?js)?|[\w.]+)/gi;
const wanted = (stack) => stack.replace(NOT_THIS, " ");

function allowedNeeds(described = "") {
  const stack = wanted(described);
  const native = NATIVE.test(stack); NATIVE.lastIndex = 0;
  const rest = stack.replace(NATIVE, " ");
  const allowed = new Set(["any"]);
  const allow = (...needs) => needs.forEach((need) => allowed.add(need));
  if (native) allow("react-native", "node");
  if (REACT.test(rest)) allow("react", "web", "node");
  if (/\bnext(\.?js)?\b/i.test(rest)) allow("next");
  if (OTHER_WEB.test(rest)) allow("web", "node");
  if (NODE.test(rest)) allow("node", "web");
  if (allowed.size > 1 || NATIVE_APP.test(rest)) return allowed;
  if (!rest.replace(NEUTRAL, "").match(/[a-z]/i)) allow("react", "next", "web", "node");
  else allow("web"); // Django, Rails, Laravel and so on: they still serve web pages
  return allowed;
}
export const fitsStack = (entry, stack) => allowedNeeds(stack).has(entry.needs);
export const isNext = (stack = "") => /\bnext(\.?js)?\b/i.test(wanted(stack));
// Only plain Vite + React was tested for everything.
export const isTestedStack = (stack = "") => !stack.trim() || (allowedNeeds(stack).has("react") && !isNext(stack) && !/remix|preact|gatsby/i.test(stack) && !OTHER_WEB.test(stack));

export const PACKAGE_MANAGERS = {
  npm: { add: "npm install --save-exact", dev: "-D", remove: "npm uninstall", locks: ["package-lock.json", "npm-shrinkwrap.json"] },
  pnpm: { add: "pnpm add --save-exact", dev: "-D", remove: "pnpm remove", locks: ["pnpm-lock.yaml"] },
  yarn: { add: "yarn add --exact", dev: "-D", remove: "yarn remove", locks: ["yarn.lock"] },
  bun: { add: "bun add --exact", dev: "-d", remove: "bun remove", locks: ["bun.lock", "bun.lockb"] },
};
