/**
 * Excel export. Sheet 1 keeps the layout of the customer's manual file (seven columns, chapter and section rows),
 * so it can replace that file. The other sheets add what the manual file lacks.
 * Only the layout is taken from the customer's template; every value comes from this assessment.
 */
import ExcelJS from "exceljs";
import { prisma } from "@hlia/db";
import { factText, loadContext } from "./context";
import { openQuestions } from "./review";
import { buildTree, letterOf, rowsByArticle, walk } from "./tree";

const VERDICT: Record<string, string> = { A: "Applicable", NA: "Not Applicable", "?": "Needs information", "-": "Not checked" };
const INK = "FF240032", PANEL = "FFEDECF0", LINE = "FFD3CCD6", ACCENT = "FFC4A3FE";

export async function exportWorkbook(regulationId: string): Promise<Buffer> {
  const ctx = await loadContext(regulationId);
  const map = await rowsByArticle(regulationId);
  const reviews = new Map((await prisma.articleReview.findMany({ where: { regulationId } })).map((r) => [r.regNodeId, r]));
  const run = await prisma.run.findFirst({ where: { regulationId }, orderBy: { startedAt: "desc" } });
  const wb = new ExcelJS.Workbook();
  wb.creator = "HLIA prototype";
  const scope = ctx.scopeName || ctx.companyName;

  // ------------------------------------------------------------ sheet 1: the customer's layout
  const ws = wb.addWorksheet("Impact Assessment", { views: [{ state: "frozen", ySplit: 3 }] });
  ws.columns = [{ width: 20 }, { width: 50 }, { width: 16 }, { width: 7 }, { width: 60 }, { width: 30 }, { width: 58 }];
  ws.addRow([`DATE: ${new Date().toISOString().slice(0, 10)}`, `${ctx.regulation.title}\nInitial Impact Assessment\nLink to text - ${ctx.regulation.sourceUrl}`]);
  ws.mergeCells("B1:G1");
  ws.addRow(["", `Company: ${ctx.companyName}. Scope: ${scope}. Model: ${run ? `${run.provider} / ${run.model}` : "not run"}. Verified articles: ${reviews.size} of ${ctx.assessable.length}.`]);
  ws.mergeCells("B2:G2");
  ws.addRow([`Article / Annex in ${ctx.regulation.shortTitle}`, "Article/Annex Title", `Applicable to ${scope}?`, "", "Applicability Rationale", "Functional Area(s)", "Link to Relevant Process Impacted (as applicable)"]);
  ws.mergeCells("C3:D3");
  ws.getRow(1).height = 48;
  ws.getRow(3).height = 34;
  ws.getRow(3).eachCell((c) => {
    c.font = { color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } };
  });

  // ------------------------------------------------------------ sheet 2: detail
  const detail = wb.addWorksheet("Detail", { views: [{ state: "frozen", ySplit: 1 }] });
  detail.columns = [
    { header: "Article", width: 14 }, { header: "Title", width: 36 }, { header: "Layer", width: 10 }, { header: "Node", width: 34 }, { header: "Under", width: 28 },
    { header: "Effective", width: 12 }, { header: "Model verdict", width: 13 }, { header: "Set by", width: 8 }, { header: "Model reason", width: 60 }, { header: "Cited facts", width: 50 },
    { header: "Confidence", width: 11 }, { header: "Nature", width: 18 }, { header: "Lead", width: 6 },
    { header: "Human decision", width: 14 }, { header: "Decided by", width: 12 }, { header: "Decided at", width: 20 }, { header: "Comment", width: 30 },
    { header: "Article verified by", width: 16 }, { header: "Verified at", width: 20 },
  ];

  for (const n of ctx.nodes) {
    if (n.kind === "chapter" || n.kind === "section") {
      const row = ws.addRow([n.label, n.title]);
      ws.mergeCells(`B${row.number}:G${row.number}`);
      row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: n.kind === "chapter" ? ACCENT : PANEL } }; });
      continue;
    }
    const rows = map.get(n.id) ?? [];
    const tree = buildTree(ctx, rows);
    const letter = letterOf(tree);
    const review = reviews.get(n.id);
    const fns: string[] = [], lead: string[] = [], procs: string[] = [], unitReasons: string[] = [];
    walk(tree, (t, parents) => {
      if (rows.length && !t.blocked && (t.ai || t.human)) {
        detail.addRow([
          n.label, n.title, t.layer, t.label, parents.slice(1).map((p) => p.label).join(" › "),
          t.effective, t.ai?.state ?? "", t.ai?.by ?? "", t.ai?.reason ?? "", t.facts.map((f) => `${f.id}: ${f.statement}`).join("\n"),
          t.ai?.confidence ?? "", t.layer === "company" ? t.extra?.nature ?? "" : "", t.layer === "function" && t.extra?.lead ? "yes" : "",
          t.human?.state ?? "", t.human?.by ?? "", t.human?.at ?? "", t.human?.comment ?? "",
          review?.verifiedBy ?? "", review?.verifiedAt.toISOString() ?? "",
        ]);
      }
      if (t.blocked || t.effective !== "applies") return;
      if (t.layer === "unit") unitReasons.push(`${t.label}: ${t.human && t.ai?.state !== "applies" ? `set by ${t.human.by}${t.human.comment ? ` (${t.human.comment})` : ""}` : t.ai?.reason ?? ""}`);
      if (t.layer === "function") { if (!fns.includes(t.label)) fns.push(t.label); if (t.extra?.lead && !lead.includes(t.label)) lead.push(t.label); }
      if (t.layer === "process") {
        const sops = (t.extra?.sops ?? []).map((s: any) => s.id).join(", ");
        const text = `${t.label}${sops ? ` (${sops})` : ""}`;
        if (!procs.includes(text)) procs.push(text);
      }
    });
    const companyReason = tree.human && tree.ai?.state !== tree.human.state ? `Decided by ${tree.human.by}${tree.human.comment ? `: ${tree.human.comment}` : ""}. Model: ${tree.ai?.reason ?? ""}` : tree.ai?.reason ?? "";
    const rationale = letter === "A" ? [companyReason, ...unitReasons].filter(Boolean).join("\n") : companyReason;
    const row = ws.addRow([n.label, n.title, VERDICT[letter], letter === "-" ? "" : letter, rationale, (lead.length ? lead : fns).join("\n"), procs.join("\n")]);
    if (letter === "NA") row.eachCell((c) => { c.font = { color: { argb: "FF7A6B80" } }; });
  }
  for (const sheet of [ws, detail]) {
    sheet.eachRow((row) => row.eachCell((c) => {
      c.alignment = { wrapText: true, vertical: "top" };
      c.border = { bottom: { style: "thin", color: { argb: LINE } } };
    }));
  }
  detail.getRow(1).eachCell((c) => { c.font = { color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } }; });

  // ------------------------------------------------------------ sheet 3: open questions
  const qs = wb.addWorksheet("Open questions");
  qs.columns = [{ header: "Question", width: 70 }, { header: "Concerns", width: 30 }, { header: "Ask", width: 26 }, { header: "Raised by articles", width: 40 }, { header: "Answer", width: 60 }, { header: "Fact", width: 8 }];
  for (const q of await openQuestions(regulationId)) qs.addRow([q.question, q.unitName, q.askFunction ?? "", q.articles.map((a) => a.label).join(", "), q.answer?.statement ?? "", q.answer?.factId ?? ""]);

  // ------------------------------------------------------------ sheet 4: company facts and provenance
  const fs = wb.addWorksheet("Company facts");
  fs.columns = [{ header: "Fact", width: 8 }, { header: "About", width: 30 }, { header: "Statement", width: 90 }, { header: "Source", width: 40 }];
  for (const f of ctx.facts) {
    const src = f.source as any;
    const origin = src?.type === "answer" ? `Answer by ${src.by}`
      : src?.type === "regulation" ? `Derived by the model from ${src.ref || "the scope articles"}${src.basedOn?.length ? ` and ${src.basedOn.join(", ")}` : ""}${src.editedBy ? `; corrected by ${src.editedBy}` : ""}`
        : `${src?.type ?? ""}: ${src?.ref ?? ""}`;
    fs.addRow([f.id, f.unitId ? ctx.unitName(f.unitId) : f.regulationId ? `${ctx.companyName} under the ${ctx.regulation.shortTitle}` : ctx.companyName, factText(f), origin]);
  }
  const info = wb.addWorksheet("Run");
  info.columns = [{ width: 28 }, { width: 80 }];
  const versions = await prisma.llmCall.findMany({ distinct: ["promptVersion"], select: { promptVersion: true } });
  info.addRows([
    ["Regulation", ctx.regulation.title], ["Source", ctx.regulation.sourceUrl], ["Company", ctx.companyName], ["Scope", scope],
    ["Run started by", run?.startedBy || "not recorded"], ["Run started at", run?.startedAt?.toISOString() ?? ""],
    ["Model provider", run?.provider ?? ""], ["Model", run?.model ?? ""],
    ["Prompt versions", versions.map((v) => v.promptVersion).sort().join(", ")],
    ["Exported at", new Date().toISOString()],
    ...(run?.provider === "mock" ? [["Note", "Produced with the mock provider: keyword heuristics standing in for a model. The verdicts show the workflow, not a legal assessment."]] : []),
  ]);
  for (const sheet of [qs, fs, info]) sheet.eachRow((row) => row.eachCell((c) => { c.alignment = { wrapText: true, vertical: "top" }; }));

  return Buffer.from(await wb.xlsx.writeBuffer());
}
