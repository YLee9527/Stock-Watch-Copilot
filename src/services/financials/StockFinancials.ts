import { normalizeExternalUrl } from "../information/externalUrl";

export const financialStatements = {
  income: ["revenue", "cost", "netProfit"],
  balance: ["assets", "liabilities", "equity"],
  cash: ["operatingCashFlow", "investingCashFlow", "financingCashFlow"]
} as const;

type FinancialMetric = (typeof financialStatements)[keyof typeof financialStatements][number];
export type FinancialReport = {
  end: string;
  original: string | null;
  amounts: Record<FinancialMetric, number | null>;
};

const metrics = [...financialStatements.income, ...financialStatements.balance, ...financialStatements.cash];
const columns = ["security", "period_end", "source_url", ...metrics];
export const financialCsvHeader = columns.join(",");
export const maxFinancialCsvBytes = 256 * 1024;
const maxReports = 160;

const previousQuarter: Readonly<Record<string, string>> = {
  "06-30": "03-31", "09-30": "06-30", "12-31": "09-30"
};

function parseCsvRow(line: string): string[] {
  if (line.length > 4096) throw new Error("Long row");
  return line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((value) => {
    const cell = value.trim();
    if (!cell.includes('"')) return cell;
    if (!/^"(?:[^"]|"")*"$/.test(cell)) throw new Error("Invalid quoted cell");
    return cell.slice(1, -1).replace(/""/g, '"').trim();
  });
}

function toCents(raw: string) {
  if (!raw) return null;
  const parsed = /^(-?)(\d{1,14})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!parsed) throw new Error("Expected CNY amount");
  const cents = (Number(parsed[2]) * 100 + Number((parsed[3] ?? "").padEnd(2, "0"))) * (parsed[1] ? -1 : 1);
  if (!Number.isSafeInteger(cents)) throw new Error("Amount out of range");
  return cents;
}

export function parseFinancialCsv(text: string, instrument: string): FinancialReport[] {
  if (new TextEncoder().encode(text).byteLength > maxFinancialCsvBytes) throw new Error("CSV too large");
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2 || lines.length > maxReports + 1) throw new Error("Invalid number of reports");
  const header = parseCsvRow(lines[0]);
  if (header.length !== columns.length || columns.some((name, index) => name !== header[index])) {
    throw new Error("Invalid CSV header");
  }

  const seen = new Set<string>();
  return lines.slice(1).map((line) => {
    const row = parseCsvRow(line);
    const [security, end, source] = row;
    if (row.length !== columns.length || security !== instrument || !/^(?:19|20)\d\d-(?:03-31|06-30|09-30|12-31)$/.test(end) || seen.has(end)) {
      throw new Error("Invalid security, period, or duplicate report");
    }
    seen.add(end);
    const original = source ? normalizeExternalUrl(new URL(source).href, source) : null;
    if (source && !original) throw new Error("Unsupported source URL");
    const amounts = Object.fromEntries(metrics.map((metric, index) => [metric, toCents(row[index + 3])])) as FinancialReport["amounts"];
    if (Object.values(amounts).every((amount) => amount === null)) throw new Error("Missing financial amounts");
    return { end, original, amounts };
  }).sort((a, b) => b.end.localeCompare(a.end));
}

function storageKey(instrument: string) {
  return `stock-watch-financial-reports-v1:${instrument}`;
}

export function loadFinancialReports(instrument: string): FinancialReport[] {
  try {
    const csv = localStorage.getItem(storageKey(instrument));
    return csv ? parseFinancialCsv(csv, instrument) : [];
  } catch {
    return [];
  }
}

function formatCents(value: number | null) {
  if (value === null) return "";
  const positive = Math.abs(value);
  const cents = String(positive % 100).padStart(2, "0");
  return `${value < 0 ? "-" : ""}${Math.floor(positive / 100)}.${cents}`;
}

export function saveFinancialReports(instrument: string, reports: FinancialReport[]): FinancialReport[] {
  const merged = new Map(loadFinancialReports(instrument).map((report) => [report.end, report]));
  for (const report of reports) merged.set(report.end, report);
  const rows = Array.from(merged.values(), ({ end, original, amounts }) => [
    instrument, end, original ? '"' + original.replace(/"/g, '""') + '"' : "",
    ...metrics.map((metric) => formatCents(amounts[metric]))
  ].join(","));
  const csv = [financialCsvHeader, ...rows].join("\n");
  const validated = parseFinancialCsv(csv, instrument);
  localStorage.setItem(storageKey(instrument), csv);
  return validated;
}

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
