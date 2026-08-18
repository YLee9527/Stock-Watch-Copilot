import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiModelRow, AiPromptEditor } from "./SettingsWindow";

const baseProps = {
  label: "模型",
  description: "用于 AI 分析的模型",
  placeholder: "gpt-4o-mini",
  addText: "添加模型",
  removeText: "删除",
  onDraftChange: () => {},
  onAdd: () => {},
  onRemove: () => {}
};

describe("AiModelRow", () => {
  it("shows only the configured model and remove action after setup", () => {
    const markup = renderToStaticMarkup(
      <AiModelRow {...baseProps} model="gpt-5-mini" draft="" />
    );

    expect(markup).toContain("gpt-5-mini");
    expect(markup).toContain("删除");
    expect(markup).not.toContain("添加模型");
    expect(markup).not.toContain("<input");
  });

  it("shows the add control only when no model is configured", () => {
    const markup = renderToStaticMarkup(
      <AiModelRow {...baseProps} model="  " draft="gpt-4o-mini" />
    );

    expect(markup).toContain("添加模型");
    expect(markup).toContain("<input");
    expect(markup).not.toContain(">删除<");
  });
});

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
