/** S4: function and process check. Which functions, and which of their processes, does the article fall to? */
import type { BranchCheckResult, OpenQuestion } from "@hlia/shared";
import type { BranchCheckIn } from "../../types";
import { countAll } from "../mock-knowledge";
import { topicHits } from "./shared";

export function branchCheck(i: BranchCheckIn): BranchCheckResult {
  const hits = topicHits(i.article.title, i.article.text);
  const forced = new Set(i.forcedFunctionIds);
  const openQuestions: OpenQuestion[] = [];

  const scored = i.functions.map((f) => {
    const mine = hits.filter((h) => h.topic.functions.includes(f.key));
    return { f, mine, score: mine.reduce((s, h) => s + h.n, 0) };
  });
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const top = ranked[0]?.score ?? 0;
  const tracker = i.functions.find((f) => f.key === "ra") ?? i.functions.find((f) => f.key === "legal") ?? i.functions[0];
  const contextOnly = i.nature === "scope_or_definition" || top === 0;
  const responsibleIds = new Set<string>(
    contextOnly ? (tracker ? [tracker.functionId] : [])
      : ranked.filter((s) => s.score >= 2 || s.score === top).slice(0, 3).filter((s) => s.score > 0).map((s) => s.f.functionId));
  for (const id of forced) responsibleIds.add(id);
  const leadId = contextOnly ? tracker?.functionId : ranked[0]?.f.functionId;

  const functions: BranchCheckResult["functions"] = scored.map(({ f, mine }) => {
    if (!responsibleIds.has(f.functionId)) {
      return { functionId: f.functionId, state: "not_responsible" as const, lead: false, processes: [],
        confidence: mine.length ? "medium" as const : "high" as const,
        reason: `No requirement of this article falls to ${f.name}.` };
    }
    const isLead = f.functionId === leadId;
    const words = contextOnly ? ["regulatory strategy", "new and changed regulations", "policy"] : mine.flatMap((h) => h.topic.process);
    const picked = f.processes
      .map((p) => ({ p, n: words.reduce((s, w) => s + countAll(`${p.name} ${p.description}`, w), 0) }))
      .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3);
    const topicNames = mine.slice(0, 2).map((h) => h.topic.label).join(" and ");
    if (!picked.length && (isLead || forced.has(f.functionId)) && !contextOnly) {
      // a gap in the process catalogue is reported in the reason; it is not a question a company fact could answer
      return { functionId: f.functionId, state: "responsible" as const, lead: isLead, processes: [], confidence: "low" as const,
        reason: `The article requires ${topicNames || "an activity"} from ${f.name}. No process in the catalogue covers it: a gap to raise with the function owner.` };
    }
    return {
      functionId: f.functionId, state: "responsible" as const, lead: isLead,
      // a scope article goes to whoever tracks regulations; a topic named several times is a clear hit; one mention is an inference
      confidence: contextOnly ? (i.nature === "scope_or_definition" ? "high" as const : "low" as const)
        : mine.reduce((s, h) => s + h.n, 0) >= 3 ? "high" as const : "medium" as const,
      reason: contextOnly
        ? (i.nature === "scope_or_definition" ? `Tracks the regulation so its scope and terms are available to ${f.name}.` : `No specific process topic was recognised; ${f.name} coordinates the assessment of this article.`)
        : forced.has(f.functionId) && !mine.length ? `${f.name} was set as responsible by a reviewer.`
          : `The article sets requirements on ${topicNames || "an activity"} that fall to ${f.name}${picked.length ? ` through ${picked.map((x) => x.p.name).join(" and ")}` : ""}.`,
      processes: picked.map((x) => ({ processId: x.p.processId, reason: contextOnly ? `Where ${f.name} takes in new regulatory requirements.` : `Covers ${topicNames} for ${f.name}.` })),
    };
  });
  return { functions, openQuestions };
}
