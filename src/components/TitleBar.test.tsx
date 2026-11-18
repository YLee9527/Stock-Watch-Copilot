import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { TitleBar } from "./TitleBar";

it.each([
  ["board", "股票分析 · DeepSeek · analysis-model"],
  ["split", "Agent 工作台 · ChatGPT · agent-model"],
  ["agent", "Agent 工作台 · ChatGPT · agent-model"],
  ["market", "A 股选股 · DeepSeek · selection-model"],
] as const)("shows the effective model for %s before the workspace switch", (workspace, hint) => {
  const html = renderToStaticMarkup(<TitleBar workspace={workspace} currentTime="12:00:00"
    onWorkspace={() => {}} onOpenSettings={() => {}} effectiveModels={{
      analysis: { provider: "deepseek", model: "analysis-model" },
      agent: { provider: "chatgpt", model: "agent-model" },
      selection: { provider: "deepseek", model: "selection-model" },
    }} />);
  expect(html).toContain(`title="${hint}"`);
  expect(html).toContain(hint.includes("ChatGPT") ? "/model-logos/chatgpt-light.svg" : "/model-logos/deepseek.svg");
  expect(html.indexOf("titlebar-model")).toBeLessThan(html.indexOf("workspace-switch"));
});

it("does not show a model name for an unconfigured module", () => {
  const html = renderToStaticMarkup(<TitleBar workspace="market" currentTime="12:00:00"
    onWorkspace={() => {}} onOpenSettings={() => {}} effectiveModels={{ analysis: null, agent: null, selection: null }} />);
  expect(html).toContain('title="A 股选股 · 未配置模型"');
  expect(html).not.toContain("/model-logos/");
});
