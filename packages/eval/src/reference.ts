/**
 * The only code in the repository that opens the customer's example Excel.
 * The file is a held-out reference (spec section 8): it sits in eval/reference, is excluded from every Docker
 * build context, and nothing under apps/ or data/ reads it.
 */
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export const REFERENCE_DIR = join(REPO_ROOT, "eval/reference");

const cellText = (v: unknown): string => {
  if (v == null) return "";
  if (typeof v === "object") {
    const o = v as any;
    if (Array.isArray(o.richText)) return o.richText.map((r: any) => r.text).join("");
    if (o.text != null) return String(o.text);
    if (o.result != null) return String(o.result);
    return "";
  }
  return String(v);
};

export type ReferenceRow = { label: string; verdictRaw: string; rationale: string; functions: string; processes: string };

/** "Article 10", "Art. 10 - …" and "ANNEX IV" all become the label the app uses. */
export function normaliseLabel(text: string): string | null {
  const art = text.match(/\bart(?:icle|\.)?\s*(\d+)/i);
  if (art) return `Article ${art[1]}`;
  const annex = text.match(/\bannex\s+([ivxlc]+)\b/i);
  if (annex) return `Annex ${annex[1].toUpperCase()}`;
  return null;
}

export async function loadReference(): Promise<ReferenceRow[]> {
  const file = readdirSync(REFERENCE_DIR).find((f) => f.endsWith(".xlsx"));
  if (!file) throw new Error(`No .xlsx found in ${REFERENCE_DIR}`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(join(REFERENCE_DIR, file));
  const ws = wb.worksheets[0];
  const rows: ReferenceRow[] = [];
  ws.eachRow((row, n) => {
    if (n <= 3) return; // three header rows
    const col = (i: number) => cellText(row.getCell(i).value).trim();
    const label = normaliseLabel(col(1));
    const verdictRaw = col(3) || col(4);
    if (!label || !verdictRaw) return; // chapter and section rows carry no verdict
    rows.push({ label, verdictRaw, rationale: col(5), functions: col(6), processes: col(7) });
  });
  return rows;
}
