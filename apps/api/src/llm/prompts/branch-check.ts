import { BranchCheckResult } from "@hlia/shared";
import type { BranchCheckIn, PromptDef } from "../types";
import { GROUND_RULES, articleBlock } from "./shared";

/**
 * S4: layers 2 and 3 of the tree.
 * Which functions have to act, and which of their processes are affected?
 *
 * By default the unit is named, so every unit gets its own answer and a function's reason in the check tree
 * explains the verdict for that unit. With LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1 the unit is left out again:
 * every unit with the same functions and processes asks the same question and shares one stored answer (D55).
 * A reviewer's override stays part of the input, so that unit asks its own question in either mode.
 *
 * Ordered for provider prefix caching: the unit and functions come before the article. Within one unit the
 * function and process catalogue is shared by every article, so calls for different articles start with the
 * same block; only the article and its nature change from one call to the next.
 *
 * S4 is given no facts: a question asked here could not be answered by one. A gap in the process catalogue
 * is therefore stated in the function's reason, with low confidence, as a gap to raise with the function
 * owner (D30) — never as a "needs_info" verdict with an open question.
 */
const ROUTE = `You route one article of a regulation inside a company: which functions have to act on it, and which of their processes it affects. The result is a hand-off. Each responsible function will later check its procedures against the article in detail, so a function you leave out will not look at it, and a function you add without cause loses time.`;

const UNIT_NAMED = `You are given the article and the functions of one unit, each with the processes it owns. The unit is named: decide for this unit. Write each function's reason for that function alone: name the activity the article requires and the process or duty of this function that carries it, or, for a function left out, name what the article requires that this function does not do. Do not give several functions the same sentence. A reviewer reading this unit's check tree must be able to tell from the reason why this function was included or left out.`;

const UNIT_AGNOSTIC = `You are given the article and the functions of a unit, each with the processes it owns. The unit is not named: your answer is used for every unit of the company that has these functions, so decide from the article and the functions alone.`;

const FUNCTION_RULES = `For every function, exactly once:
- "responsible": the article requires something this function does, decides or documents. When the article clearly requires an activity from this function and none of its processes covers it, keep it "responsible" with confidence "low" and say in the reason that no process in the catalogue covers the activity: it is a gap to raise with the function owner, not a question.
- "not_responsible": it does not. Still give a one-sentence reason, so a reviewer can see why the function was left out.

Do not use "needs_info" and do not ask a question at this layer: this step is given no company facts, so a question raised here could not be answered by one. Decide every function from the article and the processes it owns.

confidence, for every function: "high" when the article names the activity this function carries out, or plainly has nothing to do with it; "medium" when you infer it from the function's processes; "low" when the duty could as well fall to another function or the catalogue leaves a gap.

lead: mark as lead the function that would coordinate the response to this article. At least one responsible function is lead. Other responsible functions contribute.

processes: for each responsible function, list the processes the article affects, chosen only from that function's own list, each with a one-sentence reason that names the requirement. List a process only when the article would change how the process is carried out or what it has to produce. An empty list is allowed for a contributing function.

Scope and definition articles carry no process duty of their own: the function that tracks regulations is lead, with its regulatory intelligence process, and the others are not responsible.

If <decided_by_reviewer> names functions, a person has already decided they are responsible. Keep them responsible and choose their processes.`;

const CLOSING = `At this step the ground rule on "needs_info" does not apply: you are given no company facts, so decide every function as "responsible" or "not_responsible". A missing process is stated in the reason with confidence "low", not asked as a question.`;

function defineBranchCheck(unitAgnostic: boolean): PromptDef<BranchCheckIn, BranchCheckResult> {
  return {
    task: "branch_check",
    // @6 is the unit-agnostic prompt, kept so the flag can re-enable it with its stored answers.
    // @8 names the unit and asks for a reason specific to each function.
    version: unitAgnostic ? "branch-check@6" : "branch-check@8",
    reuse: true,
    schema: BranchCheckResult,
    system: `${ROUTE}

${unitAgnostic ? UNIT_AGNOSTIC : UNIT_NAMED}

${FUNCTION_RULES}

${GROUND_RULES}

${CLOSING}`,
    user: (i) => {
      const belongsTo = i.unitKind === "group" ? "the group level of the company" : "a business unit";
      return `Regulation: ${i.regulation.title}
Company: ${i.company}
${unitAgnostic ? "" : `Unit: ${i.unitName}\n`}The functions belong to: ${belongsTo}

<functions>
${i.functions.map((f) => `<function id="${f.functionId}" name="${f.name}">
${f.processes.map((p) => `${p.processId}: ${p.name}${p.description ? " — " + p.description : ""}`).join("\n") || "(no processes in the catalogue)"}
</function>`).join("\n")}
</functions>

Nature of the article: ${i.nature}

${articleBlock(i.article)}
${i.forcedFunctionIds.length ? `\n<decided_by_reviewer>\n${i.forcedFunctionIds.join("\n")}\n</decided_by_reviewer>\n` : ""}
Decide for every function and choose the affected processes.`;
    },
  };
}

/** S4 for one named unit: each unit is asked separately, so its check tree carries its own explanations. */
export const branchCheck = defineBranchCheck(false);

/**
 * The former unit-agnostic S4, kept behind LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1. Leaving the unit out lets units
 * with the same functions and processes share one stored answer again.
 */
export const branchCheckUnitAgnostic = defineBranchCheck(true);
