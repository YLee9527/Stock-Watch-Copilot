import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { StatusBar } from "./StatusBar";

const quotes = { requestedQuoteProviderId: "sina", effectiveQuoteProviderId: "sina", autoRefresh: true, refreshIntervalMs: 3000, succeeded: 17, failed: 0, requested: 17 } as const;

it.each([
  ["board", "analysis-model", "deepseek.svg"],
  ["split", "agent-model", "chatgpt-light.svg"],
  ["agent", "agent-model", "chatgpt-light.svg"],
  ["market", "selection-model", "deepseek.svg"],
] as const)("shows the effective model for %s in the right status group", (workspace, model, logo) => {
  const html = renderToStaticMarkup(<StatusBar {...quotes} workspace={workspace} effectiveModels={{
      analysis: { provider: "deepseek", model: "analysis-model" },
      agent: { provider: "chatgpt", model: "agent-model" },
      selection: { provider: "deepseek", model: "selection-model" },
    }} />);
  expect(html).toContain(`>${model}</span>`);
  expect(html).toContain(`/model-logos/${logo}`);
  expect(html.indexOf(`/model-logos/${logo}`)).toBeLessThan(html.indexOf(`>${model}</span>`));
  expect(html).toContain('class="status-right"><span class="statusbar-model">');
  expect(html).not.toContain("title=");
});

it("does not show a model name for an unconfigured module", () => {
  const html = renderToStaticMarkup(<StatusBar {...quotes} workspace="market" effectiveModels={{ analysis: null, agent: null, selection: null }} />);
  expect(html).toContain(">未配置模型</span>");
  expect(html).not.toContain("/model-logos/");
});
