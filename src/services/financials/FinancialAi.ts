import { invoke } from "@tauri-apps/api/core";
import { financialAmount, grossMarginPercent, type FinancialReport } from "./StockFinancials";

type FinancialBasis = "yearToDate" | "quarter" | "annual";
type FinancialScope = "report" | "trend" | "yearQuarters";

export type FinancialAiEvidence = {
  id: string;
  end: string;
  revenue: number | null;
  netProfit: number | null;
  grossMargin: number | null;
  operatingCashFlow: number | null;
  revenueYoy: number | null;
  profitYoy: number | null;
};

export type FinancialAiInput = {
  scope: FinancialScope;
  basis: FinancialBasis;
  evidence: FinancialAiEvidence[];
};

export type FinancialAiResult = {
  model: string;
  observations: { text: string; evidenceIds: string[] }[];
};

const rounded = (value: number) => Number(value.toFixed(2));

function yoy(value: number | null, previous: number | null) {
  return value === null || previous === null || previous <= 0 ? null : rounded((value / previous - 1) * 100);
}

export function financialAiInput(
  reports: FinancialReport[],
  reportEnds: string[],
  scope: FinancialScope,
  basis: FinancialBasis
): FinancialAiInput | null {
  const singleQuarter = basis === "quarter";
  const ends = reportEnds.slice(-8);
  const evidence = ends.flatMap((end, index) => {
    const report = reports.find(item => item.end === end);
    const revenue = financialAmount(reports, report, "revenue", singleQuarter);
    const netProfit = financialAmount(reports, report, "netProfit", singleQuarter);
    const operatingCashFlow = scope === "report"
      ? financialAmount(reports, report, "operatingCashFlow", singleQuarter) : null;
    const cost = scope === "report" ? financialAmount(reports, report, "cost", singleQuarter) : null;
    const grossMargin = grossMarginPercent(revenue, cost);
    if ([revenue, netProfit, operatingCashFlow].every(value => value === null)) return [];

    const previousEnd = `${Number(end.slice(0, 4)) - 1}${end.slice(4)}`;
    const previous = ends.includes(previousEnd) ? reports.find(item => item.end === previousEnd) : undefined;
    const amount = (cents: number | null) => cents === null ? null : rounded(cents / 1e10);
    return [{
      id: `F${index + 1}`, end, revenue: amount(revenue), netProfit: amount(netProfit),
      grossMargin: grossMargin === null ? null : rounded(grossMargin),
      operatingCashFlow: amount(operatingCashFlow),
      revenueYoy: yoy(revenue, financialAmount(reports, previous, "revenue", singleQuarter)),
      profitYoy: yoy(netProfit, financialAmount(reports, previous, "netProfit", singleQuarter))
    }];
  });
  if (scope !== "report" && evidence.length < 2) return null;
  if (scope === "report" && !evidence.some(item => item.end === ends.at(-1))) return null;
  return { scope, basis, evidence };
}

const inFlight = new Map<string, Promise<FinancialAiResult>>();

export function runFinancialAi(
  instrument: string,
  outputLanguage: "zh-CN" | "en",
  input: FinancialAiInput
) {
  const request = { instrument, outputLanguage, ...input };
  const key = JSON.stringify(request);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const promise = invoke<FinancialAiResult>("run_financial_ai_analysis", { request })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}
