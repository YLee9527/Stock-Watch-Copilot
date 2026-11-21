import { describe, expect, it } from "vitest";
import { researchElapsed, researchErrorMessage } from "./researchProgress";

describe("research progress", () => {
  it("measures execution from started rather than queue creation time", () => {
    expect(researchElapsed(100, 225000)).toBe("2:05");
    expect(researchElapsed(null)).toBeNull();
    expect(researchElapsed(100, 99000)).toBe("0:00");
  });
  it("distinguishes historical three-minute failures from the new ten-minute limit", () => {
    expect(researchErrorMessage("DSH research timeout", true)).toContain("3 分钟");
    expect(researchErrorMessage("DSH research timeout after 600 seconds", true)).toContain("10 分钟");
    expect(researchErrorMessage("DSH research timeout after 600 seconds", false)).toContain("10-minute");
    expect(researchErrorMessage("Network error", true)).toBe("Network error");
  });
  it("localizes the format error stored on earlier failed runs", () => {
    const error = "Invalid research response format; request can be retried";
    expect(researchErrorMessage(error, true)).toContain("模型返回的报告格式有误");
    expect(researchErrorMessage(error, false)).toBe(error);
  });
});
