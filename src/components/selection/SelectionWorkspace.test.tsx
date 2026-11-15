import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoverageView, SelectionWorkspace } from "./SelectionWorkspace";
import type { Coverage } from "../../types/selection";

describe("selection readiness presentation", () => {
  it("separates preview counts from formal candidates and exposes missing-data distributions", () => {
    const coverage: Coverage = { universe: 3, identityEligible: 2, computable: 2, riskChecked: 0, matching: 0, previewMatching: 2, primaryExclusions: { risk_unknown: 2 }, missingByIndustry: { unknown: 2 }, missingByMarket: { SH: 2 }, missingBySize: { unknown: 2 } };
    const html = renderToStaticMarkup(<CoverageView coverage={coverage} zh />);
    expect(html).toContain("正式匹配"); expect(html).toContain("条件预览 2 只，不等于正式候选");
    expect(html).toContain("缺数行业分布"); expect(html).toContain("关键风险待核实");
  });
  it("requires explicit confirmation and never enables execution before readiness", () => {
    const html = renderToStaticMarkup(<SelectionWorkspace generationId={null} providerId={null} zh />);
    expect(html).toContain("先使用上方"); expect(html).toContain("disabled"); expect(html).toContain("确认以上范围");
    expect(html).not.toContain("AI 胜率");
  });
});
