// One shared lineup for the whole page; tells listeners when it changes.
import { createStore, LINEUP_KEY } from "./store.js";

const store = createStore(() => window.localStorage);
const listeners = new Set();
const NOT_SAVED = " Your browser would not save it, so it lasts only while this page is open.";

export const readLineup = () => store.read();
export const onLineupChange = (listener) => listeners.add(listener);
const notify = () => listeners.forEach((listener) => listener(store.read()));

// Returns a sentence to add to the announcement when saving failed.
export function saveLineup(ids) {
  const saved = store.write(ids);
  notify();
  return saved ? "" : NOT_SAVED;
}

export function watchOtherTabs() {
  window.addEventListener("storage", (event) => { if (event.key === LINEUP_KEY || event.key === null) notify(); });
  window.addEventListener("pageshow", notify); // coming back with the back button
}
