import { describe, expect, it } from "vitest";
import { cleanList, sameContent, splitStack } from "./verdict-text";

const at = (min: number) => new Date(Date.UTC(2026, 11, 9, 10, min));
const row = (version: number | null, by: string, status = "current", decidedBy: string | null = null, min = version ?? 99) =>
  ({ version, by, status, decidedBy, createdAt: at(min) });

describe("splitStack", () => {
  it("puts the newest version first, whoever wrote it", () => {
    const s = splitStack([row(1, "model"), row(2, "Clara Fischer"), row(3, "model", "current", "David")]);
    expect(s.current.map((r) => r.version)).toEqual([3, 2, 1]);
    expect(s.editedBy).toBeNull();
  });

  it("names the person who wrote the latest version and keeps the proposal apart", () => {
    const s = splitStack([row(1, "model"), row(2, "David"), row(null, "model", "proposal", null, 50)]);
    expect(s.editedBy).toBe("David");
    expect(s.pending?.status).toBe("proposal");
    expect(s.lastModel?.status).toBe("proposal");
    expect(s.current.map((r) => r.version)).toEqual([2, 1]);
  });
});

describe("cleanList", () => {
  it("trims, drops empty entries and repeats, keeps the order", () => {
    expect(cleanList([" R&D ", "", "Quality", "R&D", null])).toEqual(["R&D", "Quality"]);
    expect(cleanList("R&D")).toEqual([]);
  });
});

describe("sameContent", () => {
  const base = { letter: "A", rationale: "Because.", functions: ["R&D"], processes: ["PD-04 Manage AI models (SOP-PD-0401)"] };
  it("sees a change in any of the three fields", () => {
    expect(sameContent(base, { ...base })).toBe(true);
    expect(sameContent(base, { ...base, rationale: "Because!" })).toBe(false);
    expect(sameContent(base, { ...base, functions: ["R&D", "Quality"] })).toBe(false);
    expect(sameContent(base, { ...base, processes: [] })).toBe(false);
  });
});
