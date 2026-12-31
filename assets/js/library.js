// Instant search and filters over the library rows.
import { PAGE_SIZE, moreLabel, pagedCountText, readShown, withShown } from "./paging.js";
import { FILTER_KEYS, isSearchShortcut, matches, nameRank, readFilters, toQuery } from "./search.js";

function collectRows(list) {
  return [...list.querySelectorAll("[data-entry]")].map((node) => ({ node, record: { ...node.dataset } }));
}

const readForm = (form) => Object.fromEntries(FILTER_KEYS.map((key) => [key, form.elements[key]?.value ?? ""]));

function fillForm(form, filters) {
  for (const key of FILTER_KEYS) {
    const field = form.elements[key];
    if (!field) continue;
    const value = filters[key] ?? "";
    const known = !field.options || [...field.options].some((option) => option.value === value);
    field.value = known ? value : "";
  }
}

function order(page, q) {
  // Name matches move to the top. The document order changes too, so Tab follows what is seen.
  const ranked = page.rows.map((row) => ({ row, rank: nameRank(row.record, q) })).sort((a, b) => a.rank - b.rank);
  const nodes = ranked.map(({ row }) => row.node);
  if (nodes.some((node, i) => page.list.children[i] !== node)) page.list.append(...nodes);
  return ranked.map(({ row }) => row);
}

function paintMore(page, remaining) {
  if (!page.more) return;
  page.more.hidden = remaining <= 0;
  if (remaining > 0) page.more.textContent = moreLabel(remaining);
}

// Search and filters look at every entry; only the showing is a page at a time.
function apply(page) {
  const filters = readForm(page.form);
  const query = toQuery(filters);
  if (page.query !== null && page.query !== query) page.shown = PAGE_SIZE; // a new question starts at the top
  page.query = query;
  const limit = page.more ? page.shown : Infinity; // no button, no paging
  let matched = 0;
  for (const { node, record } of order(page, filters.q)) {
    const found = matches(record, filters);
    if (found) matched += 1;
    node.hidden = !found || matched > limit;
  }
  const visible = Math.min(matched, limit);
  const text = pagedCountText(visible, matched, page.rows.length);
  if (page.count && page.count.textContent !== text) page.count.textContent = text; // a live region: read once per change
  if (page.empty) page.empty.hidden = matched > 0;
  paintMore(page, matched - visible);
}

// Phones start with the selects folded, unless one is already in use. Wide screens keep them open.
function foldFilters(form) {
  const more = form.querySelector("[data-more-filters]");
  if (!more) return;
  const wide = window.matchMedia("(min-width: 40rem)");
  const summary = more.querySelector("summary");
  const inUse = () => FILTER_KEYS.filter((key) => key !== "q" && form.elements[key]?.value).length;
  const label = () => { summary.textContent = inUse() ? `Filters (${inUse()} on)` : "Filters"; };
  const fit = () => { more.open = wide.matches || inUse() > 0; label(); };
  wide.addEventListener("change", fit);
  form.addEventListener("change", label);
  form.addEventListener("reset", () => setTimeout(label, 0));
  window.addEventListener("popstate", fit);
  fit();
}

function syncAddress(page) {
  try {
    history.replaceState(history.state, "", `${location.pathname}${withShown(page.query, page.shown)}${location.hash}`);
  } catch {
    // Some browsers refuse this for local files; filtering still works.
  }
}

function update(page) {
  apply(page);
  syncAddress(page);
}

// Focus lands on the first new row, so reading carries on from there.
function showMore(page) {
  const seen = new Set(page.rows.filter(({ node }) => !node.hidden).map(({ node }) => node));
  page.shown += PAGE_SIZE;
  update(page);
  [...page.list.children].find((node) => !node.hidden && !seen.has(node))?.querySelector("a")?.focus();
}

function onSearchKey(event, page) {
  const input = event.target;
  if (event.key === "Escape" && input.value) {
    event.preventDefault();
    input.value = "";
    update(page);
  }
  if (event.key === "Enter") {
    event.preventDefault();
    [...page.list.children].find((node) => !node.hidden)?.querySelector("a")?.focus();
  }
}

export function initLibrary() {
  const form = document.querySelector("[data-filters]");
  const list = document.querySelector("[data-results]");
  if (!form || !list) return;
  const page = { form, list, rows: collectRows(list), count: document.querySelector("[data-result-count]"), empty: document.querySelector("[data-empty]"), more: document.querySelector("[data-more]"), shown: PAGE_SIZE, query: null };
  const refresh = () => update(page);
  page.more?.addEventListener("click", () => showMore(page));
  form.addEventListener("input", refresh);
  form.addEventListener("change", refresh);
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("reset", () => setTimeout(() => {
    for (const key of FILTER_KEYS) if (form.elements[key]) form.elements[key].value = "";
    refresh();
  }, 0));
  const search = form.elements.q;
  search?.addEventListener("keydown", (event) => onSearchKey(event, page));
  search?.setAttribute("aria-keyshortcuts", "/");
  document.addEventListener("keydown", (event) => {
    if (!search || !isSearchShortcut(event)) return;
    event.preventDefault();
    search.focus();
  });
  const fromAddress = () => {
    fillForm(form, readFilters(location.search));
    Object.assign(page, { shown: readShown(location.search), query: null });
    apply(page);
  };
  window.addEventListener("popstate", fromAddress);
  form.hidden = false;
  fromAddress();
  foldFilters(form);
}
