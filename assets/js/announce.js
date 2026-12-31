// Says a short message to screen readers through the page's live region.
const DELAY_MS = 30;

export function announce(message, doc = document) {
  const region = doc.querySelector("[data-announce]");
  if (!region) return;
  region.textContent = ""; // so the same message twice is read twice
  setTimeout(() => { region.textContent = message; }, DELAY_MS);
}
