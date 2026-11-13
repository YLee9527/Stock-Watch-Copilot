import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiPromptEditor } from "./SettingsWindow";

describe("AiPromptEditor", () => {
  it("renders an editable prompt with save and restore controls", () => {
    const markup = renderToStaticMarkup(
      <AiPromptEditor
        label="AI 分析提示词"
        description="仅影响之后生成的报告"
        prompt="默认提示词"
        saveText="保存提示词"
        restoreText="恢复默认"
        onSave={() => {}}
        onRestore={() => {}}
      />
    );

    expect(markup).toContain("<textarea");
    expect(markup).toContain("默认提示词");
    expect(markup).toContain("保存提示词");
    expect(markup).toContain("恢复默认");
  });
});
