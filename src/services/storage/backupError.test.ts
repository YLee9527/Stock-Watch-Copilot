import { describe, expect, it } from "vitest";
import { backupErrorMessage } from "./backupError";
describe("backup operation error details", () => {
  it("preserves string rejections from native inspect/import commands", () => {
    expect(backupErrorMessage("backup research_tasks row 1 has unsupported fields", "备份操作失败。"))
      .toBe("backup research_tasks row 1 has unsupported fields");
  });
  it("handles JavaScript and structured errors without rendering arbitrary payloads", () => {
    expect(backupErrorMessage(new Error("file unavailable"), "fallback")).toBe("file unavailable");
    expect(backupErrorMessage({ message: "invalid file" }, "fallback")).toBe("invalid file");
    for (const error of [undefined, null, {}, { data: "private contents" }, " "]) expect(backupErrorMessage(error, "fallback")).toBe("fallback");
  });
});
