import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiModelRow } from "./SettingsWindow";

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
