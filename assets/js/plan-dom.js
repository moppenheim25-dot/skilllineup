// Builds the lineup page's output from a planView(). Text nodes only.
import { el } from "./dom.js";

export const commandNode = (doc, id, commands, label, buttonText = "Copy") => el(doc, "div", { class: "cmd" },
  el(doc, "pre", { tabindex: "0", role: "region", "aria-label": label }, el(doc, "code", { id }, commands.join("\n"))),
  el(doc, "button", { type: "button", class: "copy", "data-copy": id, "aria-label": `${buttonText}: ${label}` }, buttonText));

const list = (doc, items) => el(doc, "ul", {}, items.map((item) => el(doc, "li", {}, item)));

const notice = (doc, kind, title, items) => items.length
  ? el(doc, "div", { class: `notice ${kind}` }, el(doc, "h2", {}, title), list(doc, items))
  : null;

const beforeYouRun = (doc, view) => [
  notice(doc, "notice-stop", "Left out of the commands", view.refused.map((r) => `${r.name}: ${r.why}`)),
  notice(doc, "notice-ask", "Ask the owner of the project first", view.ask.map((a) => `${a.name}: ${a.why.join("; ")}`)),
  notice(doc, "notice-warn", "Warnings", view.warnings.map((w) => [el(doc, "strong", {}, w.name), list(doc, w.lines)])),
];

const step = (doc, s, index) => el(doc, "section", { class: "step" },
  el(doc, "h3", {}, s.title),
  s.note && el(doc, "p", { class: "muted" }, s.note),
  commandNode(doc, `plan-step-${index + 1}`, s.commands, s.title));

function copyAllSection(doc, view) {
  const caution = view.ask.length
    ? `This includes commands for items that need a yes first: ${view.ask.map((a) => a.name).join(", ")}. Ask before you run them.`
    : "";
  return el(doc, "section", { class: "section" },
    el(doc, "h2", {}, "All commands"),
    el(doc, "p", {}, "Paste one line at a time and stop at the first one that fails."),
    view.hasPlaceholders && el(doc, "p", {}, "Replace anything written like <this> with your own value first."),
    caution && el(doc, "p", { class: "notice notice-ask" }, caution),
    commandNode(doc, "plan-all", view.copyAll.split("\n"), "All commands", "Copy all commands"));
}

const afterSection = (doc, view) => el(doc, "section", { class: "section" },
  el(doc, "h2", {}, "Afterwards"),
  list(doc, view.reminders),
  view.after.map((a, i) => el(doc, "section", { class: "step" },
    a.note && el(doc, "p", { class: "muted" }, a.note),
    commandNode(doc, `plan-after-${i + 1}`, [a.command], a.note || "Afterwards"))));

export function planNodes(doc, view) {
  const intro = [view.note, view.stackNote].filter(Boolean).map((text) => el(doc, "p", { class: "muted" }, text));
  const body = view.steps.length ? [
    view.newProject && el(doc, "p", { class: "notice" }, view.newProject),
    el(doc, "section", { class: "section" }, el(doc, "h2", {}, "Steps"), view.steps.map((s, i) => step(doc, s, i))),
    copyAllSection(doc, view),
    afterSection(doc, view),
  ] : [el(doc, "p", { class: "notice notice-stop" }, "Nothing in your lineup can be installed with these settings, so there are no commands.")];
  return [...intro, ...beforeYouRun(doc, view), ...body].filter(Boolean);
}
