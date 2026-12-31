// "Add to lineup" buttons, "add this pack" buttons and the count in the header.
import { addIds, parseIds, toggleId } from "./store.js";
import { announce } from "./announce.js";
import { onLineupChange, readLineup, saveLineup } from "./lineup-state.js";

const countSentence = (n) => `${n} in your lineup.`;
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function paintAdd(button, ids) {
  button.hidden = false;
  button.dataset.label ??= button.textContent;
  const added = ids.includes(Number(button.dataset.add));
  const text = added ? "In lineup" : button.dataset.label;
  button.setAttribute("aria-pressed", String(added));
  setText(button, text);
  if (button.dataset.name) button.setAttribute("aria-label", `${text}: ${button.dataset.name}`);
}

function paintPack(button, ids) {
  button.hidden = false;
  button.dataset.label ??= button.textContent;
  const all = parseIds(button.dataset.addMany).every((id) => ids.includes(id));
  setText(button, all ? "Pack is in your lineup" : button.dataset.label);
  button.setAttribute("aria-disabled", String(all));
}

function paint(ids) {
  for (const button of document.querySelectorAll("[data-add]")) paintAdd(button, ids);
  for (const button of document.querySelectorAll("[data-add-many]")) paintPack(button, ids);
  for (const count of document.querySelectorAll("[data-lineup-count]")) setText(count, ids.length ? String(ids.length) : "");
}

function onClick(event) {
  const one = event.target.closest?.("[data-add]");
  if (one) {
    const [id] = parseIds(one.dataset.add);
    if (!id) return;
    const next = toggleId(readLineup(), id);
    const trouble = saveLineup(next);
    const verb = next.includes(id) ? "Added" : "Removed";
    return announce(`${verb} ${one.dataset.name ?? "entry"}. ${countSentence(next.length)}${trouble}`);
  }
  const many = event.target.closest?.("[data-add-many]");
  if (!many || many.getAttribute("aria-disabled") === "true") return;
  const next = addIds(readLineup(), parseIds(many.dataset.addMany));
  const trouble = saveLineup(next);
  announce(`Pack added. ${countSentence(next.length)}${trouble}`);
}

export function initButtons() {
  onLineupChange(paint);
  paint(readLineup());
  document.addEventListener("click", onClick);
}
