export const financialStatements = {
  income: ["revenue", "cost", "netProfit"],
  balance: ["assets", "liabilities", "equity"],
  cash: ["operatingCashFlow", "investingCashFlow", "financingCashFlow"]
} as const;

export type FinancialStatement = keyof typeof financialStatements;
export type FinancialMetric = (typeof financialStatements)[FinancialStatement][number];
export type FinancialReport = {
  end: string;
  amounts: Partial<Record<FinancialMetric, number>>;
};

const previousQuarter: Readonly<Record<string, string>> = {
  "06-30": "03-31", "09-30": "06-30", "12-31": "09-30"
};

export function financialAmount(reports: FinancialReport[], report: FinancialReport | undefined, metric: FinancialMetric, singleQuarter: boolean) {
  const amount = report?.amounts[metric] ?? null;
  if (!report || amount === null || !singleQuarter || financialStatements.balance.some((item) => item === metric)) return amount;
  const suffix = previousQuarter[report.end.slice(5)];
  if (!suffix) return amount;
  const prior = reports.find(({ end }) => end === report.end.slice(0, 5) + suffix)?.amounts[metric];
  if (prior == null) return null;
  const difference = amount - prior;
  return Number.isSafeInteger(difference) ? difference : null;
}

export function grossMarginPercent(revenue: number | null, cost: number | null) {
  return revenue !== null && revenue > 0 && cost !== null ? (revenue - cost) / revenue * 100 : null;
}
