/** S0: parse the demo documents' markdown (headings, bullet lists under "Facts:" headings, tables). */
import type { OrgExtraction } from "@hlia/shared";
import type { OrgExtractionIn } from "../../types";

export function orgExtraction(i: OrgExtractionIn): OrgExtraction {
  const out: OrgExtraction = { productLines: [], functions: [], processes: [], sops: [], facts: [] };
  const known = new Map(i.knownUnits.map((u) => [u.toLowerCase(), u]));
  const unitOf = (name: string) => known.get(name.trim().toLowerCase()) ?? null;
  const lines = i.text.split(/\r?\n/);
  let factsUnit: string | null | undefined; // undefined = not inside a facts section

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      const m = heading[1].match(/^facts:\s*(.+)$/i);
      if (!m) factsUnit = undefined;
      else if (/^company$/i.test(m[1].trim())) factsUnit = null;
      else factsUnit = unitOf(m[1]) ?? undefined;
      continue;
    }
    if (factsUnit !== undefined && /^[-*]\s+/.test(line)) {
      const statement = line.replace(/^[-*]\s+/, "");
      out.facts.push({ unit: factsUnit, statement, quote: statement.slice(0, 200) });
      continue;
    }
    if (line.startsWith("|") && lines[n + 1]?.trim().match(/^\|[\s:|-]+\|$/)) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const header = cells(line).map((h) => h.toLowerCase());
      const col = (name: string) => header.indexOf(name);
      let r = n + 2;
      for (; r < lines.length && lines[r].trim().startsWith("|"); r++) {
        const c = cells(lines[r]);
        const quote = lines[r].trim().slice(0, 200);
        const get = (name: string) => (col(name) >= 0 ? c[col(name)] ?? "" : "");
        if (col("sop code") >= 0) {
          out.sops.push({ code: get("sop code"), title: get("title"), processCode: get("process code"), quote });
        } else if (col("process code") >= 0) {
          out.processes.push({ code: get("process code"), name: get("process"), group: get("group"), ownerFunction: get("owner function"), description: get("description"), quote });
        } else if (col("product line") >= 0) {
          const unit = unitOf(get("business unit"));
          if (unit) out.productLines.push({ unit, name: get("product line"), description: get("description"), quote });
        } else if (col("function") >= 0) {
          const unit = unitOf(get("business unit"));
          if (unit) out.functions.push({ unit, name: get("function"), owner: get("owner"), quote });
        }
      }
      n = r - 1;
    }
  }
  return out;
}
