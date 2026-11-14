import { describe, expect, it } from "vitest";
import { compareQuantities, validPlanQuantity } from "./planQuantity";

describe("plan share quantities", () => {
  it("requires a positive decimal quantity", () => {
    for (const value of ["", "0", "-100", "NaN", "1e3", "1.2.3"]) expect(validPlanQuantity(value)).toBe(false);
    for (const value of ["100", " 12.50 ", "0.001"]) expect(validPlanQuantity(value)).toBe(true);
  });
  it("compares share quantities without floating point rounding", () => {
    expect(compareQuantities("100.00", "100")).toBe(0);
    expect(compareQuantities("9007199254740993", "9007199254740992")).toBe(1);
    expect(compareQuantities("0.10000000000000000001", "0.1")).toBe(1);
  });
});
