import { describe, expect, it } from "vitest";
import { quoteCornerGradientColor } from "./cardQuoteGradient";

describe("quoteCornerGradientColor", () => {
  it("clamps positive movement to the 1% through 10% red range", () => {
    expect(quoteCornerGradientColor(0.2)).toBe("rgb(254 226 226)");
    expect(quoteCornerGradientColor(1)).toBe("rgb(254 226 226)");
    expect(quoteCornerGradientColor(5.5)).toBe("rgb(220 127 127)");
    expect(quoteCornerGradientColor(10)).toBe("rgb(185 28 28)");
    expect(quoteCornerGradientColor(18)).toBe("rgb(185 28 28)");
  });

  it("mirrors the clamped range for negative movement in green", () => {
    expect(quoteCornerGradientColor(-0.2)).toBe("rgb(220 252 231)");
    expect(quoteCornerGradientColor(-1)).toBe("rgb(220 252 231)");
    expect(quoteCornerGradientColor(-5.5)).toBe("rgb(121 190 146)");
    expect(quoteCornerGradientColor(-10)).toBe("rgb(21 128 61)");
    expect(quoteCornerGradientColor(-18)).toBe("rgb(21 128 61)");
  });
});
