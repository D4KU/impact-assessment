/**
 * The "Answers to open questions" document read back without a model.
 *
 * That document is the app's own export: one bullet per answered question, under a heading per unit,
 *
 *   ## Image Guided Therapy Systems
 *   - Does the unit deploy high-risk AI systems in its internal operations? Answer: Yes.
 *
 * Read by a model, a bullet can be reworded, filed under another unit, or dropped as "a conclusion about a regulation".
 * Read here, every bullet becomes one answer, exactly as written, or the whole import fails and says which line is wrong.
 */

export type AnswerItem = { question: string; answer: string; section: string; line: number };

const MARK = " Answer: ";

/** Whether a document is such an export: it says so in its title. */
export const isAnswerDocument = (text: string) => /^#\s+answers to open questions\s*$/im.test(text);

const short = (s: string) => (s.length > 70 ? `${s.slice(0, 67)}...` : s);

/** Every bullet with an "Answer:" in it, and a message for every bullet that cannot be read. */
export function parseAnswerDocument(text: string): { items: AnswerItem[]; problems: string[] } {
  const items: AnswerItem[] = [];
  const problems: string[] = [];
  let section = "";
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const t = raw.trim();
    const heading = /^##\s+(.+)$/.exec(t); // "## Unit", not "### Facts: Unit"
    if (heading) { section = heading[1].trim(); return; }
    const bullet = /^[-*]\s+(.+)$/.exec(t);
    if (!bullet) return;
    const body = bullet[1];
    const at = body.lastIndexOf(MARK);
    if (at < 0) { problems.push(`Line ${line}: no "Answer:" in "${short(body)}".`); return; }
    const question = body.slice(0, at).trim();
    let answer = body.slice(at + MARK.length).trim();
    // an older export repeated the question in front of the answer
    if (question && answer.startsWith(question)) answer = answer.slice(question.length).trim();
    answer = answer.replace(/\.+$/, "").trim();
    if (!question || !answer) { problems.push(`Line ${line}: the question or the answer is empty in "${short(body)}".`); return; }
    if (!section) { problems.push(`Line ${line}: this answer stands above the first "## " heading, so it names no unit.`); return; }
    items.push({ question, answer, section, line });
  });
  return { items, problems };
}
