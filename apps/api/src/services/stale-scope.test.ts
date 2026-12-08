import { describe, expect, it } from "vitest";
import { staleWhere, type StaleWhere } from "./stale-scope";

/** The rows of two checked articles of one regulation, as services/assess.ts writes them. */
type Row = { regulationId: string; regNodeId: string; key: string };
const article = (regNodeId: string, regulationId = "eu-ai-act"): Row[] =>
  ["company", "u:group", "u:bu-dxr", "u:bu-ct", "f:fn-dxr-rd", "p:fn-dxr-rd:P-01"].map((key) => ({ regulationId, regNodeId, key }));
const rows: Row[] = [...article("art-6"), ...article("art-9"), ...article("gdpr-5", "gdpr")];

/** What prisma's updateMany does with the three shapes staleWhere returns. */
const matches = (where: StaleWhere, row: Row) =>
  "regulationId" in where ? row.regulationId === where.regulationId
    : typeof where.key === "string" ? row.key === where.key
    : where.key.in.includes(row.key);
const staleKeys = (where: StaleWhere, of = rows) => [...new Set(of.filter((r) => matches(where, r)).map((r) => r.key))].sort();

describe("staleWhere", () => {
  it("marks a company-level answer on the rows that read it: S2 and the group node", () => {
    const where = staleWhere({ unitId: null }, "group");
    expect(staleKeys(where)).toEqual(["company", "u:group"]);
  });

  it("leaves the business-unit, function and process rows alone for a company-level answer", () => {
    // these were all marked by the blanket; none of their prompts carries a company-level fact
    const where = staleWhere({ unitId: null }, "group");
    const untouched = rows.filter((r) => !matches(where, r)).map((r) => r.key);
    expect(untouched).toContain("u:bu-dxr");
    expect(untouched).toContain("f:fn-dxr-rd");
    expect(untouched).toContain("p:fn-dxr-rd:P-01");
  });

  it("still reaches every article and every regulation: general facts are in every S2 prompt", () => {
    const where = staleWhere({ unitId: null }, "group");
    const hit = new Set(rows.filter((r) => matches(where, r)).map((r) => r.regNodeId));
    expect(hit).toEqual(new Set(["art-6", "art-9", "gdpr-5"]));
  });

  it("marks only the company row when the organisation has no group node", () => {
    expect(staleKeys(staleWhere({ unitId: null }, null))).toEqual(["company"]);
  });

  it("marks the unit's own row for an answer about one unit", () => {
    expect(staleKeys(staleWhere({ unitId: "bu-dxr" }, "group"))).toEqual(["u:bu-dxr"]);
  });

  it("marks the group row for a group-level answer (the F-32 case of the findings)", () => {
    expect(staleKeys(staleWhere({ unitId: "group" }, "group"))).toEqual(["u:group"]);
  });

  it("keeps a fact about one regulation to that regulation's rows", () => {
    const where = staleWhere({ unitId: null, regulationId: "eu-ai-act" }, "group");
    expect(rows.filter((r) => matches(where, r)).every((r) => r.regulationId === "eu-ai-act")).toBe(true);
    expect(rows.filter((r) => matches(where, r)).length).toBe(12); // all of them, as before
  });

  it("never returns an empty condition, which is how the blanket marked every row", () => {
    for (const fact of [{ unitId: null }, { unitId: "group" }, { unitId: "bu-ct" }, { unitId: null, regulationId: "gdpr" }]) {
      expect(Object.keys(staleWhere(fact, "group")).length).toBeGreaterThan(0);
      expect(Object.keys(staleWhere(fact, null)).length).toBeGreaterThan(0);
    }
  });
});
