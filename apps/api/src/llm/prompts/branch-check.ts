import { BranchCheckResult } from "@hlia/shared";
import type { BranchCheckIn, PromptDef } from "../types";
import { GROUND_RULES, articleBlock, questionRules } from "./shared";

/**
 * S4: layers 2 and 3 of the tree, once per article and set of functions.
 * Which functions have to act, and which of their processes are affected?
 *
 * The prompt does not name the unit. Nothing about a unit enters this step, so every unit with the same
 * functions and processes asks the same question; the answer is stored under its input and reused (D55).
 * The article comes before the functions, so calls for one article share the start of their prompt.
 * For the same reason this step is not shown <known_questions>: they would differ from article to article and break the reuse.
 * Its questions are grouped by topic afterwards instead.
 */
export const branchCheck: PromptDef<BranchCheckIn, BranchCheckResult> = {
  task: "branch_check",
  version: "branch-check@4",
  reuse: true,
  schema: BranchCheckResult,
  system: `You route one article of a regulation inside a company: which functions have to act on it, and which of their processes it affects. The result is a hand-off. Each responsible function will later check its procedures against the article in detail, so a function you leave out will not look at it, and a function you add without cause loses time.

You are given the article and the functions of a unit, each with the processes it owns. The unit is not named: your answer is used for every unit of the company that has these functions, so decide from the article and the functions alone.

For every function, exactly once:
- "responsible": the article requires something this function does, decides or documents.
- "not_responsible": it does not. Still give a one-sentence reason, so a reviewer can see why the function was left out.
- "needs_info": the article clearly requires an activity, the function is the natural owner, but none of its processes covers it. Ask who owns that activity.

confidence, for every function: "high" when the article names the activity this function carries out, or plainly has nothing to do with it; "medium" when you infer it from the function's processes; "low" when the duty could as well fall to another function.

lead: mark as lead the function that would coordinate the response to this article. At least one responsible function is lead. Other responsible functions contribute.

processes: for each responsible function, list the processes the article affects, chosen only from that function's own list, each with a one-sentence reason that names the requirement. List a process only when the article would change how the process is carried out or what it has to produce. An empty list is allowed for a contributing function.

Scope and definition articles carry no process duty of their own: the function that tracks regulations is lead, with its regulatory intelligence process, and the others are not responsible.

If <decided_by_reviewer> names functions, a person has already decided they are responsible. Keep them responsible and choose their processes.

${questionRules({ known: false, step: "branch" })}

${GROUND_RULES}`,
  user: (i) => `Regulation: ${i.regulation.title}
Company: ${i.company}
The functions belong to: ${i.unitKind === "group" ? "the group level of the company" : "a business unit"}
Nature of the article: ${i.nature}

${articleBlock(i.article)}

<functions>
${i.functions.map((f) => `<function id="${f.functionId}" name="${f.name}">
${f.processes.map((p) => `${p.processId}: ${p.name}${p.description ? " — " + p.description : ""}`).join("\n") || "(no processes in the catalogue)"}
</function>`).join("\n")}
</functions>
${i.forcedFunctionIds.length ? `\n<decided_by_reviewer>\n${i.forcedFunctionIds.join("\n")}\n</decided_by_reviewer>\n` : ""}
Decide for every function and choose the affected processes.`,
};
