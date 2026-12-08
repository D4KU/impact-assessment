import { describe, expect, it } from "vitest";
import { addressedTo, mayDecide, mayVerify, viewOf, type Actor } from "./access";
import type { TreeNode } from "./tree";

const unitOwner: Actor = {
  id: "sanne", name: "Sanne de Vries", title: "", lead: false,
  functions: [
    { id: "ra", name: "Regulatory Affairs", unitId: "bu-igt-systems", unitName: "Image Guided Therapy Systems", group: false },
    { id: "quality", name: "Quality", unitId: "bu-igt-systems", unitName: "Image Guided Therapy Systems", group: false },
  ],
  functionIds: new Set(["ra", "quality"]),
  unitIds: new Set(["bu-igt-systems"]),
  unitName: "Image Guided Therapy Systems",
};

const functionOwner: Actor = {
  id: "clara", name: "Clara Fischer", title: "", lead: false,
  functions: [{ id: "ra", name: "Regulatory Affairs", unitId: "bu-igt-systems", unitName: "Image Guided Therapy Systems", group: false }],
  functionIds: new Set(["ra"]),
  unitIds: new Set(["bu-igt-systems"]),
  unitName: null,
};

describe("unit owner", () => {
  it("may decide the unit row, its functions and their processes", () => {
    expect(mayDecide(unitOwner, "u:bu-igt-systems")).toBe(true);
    expect(mayDecide(unitOwner, "f:ra")).toBe(true);
    expect(mayDecide(unitOwner, "p:ra:RA-01")).toBe(true);
    expect(mayDecide(unitOwner, "f:rd")).toBe(false);
    expect(mayDecide(unitOwner, "u:bu-other")).toBe(false);
  });

  it("does not give a function owner the unit row", () => {
    expect(mayDecide(functionOwner, "u:bu-igt-systems")).toBe(false);
    expect(mayDecide(functionOwner, "f:ra")).toBe(true);
  });

  it("receives questions addressed to any function of the unit", () => {
    expect(addressedTo(unitOwner, { askFunction: "Quality", unitId: "bu-igt-systems" })).toBe(true);
    expect(addressedTo(unitOwner, { askFunction: "Legal", unitId: "bu-igt-systems" })).toBe(false);
  });
});

const lead: Actor = {
  id: "david", name: "David", title: "", lead: true,
  functions: [], functionIds: new Set(), unitIds: new Set(), unitName: null,
};

function treeNode(over: Partial<TreeNode>): TreeNode {
  return {
    key: "company", layer: "company", label: "Acme", sublabel: "Company",
    ai: { state: "applies", by: "model", reason: "The article concerns the company.", confidence: "high" },
    human: null, effective: "applies", blocked: false, facts: [], extra: {}, stale: false,
    canCheckBranch: false, answered: false, canEdit: true, children: [],
    ...over,
  };
}

describe("article verification", () => {
  const article = (lead: boolean, effective: TreeNode["effective"] = "applies", blocked = false) => {
    const fn = treeNode({ key: "f:ra", layer: "function", label: "Regulatory Affairs", effective, blocked, extra: { lead } });
    const unit = treeNode({ key: "u:bu-igt-systems", layer: "unit", label: "Image Guided Therapy Systems", children: [fn] });
    return treeNode({ children: [unit] });
  };

  it("lets the lead sign off any article", () => {
    expect(mayVerify(lead, article(false))).toBe(true);
  });

  it("lets an owner sign off an article their function leads on or contributes to", () => {
    expect(mayVerify(functionOwner, article(true))).toBe(true);
    expect(mayVerify(unitOwner, article(true))).toBe(true);
    expect(mayVerify(functionOwner, article(false))).toBe(true);
    expect(mayVerify(unitOwner, article(false))).toBe(true);
  });

  it("does not let an owner sign off an article their function does not apply to", () => {
    expect(mayVerify(functionOwner, article(true, "not"))).toBe(false);
    expect(mayVerify(functionOwner, article(false, "not"))).toBe(false);
    expect(mayVerify(functionOwner, article(true, "applies", true))).toBe(false);
    expect(mayVerify(functionOwner, article(false, "applies", true))).toBe(false);
  });
});

describe("branch check affordance", () => {
  // a checked unit: every function has a verdict, nothing below it is left to fill in
  const checkedFunction = treeNode({ key: "f:ra", layer: "function", label: "Regulatory Affairs", sublabel: "Clara Fischer" });
  const unit = treeNode({ key: "u:bu-igt-systems", layer: "unit", label: "Image Guided Therapy Systems", children: [checkedFunction] });
  const tree = treeNode({ children: [unit] });

  it("does not offer the button on a unit whose branch is already checked", () => {
    expect(viewOf(lead, tree).children[0]!.canCheckBranch).toBe(false);
    expect(viewOf(unitOwner, tree).children[0]!.canCheckBranch).toBe(false);
  });

  it("offers the button when a function below the unit has no verdict yet", () => {
    const unchecked = treeNode({ key: "f:rd", layer: "function", label: "R&D", ai: null, effective: "unchecked" });
    const open = treeNode({ ...unit, children: [checkedFunction, unchecked] });
    expect(viewOf(lead, treeNode({ children: [open] })).children[0]!.canCheckBranch).toBe(true);
    expect(viewOf(unitOwner, treeNode({ children: [open] })).children[0]!.canCheckBranch).toBe(true);
  });

  it("offers the button when a row below the unit became stale", () => {
    const stale = treeNode({ key: "p:ra:RA-01", layer: "process", stale: true });
    const fn = treeNode({ ...checkedFunction, children: [stale] });
    const staleUnit = treeNode({ ...unit, children: [fn] });
    expect(viewOf(lead, treeNode({ children: [staleUnit] })).children[0]!.canCheckBranch).toBe(true);
  });

  it("offers the button when the unit row itself is stale", () => {
    const staleUnit = treeNode({ ...unit, stale: true });
    expect(viewOf(lead, treeNode({ children: [staleUnit] })).children[0]!.canCheckBranch).toBe(true);
  });

  it("leaves the stale company row to the article-level re-check", () => {
    const staleUnit = treeNode({ ...unit, stale: true });
    expect(viewOf(lead, treeNode({ stale: true, children: [staleUnit] })).children[0]!.canCheckBranch).toBe(false);
  });

  it("does not offer the button on a unit that does not apply", () => {
    const notApplying = treeNode({ ...unit, effective: "not", ai: { state: "not", by: "model", reason: "", confidence: null } });
    expect(viewOf(lead, treeNode({ children: [notApplying] })).children[0]!.canCheckBranch).toBe(false);
  });

  it("does not offer the button on a unit waiting for its own re-check", () => {
    const answered = treeNode({ ...unit, effective: "unchecked", answered: true });
    expect(viewOf(lead, treeNode({ children: [answered] })).children[0]!.canCheckBranch).toBe(false);
  });
});
