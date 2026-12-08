import { describe, expect, it } from "vitest";
import { addressedTo, mayDecide, type Actor } from "./access";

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
