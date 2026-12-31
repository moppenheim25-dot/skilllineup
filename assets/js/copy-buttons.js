// Every [data-copy="ID"] button copies the text of #ID, now or later.
import { copyText } from "./copy.js";
import { announce } from "./announce.js";

const FEEDBACK_MS = 2000;
const FAILED = "Copy did not work. The text is selected: press Control C, or Command C on a Mac.";

function selectText(node) {
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
}

async function onClick(event) {
  const button = event.target.closest?.("[data-copy]");
  if (!button) return;
  const source = document.getElementById(button.dataset.copy);
  if (!source) return announce("There is nothing to copy.");
  const copied = await copyText(source.textContent, { clipboard: navigator.clipboard, doc: document });
  button.focus();
  if (!copied) {
    selectText(source);
    return announce(FAILED);
  }
  button.dataset.label ??= button.textContent;
  button.textContent = "Copied";
  announce("Copied to the clipboard.");
  setTimeout(() => { button.textContent = button.dataset.label; }, FEEDBACK_MS);
}

export function initCopy() {
  for (const button of document.querySelectorAll("[data-copy]")) button.hidden = false;
  document.addEventListener("click", onClick);
}
