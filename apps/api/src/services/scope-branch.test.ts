import { describe, expect, it } from "vitest";
import { SCOPE_NON_RESPONSIBLE_REASON, splitScopeBranch } from "./scope-branch";

const fns = [
  { id: "f-q", key: "quality" },
  { id: "f-ra", key: "ra" },
  { id: "f-people", key: "people" },
];

describe("splitScopeBranch", () => {
  it("asks only the function that tracks regulations", () => {
    const { model, notResponsible } = splitScopeBranch(fns, new Set());
    expect(model.map((f) => f.id)).toEqual(["f-ra"]);
    expect(notResponsible.map((f) => f.id)).toEqual(["f-q", "f-people"]);
  });

  it("falls back to legal when there is no regulatory function", () => {
    const { model } = splitScopeBranch([...fns, { id: "f-legal", key: "legal" }].filter((f) => f.key !== "ra"), new Set());
    expect(model.map((f) => f.id)).toEqual(["f-legal"]);
  });

  it("keeps a function a reviewer forced, so its processes can still be chosen", () => {
    const { model, notResponsible } = splitScopeBranch(fns, new Set(["f-people"]));
    expect(model.map((f) => f.id)).toEqual(["f-ra", "f-people"]);
    expect(notResponsible.map((f) => f.id)).toEqual(["f-q"]);
  });

  it("asks nobody when there is no tracker and nothing was forced", () => {
    const { model, notResponsible } = splitScopeBranch([{ id: "f-q", key: "quality" }], new Set());
    expect(model).toEqual([]);
    expect(notResponsible.map((f) => f.id)).toEqual(["f-q"]);
  });

  it("uses one shared sentence, so every skipped row reads the same", () => {
    expect(SCOPE_NON_RESPONSIBLE_REASON).toContain("scope and definition article");
    expect(SCOPE_NON_RESPONSIBLE_REASON).toContain("this function's processes");
  });
});
