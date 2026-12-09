import { describe, expect, it } from "vitest";
import { cleanList, isConfirmed, sameContent, splitStack } from "./verdict-text";

const at = (min: number) => new Date(Date.UTC(2026, 11, 9, 10, min));
const row = (version: number | null, by: string, status = "current", decidedBy: string | null = null, min = version ?? 99) =>
  ({ version, by, status, decidedBy, createdAt: at(min) });

describe("isConfirmed", () => {
  it("counts a person's version as written and a model version only once confirmed", () => {
    expect(isConfirmed({ by: "David", decidedBy: null })).toBe(true);
    expect(isConfirmed({ by: "model", decidedBy: null })).toBe(false);
    expect(isConfirmed({ by: "model", decidedBy: "David" })).toBe(true);
  });
});

describe("splitStack", () => {
  it("passes over an unconfirmed model version on top for the export", () => {
    const s = splitStack([row(1, "model", "current", "David"), row(2, "Clara Fischer"), row(3, "model")]);
    expect(s.current.map((r) => r.version)).toEqual([3, 2, 1]);
    expect(s.lastConfirmed?.version).toBe(2);
    expect(s.editedBy).toBeNull();
  });

  it("has nothing confirmed when the model wrote every version and nobody confirmed one", () => {
    expect(splitStack([row(1, "model"), row(2, "model")]).lastConfirmed).toBeNull();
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
