import { describe, it, expect, vi } from "vitest";
import { apply } from "../../../src-tauri/src/research_plugins/policy.mjs";

function context(names = []) {
  let guard;
  const provide = vi.fn();
  return { ctx: { tools: { get: n => names.includes(n), guard: fn => { guard = fn; } }, provide }, provide, check: name => guard({ name, agent: { id: "child-or-root" } }) };
}
describe("DSH research execution policy", () => {
  it("blocks unavailable tools for both root and delegated calls", async () => {
    const test = context();
    await apply(test.ctx, { allowed: ["web_search", "mcp__stock__get_quote"] });
    expect(test.check("web_search")).toBeUndefined();
    expect(test.check("mcp__stock__get_quote")).toBeUndefined();
    expect(test.check("mcp__stock__delete")).toBeTruthy();
    expect(test.check("bash")).toBeTruthy();
    expect(test.provide).toHaveBeenCalledWith("stockResearchPolicy", true);
  });
  it("limits delegation across tool names and bounds workflow calls", async () => {
    const test = context();
    await apply(test.ctx, { allowed: ["subagent", "subagent_fork", "workflow"] });
    for (let i = 0; i < 6; i++) expect(test.check(i % 2 ? "subagent" : "subagent_fork")).toBeUndefined();
    expect(test.check("subagent")).toContain("limit");
    expect(test.check("workflow")).toBeUndefined(); expect(test.check("workflow")).toContain("limit");
  });
  it("never admits the model runner when configured MCP tools fail to appear", async () => {
    vi.useFakeTimers();
    try {
      const test = context();
      const pending = apply(test.ctx, { allowed: ["mcp__stock__get_quote"], mcpTools: ["mcp__stock__get_quote"] });
      const assertion = expect(pending).rejects.toThrow("did not become ready");
      await vi.advanceTimersByTimeAsync(16100); await assertion;
      expect(test.provide).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
