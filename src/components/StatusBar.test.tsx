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

it("shows the installed local model beside the configured cloud model", () => {
  const html = renderToStaticMarkup(<StatusBar {...quotes} workspace="board"
    effectiveModels={{ analysis: { provider: "deepseek", model: "deepseek-flash" }, agent: null, selection: null }}
    modelActivity={{ revision: 1, localModel: "Qwen3.5-2B Q4_K_M", running: [] }} />);
  expect(html).toContain("statusbar-model-local");
  expect(html).toContain(">Qwen3.5-2B Q4_K_M</span>");
  expect(html).toContain(">deepseek-flash</span>");
  expect(html).not.toContain("data-running");
});

it("animates only the badges for running local and cloud requests", () => {
  const html = renderToStaticMarkup(<StatusBar {...quotes} workspace="board"
    effectiveModels={{ analysis: { provider: "deepseek", model: "deepseek-flash" }, agent: null, selection: null }}
    modelActivity={{ revision: 2, localModel: "Qwen3.5-2B Q4_K_M", running: [
      { provider: "local", model: "Qwen3.5-2B Q4_K_M" },
      { provider: "chatgpt", model: "agent-model" },
    ] }} />);
  const badges = html.split('<span class="statusbar-model"').slice(1);
  expect(badges).toHaveLength(3);
  expect(badges.find(badge => badge.includes("Qwen3.5-2B"))).toContain("data-running");
  expect(badges.find(badge => badge.includes("agent-model"))).toContain("data-running");
  expect(badges.find(badge => badge.includes("deepseek-flash"))).not.toContain("data-running");
});
