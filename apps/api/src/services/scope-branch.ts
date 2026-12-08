/**
 * Scope and definition articles impose no operational duty of their own. S4's prompt already says the
 * function that tracks regulations is the only responsible one; the rest are not responsible.
 *
 * Those non-applicable functions must not be sent to the model: their verdict is the same every time and
 * costs a share of the prompt for no new information. Only the tracker and functions a reviewer has forced
 * are asked; every other function gets SCOPE_NON_RESPONSIBLE_REASON in services/assess.ts.
 */

export const SCOPE_NON_RESPONSIBLE_REASON =
  "This is a scope and definition article that does not impose immediate operational requirements on this function's processes.";

type BranchFunction = { id: string; key: string };

/**
 * Splits the functions of one unit for a scope or definition article. `forcedIds` are the functions a
 * reviewer has decided are responsible; they stay in the model call so their processes can still be chosen.
 */
export function splitScopeBranch<T extends BranchFunction>(
  functions: readonly T[],
  forcedIds: ReadonlySet<string>,
): { model: T[]; notResponsible: T[] } {
  const tracker = functions.find((f) => f.key === "ra") ?? functions.find((f) => f.key === "legal");
  const keep = new Set(forcedIds);
  if (tracker) keep.add(tracker.id);
  return {
    model: functions.filter((f) => keep.has(f.id)),
    notResponsible: functions.filter((f) => !keep.has(f.id)),
  };
}
