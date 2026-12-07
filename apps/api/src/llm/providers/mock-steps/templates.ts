/** S5 and S6: the text steps are templates in the mock. */
import type { HandoffScope, NotificationDraft } from "@hlia/shared";
import type { HandoffScopeIn, NotificationIn } from "../../types";

export function handoffScope(i: HandoffScopeIn): HandoffScope {
  const arts = i.articles.map((a) => a.label).join(", ");
  return {
    processScope: `Covers process ${i.process.id} ${i.process.name} as carried out in ${i.units.join(", ")} (${i.company}, ${i.scopeName}). ` +
      `The procedures of this process are checked against ${arts} of the ${i.regulation.shortTitle}, which the high-level impact assessment found to affect it. ` +
      `Other articles and other processes are out of scope of this project.`,
  };
}

export function notification(i: NotificationIn): NotificationDraft {
  const lead = i.items.filter((x) => x.lead), contrib = i.items.filter((x) => !x.lead);
  const list = (xs: typeof i.items) => xs.map((x) => `  - ${x.label} ${x.title}${x.processes.length ? ` (${x.processes.join("; ")})` : ""}`).join("\n");
  return {
    subject: `${i.regulation.shortTitle}: articles that concern ${i.functionName}, ${i.unitName}`,
    body: [
      `${i.owner},`,
      `we have completed the high-level impact assessment of the ${i.regulation.shortTitle}. ${i.items.length} article${i.items.length === 1 ? "" : "s"} concern${i.items.length === 1 ? "s" : ""} ${i.functionName} in ${i.unitName}.`,
      lead.length ? `You lead on:\n${list(lead)}` : "",
      contrib.length ? `You contribute to:\n${list(contrib)}` : "",
      i.questions.length ? `Open questions for you:\n${i.questions.map((q) => `  - ${q}`).join("\n")}` : "",
      `Please open the assessment, confirm or decline responsibility for each article${i.questions.length ? ", and answer the questions. Where a question asks for a process, send its documentation" : ""}. A detailed assessment of your procedures follows for the articles you confirm.`,
      i.sender,
    ].filter(Boolean).join("\n\n"),
  };
}
