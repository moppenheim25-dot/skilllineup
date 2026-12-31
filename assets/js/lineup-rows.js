// The list of chosen entries. `entry` is the library record; only its text is used.
import { el } from "./dom.js";
import { clean } from "./plan.js";

const href = (root, entry) => entry.slug
  ? `${root}e/${encodeURIComponent(entry.slug)}/index.html`
  : `${root}library/index.html?${new URLSearchParams({ q: entry.name })}`;

export const lineupRow = (doc, entry, root) => el(doc, "li", { class: "lineup-item" },
  el(doc, "span", { class: "plate" }, el(doc, "span", { class: "sr-only" }, "Number "), String(entry.id)),
  el(doc, "a", { class: "lineup-name", href: href(root, entry) }, clean(entry.name)),
  el(doc, "button", { type: "button", class: "btn lineup-remove", "data-lineup-remove": entry.id, "aria-label": `Remove: ${clean(entry.name)}` }, "Remove"));
