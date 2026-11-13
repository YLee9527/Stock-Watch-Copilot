import { expect, it } from "vitest";
import { researchStockName } from "./researchStockName";

it("uses quote names for cards persisted with market/code placeholders", () => {
  expect(researchStockName("网宿科技", "SZ 300017")).toBe("网宿科技");
  expect(researchStockName("沪电股份", "SZ 002463", "SZ 002463")).toBe("沪电股份");
});
it("preserves saved Chinese task names when quotes or cards are unavailable", () => {
  expect(researchStockName(undefined, "SZ 000960", "锡业股份")).toBe("锡业股份");
  expect(researchStockName("300017", undefined, "网宿科技")).toBe("网宿科技");
  expect(researchStockName(undefined, undefined, "沪电股份")).toBe("沪电股份");
  expect(researchStockName(" ", "SZ 300017")).toBe("SZ 300017");
});
