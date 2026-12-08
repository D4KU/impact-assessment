/**
 * What the code guarantees about the open questions a model returns, whatever the model does.
 * The prompts ask for these things (llm/prompts/shared.ts, questionRules); a model follows them most of the time,
 * and these functions make the rest deterministic.
 */
import { sameFunction, slug, type OpenQuestion } from "@hlia/shared";

/** The most questions one result may carry: the company check, one unit, and the whole function check. The scope step asks about several roles, so its cap only stops a runaway answer. */
export const MAX_QUESTIONS = { company: 1, unit: 1, branch: 2, scope: 20 } as const;

/** Words that say nothing about which fact a topic is about. */
const STOP = new Set(["in", "of", "the", "a", "an", "and", "or", "to", "for", "by", "is", "are", "any", "has", "have", "does", "do"]);

const tokens = (topic: string) => new Set(topic.split("-").filter((t) => t.length > 1 && !STOP.has(t)));

/**
 * Two topics name the same fact when one contains all the words of the other ("prohibited-practices" and
 * "article-5-prohibited-practices"), or when more than half of their words are shared.
 * A single shared word is not enough, so "ai-in-product" and "ai-in-service" stay apart.
 */
function similar(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const common = [...a].filter((t) => b.has(t)).length;
  if (!common) return 0;
  const smaller = Math.min(a.size, b.size);
  if (smaller >= 2 && common === smaller) return 1;
  return common / (a.size + b.size - common);
}

/**
 * The topic a model gave, as the topic already in use for the same fact if there is one.
 * Exact slug first; otherwise the most similar topic of at least half the words shared. Ties go to the topic that
 * sorts first, so the same input always gives the same answer, in whatever order the articles were checked.
 */
export function canonicalTopic(raw: string | null | undefined, vocabulary: readonly string[]): string {
  const topic = slug(raw ?? "");
  if (!topic) return "";
  if (vocabulary.includes(topic)) return topic;
  const mine = tokens(topic);
  let best = "", bestScore = 0;
  for (const known of [...vocabulary].sort()) {
    const score = similar(mine, tokens(known));
    if (score > bestScore) { best = known; bestScore = score; }
  }
  return bestScore >= 0.5 ? best : topic;
}

/**
 * The questions of one result, as they may be stored:
 *  - none when the verdict is not "needs_info" (a question nobody has to answer is noise); pass no state to skip this;
 *  - topics folded into the ones already in use;
 *  - one question per topic, the first wording kept;
 *  - at most `max`.
 */
export function cleanQuestions(
  questions: readonly OpenQuestion[] | undefined,
  opts: { state?: string; max: number; vocabulary: readonly string[] },
): OpenQuestion[] {
  if (opts.state !== undefined && opts.state !== "needs_info") return [];
  const out: OpenQuestion[] = [];
  const seen = new Set<string>();
  for (const q of questions ?? []) {
    const topic = canonicalTopic(q.topic, opts.vocabulary);
    const key = topic || q.question.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...q, topic });
    if (out.length >= opts.max) break;
  }
  return out;
}

/**
 * The questions of a branch check that belong to one function. The model sees the function's display
 * name and the id it was given ("ra", or "ra-2" for a second function of that kind), and may answer with
 * either, with the stable key, or with a slug. Match all of them, so a question is never lost.
 */
export function questionsForFunction(
  questions: readonly OpenQuestion[],
  fn: { name: string; ref: string },
): OpenQuestion[] {
  return questions.filter((q) => q.askFunction != null && (sameFunction(q.askFunction, fn.name) || sameFunction(q.askFunction, fn.ref)));
}

/** The topics of the answers already given, from the facts that carry the question they answer. */
export function answeredTopics(facts: ReadonlyArray<{ source: unknown }>): string[] {
  const out = new Set<string>();
  for (const f of facts) {
    const src = f.source as { type?: string; topic?: string } | null;
    if (src?.type === "answer" && src.topic) out.add(slug(src.topic));
  }
  return [...out];
}
