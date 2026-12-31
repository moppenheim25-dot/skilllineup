// Turns installPlan()'s result into what the lineup page shows. Pure.
export const clean = (text) => String(text ?? "").replace(/\s*\u2014\s*/g, " - ").replace(/\u2013/g, "-");

const COMMENT = /\s+#\s+/;

// With no project chosen the reason stops at "does not fit ".
const wholeReason = (why) => why.replace(/does not fit\s*$/, "does not fit a web project. Choose React Native above if that is what you use.");

function splitAfterwards(lines) {
  const after = [];
  const reminders = [];
  for (const line of lines) {
    if (!line.startsWith("npx ")) {
      reminders.push(clean(line));
      continue;
    }
    const [command, note = ""] = line.split(COMMENT);
    after.push({ command, note: clean(note) });
  }
  return { after, reminders };
}

export function planView(plan) {
  const commands = plan.steps.flatMap((step) => step.commands);
  return {
    note: clean(plan.note),
    stackNote: clean(plan.stack_note),
    newProject: clean(plan.new_project),
    refused: (plan.refused ?? []).map((r) => ({ name: clean(r.name), why: wholeReason(clean(r.why)) })),
    ask: plan.ask_owner_first.map((a) => ({ name: clean(a.name), why: a.why.map(clean) })),
    warnings: Object.entries(plan.warnings).map(([name, lines]) => ({ name: clean(name), lines: lines.map(clean) })),
    steps: plan.steps.map((s) => ({ title: `Step ${s.step}: ${clean(s.entry)}`, note: clean(s.note), commands: [...s.commands] })),
    ...splitAfterwards(plan.afterwards),
    copyAll: commands.join("\n"),
    hasPlaceholders: commands.some((command) => /<[^<>]+>/.test(command)),
  };
}
