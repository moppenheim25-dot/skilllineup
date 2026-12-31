// Pure search and filter rules for the library page.
export const FILTER_KEYS = ["q", "category", "job", "kind", "level", "pin", "licence"];

export const fold = (text) => String(text ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
export const words = (query) => fold(query).split(/\s+/).filter(Boolean);

export function matches(record, filters) {
  const text = fold(record.search);
  return words(filters.q).every((word) => text.includes(word)) &&
    FILTER_KEYS.every((key) => key === "q" || !filters[key] || record[key] === filters[key]);
}

export function readFilters(queryString) {
  const params = new URLSearchParams(queryString);
  return Object.fromEntries(FILTER_KEYS.map((key) => [key, params.get(key) ?? ""]).filter(([, value]) => value));
}

export function toQuery(filters) {
  const pairs = FILTER_KEYS.map((key) => [key, String(filters[key] ?? "").trim()]).filter(([, value]) => value);
  return pairs.length ? `?${new URLSearchParams(pairs)}` : "";
}

export function countText(shown, total) {
  const noun = total === 1 ? "entry" : "entries";
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}

export const isTypingTarget = (target) =>
  Boolean(target?.isContentEditable) || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName);

export const isSearchShortcut = (event) =>
  event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey && !isTypingTarget(event.target);

// 0: that is its name. 1: the words are in its name. 2: found somewhere else.
export function nameRank(record, q) {
  const asked = words(q);
  if (!asked.length) return 2;
  const names = words(record.name ?? "");
  if (names.includes(asked.join(" "))) return 0;
  return asked.every((word) => (record.name ?? "").includes(word)) ? 1 : 2;
}
