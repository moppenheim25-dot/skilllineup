// The lineup page: the chosen entries and the commands that install them.
import { announce } from "./announce.js";
import { el } from "./dom.js";
import { readLineup, saveLineup, onLineupChange } from "./lineup-state.js";
import { lineupRow } from "./lineup-rows.js";
import { planView } from "./plan.js";
import { planNodes } from "./plan-dom.js";
import { addIds, addableIds, parseIds, removeId } from "./store.js";

const LOAD_FAILED = "We could not load the library, so the commands cannot be shown. Reload the page to try again. Your lineup has not been changed.";

// Ids shared in the address (?ids=1,2) join the saved lineup once, then leave the address,
// so that removing one and reloading does not bring it back.
function takeIdsFromAddress(known) {
  const params = new URLSearchParams(location.search);
  if (!params.has("ids")) return;
  const asked = parseIds(params.get("ids"));
  const incoming = addableIds(asked, known);
  const left = asked.length - incoming.length;
  params.delete("ids");
  const query = params.toString();
  try {
    history.replaceState(history.state, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
  } catch {
    // Harmless: the ids are simply merged again next time.
  }
  const trouble = saveLineup(addIds(readLineup(), incoming));
  const skipped = left ? ` ${left} left out: not in the library, or did not pass.` : "";
  announce(`${incoming.length} added from the link.${skipped}${trouble}`);
}

function paint(page, lib) {
  const ids = addableIds(readLineup(), lib.byId);
  const has = ids.length > 0;
  page.empty.hidden = has;
  page.list.hidden = !has;
  page.options.hidden = !has;
  page.list.replaceChildren(...ids.map((id) => lineupRow(document, lib.byId.get(id), page.root)));
  if (!has) return page.output.replaceChildren(...(page.cleared.length ? [actionButton("undo", "Undo clear")] : []));
  const { stack, package_manager: manager } = Object.fromEntries(["stack", "package_manager"].map((n) => [n, page.options.elements[n]?.value ?? ""]));
  const plan = lib.installPlan(ids, { stack, ...(manager ? { package_manager: manager } : {}) });
  page.output.replaceChildren(el(document, "div", { class: "actions" }, actionButton("clear", "Clear my lineup")), ...planNodes(document, planView(plan)));
}

const actionButton = (action, text) => el(document, "button", { type: "button", class: "btn", "data-lineup-action": action }, text);

function onClick(event, page) {
  const remove = event.target.closest("[data-lineup-remove]");
  if (remove) {
    const id = Number(remove.dataset.lineupRemove);
    const index = [...page.list.querySelectorAll("[data-lineup-remove]")].indexOf(remove);
    const trouble = saveLineup(removeId(readLineup(), id));
    const left = page.list.querySelectorAll("[data-lineup-remove]");
    (left[Math.min(index, left.length - 1)] ?? page.empty.querySelector("a"))?.focus();
    return announce(`Removed. ${left.length} in your lineup.${trouble}`);
  }
  const action = event.target.closest("[data-lineup-action]")?.dataset.lineupAction;
  if (action === "clear") {
    page.cleared = readLineup();
    const trouble = saveLineup([]);
    page.output.querySelector("[data-lineup-action]")?.focus();
    announce(`Lineup cleared.${trouble}`);
  }
  if (action === "undo") {
    const trouble = saveLineup(page.cleared);
    page.cleared = [];
    page.output.querySelector("[data-lineup-action]")?.focus();
    announce(`Lineup restored.${trouble}`);
  }
}

function fail(page, error) {
  console.error(error);
  page.empty.hidden = true;
  page.output.replaceChildren(el(document, "p", { class: "notice notice-stop", role: "alert" }, LOAD_FAILED));
}

export async function initLineupPage(loadLib = () => import("../lib/finder.mjs")) {
  const host = globalThis.document?.querySelector("[data-lineup]");
  if (!host) return;
  const find = (name) => host.querySelector(`[data-lineup-${name}]`);
  const page = { empty: find("empty"), list: find("list"), options: find("options"), output: find("output"), root: document.body.dataset.root ?? "", cleared: [] };
  if (!page.empty || !page.list || !page.options || !page.output) return;
  page.output.replaceChildren(el(document, "p", { class: "muted" }, "Loading your lineup."));
  try {
    const lib = await loadLib();
    const repaint = () => {
      try {
        paint(page, lib);
      } catch (error) {
        fail(page, error);
      }
    };
    // Drop saved entries that can no longer be added, so the header count matches the list.
    const saved = readLineup();
    const kept = addableIds(saved, lib.byId);
    if (kept.length !== saved.length) saveLineup(kept);
    takeIdsFromAddress(lib.byId);
    onLineupChange(repaint);
    host.addEventListener("click", (event) => onClick(event, page));
    page.options.addEventListener("change", () => { repaint(); announce("Commands updated."); });
    page.options.addEventListener("submit", (event) => event.preventDefault());
    repaint();
  } catch (error) {
    fail(page, error);
  }
}
