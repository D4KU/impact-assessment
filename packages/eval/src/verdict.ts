/**
 * The two pure rules of the comparison with the reference Excel, apart from eval.ts so that they can be tested.
 * Nothing here opens the Excel.
 */

export type V = "A" | "NA" | "other";

/** Maps the Excel's wording to a verdict. Anything that is neither a clear yes nor a clear no is "other". */
export function referenceVerdict(raw: string): V {
  const t = raw.trim().toLowerCase();
  if (/^(n\/?a|na|no|not applicable|non[- ]applicable|not)\b/.test(t)) return "NA";
  if (/^(a|yes|applicable|partially|partly|in part)\b/.test(t)) return "A";
  return "other";
}

/** Deterministic split: about a third of the articles are for development, the rest are held out. */
export const isDev = (label: string) => [...label].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7) % 3 === 0;
