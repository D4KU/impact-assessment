import { describe, expect, it } from "vitest";
import { addressedTo, mayDecide, viewOf, type Actor } from "./access";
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

describe("branch check affordance", () => {
  // a checked function: nothing below its unit is left to fill in, but the branch can still be run again
  const checkedFunction = treeNode({ key: "f:ra", layer: "function", label: "Regulatory Affairs", sublabel: "Clara Fischer" });
  const unit = treeNode({ key: "u:bu-igt-systems", layer: "unit", label: "Image Guided Therapy Systems", children: [checkedFunction] });
  const tree = treeNode({ children: [unit] });

  it("lets the lead check a unit branch after its functions were checked", () => {
    expect(viewOf(lead, tree).children[0]!.canCheckBranch).toBe(true);
  });

  it("still lets the unit owner check their own unit", () => {
    expect(viewOf(unitOwner, tree).children[0]!.canCheckBranch).toBe(true);
  });

  it("does not offer the button on a unit that does not apply", () => {
    const notApplying = treeNode({ ...unit, effective: "not", ai: { state: "not", by: "model", reason: "", confidence: null } });
    expect(viewOf(lead, treeNode({ children: [notApplying] })).children[0]!.canCheckBranch).toBe(false);
  });
});
