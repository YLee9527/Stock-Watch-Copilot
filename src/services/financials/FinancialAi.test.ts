import { describe, expect, it } from "vitest";
import { financialAiInput } from "./FinancialAi";
import type { FinancialReport } from "./StockFinancials";

function report(end: string, revenue: number, netProfit: number): FinancialReport {
  return { end, amounts: { revenue: revenue * 1e10, netProfit: netProfit * 1e10 } };
}

describe("financial AI evidence", () => {
  it("uses same-quarter deltas and avoids a misleading profit growth rate through zero", () => {
    const reports = [
      report("2024-06-30", 100, 2), report("2024-09-30", 160, -1),
      report("2025-06-30", 110, 4), report("2025-09-30", 185, 9)
    ];
    expect(financialAiInput(reports, ["2024-09-30", "2025-09-30"], "report", "quarter")?.evidence).toMatchObject([
      { id: "F1", revenue: 60, netProfit: -3, revenueYoy: null, profitYoy: null },
      { id: "F2", revenue: 75, netProfit: 5, revenueYoy: 25, profitYoy: null }
    ]);
    expect(financialAiInput(reports.slice(0, 3), ["2024-09-30", "2025-09-30"], "report", "quarter")).toBeNull();
  });

  it("uses only chart periods and does not turn a gap into a year-over-year change", () => {
    const reports = [
      report("2022-12-31", 100, 10), report("2023-09-30", 80, 12), report("2024-12-31", 140, 17)
    ];
    const input = financialAiInput(reports, ["2022-12-31", "2023-12-31", "2024-12-31"], "trend", "annual");
    expect(input?.evidence).toMatchObject([
      { end: "2022-12-31", revenue: 100, revenueYoy: null },
      { end: "2024-12-31", revenue: 140, revenueYoy: null }
    ]);
    expect(financialAiInput(reports, ["2023-12-31", "2024-12-31"], "trend", "annual")).toBeNull();
  });
});
