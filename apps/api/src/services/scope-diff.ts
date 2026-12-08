/**
 * Whether a change calls for deriving the regulation facts (S1) again, and what a re-derivation
 * actually changed. The two gates of lever 1 in docs/RECHECK-FINDINGS.md:
 *
 *   1. A company fact sends S1 back to the model only when it carries a tag S1's answer reads
 *      (scopeOutdated). A fact about one unit's processes cannot change how the company falls
 *      under the regulation, and asking anyway only rewords the facts every article check embeds.
 *   2. The statements the model returns are compared with the stored ones before any row is
 *      replaced (diffDerived): a statement that only words the same thing differently keeps its
 *      row and its id, so verdicts citing it stay valid and no verdict is marked stale with it.
 *
 * Without both, one answered question re-runs S1, a non-deterministic model rewords its facts, and
 * the rewording marks every verdict stale and changes every prompt — the re-check then re-asks all
 * 126 articles instead of the affected subset. No database access here: the decisions are pure so
 * they can be tested on their own (scope-diff.test.ts).
 */
import { tagFact } from "../llm/providers/mock-knowledge";

/**
 * The tags S1's derivation turns into a statement about scope or a category: it reads them from the
 * company facts in mock-steps/regulation-facts.ts. A fact carrying none of them cannot change S1's
 * answer, so it does not make the scope outdated. When S1's wording or the mock's keyword tables
 * change, this set changes with them.
 */
export const S1_TAGS: ReadonlySet<string> = new Set([
  "eu-established", "places-on-eu-market",
  "ai-in-product", "uses-ai-internally",
  "device-class", "manufacturer",
  "authorised-rep",
  "imports", "distributes", "not:imports", "not:distributes",
]);

/** What a person wrote or corrected stays; what the model derived last time is replaced. */
export const byPerson = (source: unknown) => {
  const s = source as { type?: string; editedBy?: string } | null;
  return s?.type !== "regulation" || !!s.editedBy;
};

type FactRow = { tags: string[]; source: unknown; updatedAt: Date };

/** A fact is worth re-deriving S1 for when it carries one of the tags S1's answer reads. */
export const touchesS1 = (fact: { tags: string[] }) => fact.tags.some((t) => S1_TAGS.has(t));

/**
 * The scope is out of date when something S1 reads changed since it was derived: a company fact it
 * can turn into a statement about scope or a category was added or changed, or a person wrote or
 * corrected one of the statements S1 derived. A company fact with none of these tags leaves the
 * scope alone — the next run re-reads the articles with the facts exactly as they are.
 *
 * A new fact counts only by its tags, but an edited one always counts: a person correcting a fact
 * can take the tags S1 reads off it, and the old wording is gone either way.
 */
export function scopeOutdated(checkAt: Date, general: FactRow[], regulationFacts: FactRow[]): boolean {
  const since = (f: FactRow) => f.updatedAt > checkAt;
  const edited = (f: FactRow) => !!(f.source as { editedBy?: string } | null)?.editedBy;
  const changed = (f: FactRow) => since(f) && (touchesS1(f) || edited(f));
  return general.some(changed)
    || regulationFacts.some((f) => byPerson(f.source) && since(f));
}

type Wanted = { statement: string; articleRef: string; basedOnFactIds: string[] };
type Stored = { id: string; statement: string; articleRef: string };

/**
 * What a statement asserts, without its wording: the classification its own words carry (tagFact),
 * the article it rests on and the units it names. null when nothing recognises the statement: two
 * statements with no recognisable classification could say anything, so only exact wording matches.
 */
const fingerprint = (statement: string, articleRef: string, unitNames: string[]) => {
  const tags = tagFact(statement, true);
  if (!tags.length) return null;
  const units = unitNames.filter((name) => statement.includes(name)).sort();
  return `${articleRef} ${[...tags].sort().join(",")} ${units.join(",")}`;
};

/**
 * Compare the statements before replacing the rows. A statement that comes out the same keeps its
 * row and its id, and so does one the model only words differently: prompts and verdicts rest on
 * the classification a statement carries, the article that defines it and the units it names, not
 * on its wording. Only a statement that says something new is written, and only one that is no
 * longer said at all is deleted. Asking a non-deterministic model again therefore does not reword
 * the facts every article check embeds, and does not mark every verdict stale with them.
 *
 * Returns the ids to delete and the statements to write.
 */
export function diffDerived(wanted: Wanted[], derived: Stored[], kept: { statement: string }[], unitNames: string[]) {
  const fresh: Wanted[] = [];
  const matched = new Set<string>();
  const pool = derived.map((d) => ({ ...d, fp: fingerprint(d.statement, d.articleRef, unitNames) }));
  const seen = new Set<string>();
  for (const w of wanted) {
    const statement = w.statement.trim();
    // one row per statement, and a person's wording is never restated as a model-derived one
    if (seen.has(statement) || kept.some((k) => k.statement === statement)) continue;
    seen.add(statement);
    const fp = fingerprint(statement, w.articleRef, unitNames);
    const hit = pool.find((p) => !matched.has(p.id) && (p.statement === statement || (fp !== null && p.fp === fp)));
    if (hit) matched.add(hit.id);
    else fresh.push({ ...w, statement });
  }
  return { gone: derived.filter((d) => !matched.has(d.id)).map((d) => d.id), fresh };
}
