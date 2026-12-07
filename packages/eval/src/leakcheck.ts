/**
 * Leak check: does anything from the reference Excel appear in what the assessment is built from?
 *
 * 1. Rationale wording. Every run of six consecutive words from the Excel's rationale column is looked for in
 *    the prompts, the mock provider, the shared schemas, the demo documents and the demo company structure.
 *    Runs that also occur in the regulation itself are ignored: that wording is the law's, not the Excel's.
 *    Any other hit fails the check.
 * 2. Function and process labels. Multi-word labels from the Excel's last two columns are looked for in the
 *    same places and reported. Names every medtech company uses ("Regulatory Affairs") can coincide, so these
 *    are listed for a person to judge, and only fail the check with --strict.
 *
 * The script prints counts and the matching text found in the repository's own files. It never prints Excel
 * content that did not match.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { loadReference, REPO_ROOT } from "./reference";

const SCAN = ["apps/api/src", "packages/shared/src", "data/demo-docs", "data/demo-structure", "apps/web/src"];
const REGULATIONS = "data/regulations";
const strict = process.argv.includes("--strict");

const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
const norm = (t: string) => words(t).join(" ");
function shingles(text: string, n = 6): Set<string> {
  const w = words(text), out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}
function files(dir: string): string[] {
  const abs = join(REPO_ROOT, dir);
  return readdirSync(abs).flatMap((f) => {
    const p = join(abs, f);
    return statSync(p).isDirectory() ? files(relative(REPO_ROOT, p)) : /\.(ts|tsx|md|json)$/.test(f) ? [p] : [];
  });
}

const rows = await loadReference();
const regulationText = norm(files(REGULATIONS).filter((f) => f.endsWith(".json")).map((f) => readFileSync(f, "utf8")).join(" "));

const rationale = new Set<string>();
for (const r of rows) for (const s of shingles(r.rationale)) if (!regulationText.includes(s)) rationale.add(s);
const labels = new Set<string>();
for (const r of rows) for (const cell of [r.functions, r.processes]) {
  for (const part of cell.split(/[\n;,/]+/)) {
    const l = norm(part.replace(/^[\d.\s-]+/, ""));
    if (l.split(" ").length >= 2 && l.length >= 8) labels.add(l);
  }
}

let wordingHits = 0, labelHits = 0;
for (const f of SCAN.flatMap(files)) {
  const text = norm(readFileSync(f, "utf8"));
  const found = [...shingles(text)].filter((s) => rationale.has(s));
  const foundLabels = [...labels].filter((l) => text.includes(l));
  if (found.length) { wordingHits += found.length; console.log(`WORDING  ${relative(REPO_ROOT, f)}: ${found.slice(0, 3).map((s) => `"${s}"`).join(", ")}${found.length > 3 ? ` and ${found.length - 3} more` : ""}`); }
  if (foundLabels.length) { labelHits += foundLabels.length; console.log(`LABEL    ${relative(REPO_ROOT, f)}: ${foundLabels.map((s) => `"${s}"`).join(", ")}`); }
}

console.log(`\nReference rows read: ${rows.length}. Six-word runs checked: ${rationale.size}. Labels checked: ${labels.size}.`);
console.log(`Rationale wording found in the repository: ${wordingHits}`);
console.log(`Function or process labels found in the repository: ${labelHits}${labelHits && !strict ? " (listed above for review; fails only with --strict)" : ""}`);
if (wordingHits || (strict && labelHits)) { console.error("\nLEAK CHECK FAILED"); process.exit(1); }
console.log("\nLeak check passed.");
