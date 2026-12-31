// Entry point. Each part starts on its own, so one failure does not stop the rest.
import { initButtons } from "./buttons.js";
import { initCopy } from "./copy-buttons.js";
import { initJobs } from "./jobs.js";
import { initLibrary } from "./library.js";
import { watchOtherTabs } from "./lineup-state.js";
import { initLineupPage } from "./lineup-page.js";

for (const start of [initCopy, initButtons, initLibrary, initJobs, initLineupPage, watchOtherTabs]) {
  try {
    const result = start();
    result?.catch?.((error) => console.error(error));
  } catch (error) {
    console.error(error);
  }
}
