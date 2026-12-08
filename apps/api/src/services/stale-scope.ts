/**
 * Which stored verdicts a new, changed or removed fact makes stale. Lever 3 in docs/RECHECK-FINDINGS.md.
 *
 * A verdict is stale when an input of the step that wrote it changed. Which rows read which facts is
 * fixed by what services/assess.ts hands to each step:
 *
 *   key "company"   S2  the company-level facts (unitId null) and the regulation facts
 *   key "u:<unit>"  S3  that unit's own facts (the group node also reads the company-level ones,
 *                       Ctx.factsOf in services/context.ts) and the regulation facts
 *   key "f:" "p:"   S4  the functions and processes of a unit: no facts at all
 *
 * Marking every verdict stale for a company-level fact (the blanket this replaces) flagged rows whose
 * prompts did not change: the business-unit rows and every function and process row. Those rows are
 * the whole of S4 and most of S3, the steps whose stored answers a re-check can give again (D55). A
 * fact that only reaches S2 and the group node should say so.
 *
 * What this does NOT narrow is the set of articles. Every article has a company row and S2 embeds
 * every company-level fact, so a company-level fact still sends every article back through S2. That
 * is true of the prompts, not a looseness of the marking: only citation tracking (lever 4) can tell
 * an article whose verdict does not rest on a fact from one that does.
 *
 * No database access here, so the rule can be tested on its own (stale-scope.test.ts).
 *
 * The claims above are pinned by llm/prompts/fact-readers.test.ts, which renders each step's prompt with a
 * sentinel fact. When a step starts or stops reading facts, that test fails: update staleWhere first.
 */

/** The rows to mark: all of a regulation's, or those with one of these keys, across every regulation. */
export type StaleWhere = { regulationId: string } | { key: string } | { key: { in: string[] } };

export type FactRef = { unitId: string | null; regulationId?: string | null };

/**
 * `groupId` is the id of the group-functions node of the organisation, or null when there is none:
 * its row reads the company-level facts as well as its own (Ctx.factsOf).
 *
 * Never returns an empty condition: an empty `where` is how the blanket marked every row of every regulation.
 */
export function staleWhere(fact: FactRef, groupId: string | null): StaleWhere {
  // how the company falls under one regulation (S1): written into the S2 and S3 prompts of that regulation
  // only. Unchanged on purpose: narrowing it to the company and unit layers is a separate step.
  if (fact.regulationId) return { regulationId: fact.regulationId };
  // a company-level fact: S2 of every article, and S3's group node. General facts are loaded for every
  // regulation, so no regulation is left out.
  if (fact.unitId === null) return { key: { in: groupId ? ["company", `u:${groupId}`] : ["company"] } };
  // a fact about one unit (the group node included): the S3 row of that unit
  return { key: `u:${fact.unitId}` };
}
