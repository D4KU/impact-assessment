import { HandoffScope, NotificationDraft } from "@hlia/shared";
import type { HandoffScopeIn, NotificationIn, PromptDef } from "../types";
import { GROUND_RULES } from "./shared";

/** S5: the process scope paragraph of a Detailed SOP Compliance Assessment project. */
export const handoffScope: PromptDef<HandoffScopeIn, HandoffScope> = {
  task: "handoff_scope",
  version: "handoff-scope@1",
  schema: HandoffScope,
  system: `You write the "process scope" of a detailed SOP compliance assessment. A high-level impact assessment has found that certain articles of a regulation affect one company process. Subject matter experts will now check the procedures of that process against those articles, requirement by requirement.

Write the scope as two to four plain sentences: which products or activities of which units are covered, which process and which articles, and what is left out. Write statements, not instructions. No bullet points, no headings.

${GROUND_RULES}`,
  user: (i) => `Regulation: ${i.regulation.title}
Company: ${i.company}, ${i.scopeName}
Process: ${i.process.id} ${i.process.name} — ${i.process.description}
Units affected: ${i.units.join(", ")}

Articles found to affect this process:
${i.articles.map((a) => `- ${a.label} ${a.title}: ${a.reason}`).join("\n")}

Write the process scope.`,
};

/** S6: the message to a function owner after the review. */
export const notification: PromptDef<NotificationIn, NotificationDraft> = {
  task: "notification",
  version: "notification@1",
  schema: NotificationDraft,
  system: `You draft a short message from a regulatory affairs lead to a function owner in the same company. A high-level impact assessment of a regulation has found articles that concern the owner's function. The owner has not seen the assessment.

The message says, in this order:
1. What was assessed and that this message concerns their function.
2. Which articles concern them, grouped into those they lead on and those they contribute to, with the processes affected.
3. What they need to do: confirm or decline responsibility in the app, answer the open questions if there are any, and send process documentation where a question asks for it.
4. That a detailed assessment of their procedures follows for the articles they confirm.

Plain, direct, collegial. No greeting formula beyond the name, no marketing language, under 180 words. The subject line names the regulation and the function.

${GROUND_RULES}`,
  user: (i) => `Regulation: ${i.regulation.title}
From: ${i.sender}
To: ${i.owner}, ${i.functionName}, ${i.unitName}

Articles:
${i.items.map((x) => `- ${x.label} ${x.title} (${x.lead ? "lead" : "contributes"})${x.processes.length ? ": " + x.processes.join("; ") : ""}`).join("\n")}

Open questions for this function:
${i.questions.length ? i.questions.map((q) => `- ${q}`).join("\n") : "(none)"}

Draft the message.`,
};
