/**
 * S0, first step: parse the company structure file's markdown. A "> Source:" line, a table with the columns
 * Level | Name | Note (company, group, segments), a table with Segment | Business | Business unit | Aliases |
 * Product lines (aliases and product lines separated by semicolons), and bullets under a "Facts: Company" heading.
 */
import type { StructureExtraction } from "@hlia/shared";
import type { StructureExtractionIn } from "../../types";

const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const parts = (s: string) => s.split(";").map((p) => p.trim()).filter(Boolean);

export function structureExtraction(i: StructureExtractionIn): StructureExtraction {
  const out: StructureExtraction = { source: "", company: { name: "", note: "" }, group: null, segments: [], businesses: [], units: [], facts: [] };
  const lines = i.text.split(/\r?\n/);
  let inFacts = false;

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    const source = line.match(/^>\s*source:\s*(.+)$/i);
    if (source) { out.source = source[1].trim().replace(/\.$/, ""); continue; }
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) { inFacts = /^facts:\s*company$/i.test(heading[1].trim()); continue; }
    if (inFacts && /^[-*]\s+/.test(line)) { out.facts.push({ statement: line.replace(/^[-*]\s+/, "") }); continue; }
    if (line.startsWith("|") && lines[n + 1]?.trim().match(/^\|[\s:|-]+\|$/)) {
      const header = cells(line).map((h) => h.toLowerCase());
      const col = (name: string) => header.indexOf(name);
      let r = n + 2;
      for (; r < lines.length && lines[r].trim().startsWith("|"); r++) {
        const c = cells(lines[r]);
        const get = (name: string) => (col(name) >= 0 ? c[col(name)] ?? "" : "");
        if (col("level") >= 0) {
          const level = get("level").toLowerCase(), name = get("name"), note = get("note");
          if (!name) continue;
          if (level === "company") out.company = { name, note };
          else if (level === "group") out.group = { name, note };
          else if (level === "segment") out.segments.push({ name, note });
        } else if (col("segment") >= 0 && col("business") >= 0) {
          const segment = get("segment"), business = get("business"), unit = get("business unit");
          if (!segment || !business) continue;
          if (!out.businesses.some((b) => b.segment === segment && b.name === business)) out.businesses.push({ segment, name: business });
          if (unit) out.units.push({ segment, business, name: unit, aliases: parts(get("aliases")), productLines: parts(get("product lines")) });
        }
      }
      n = r - 1;
    }
  }
  return out;
}
