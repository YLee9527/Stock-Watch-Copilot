import { canUseTauriTransport, fetchMarketText } from "../market/marketTransport";
import { financialStatements, type FinancialMetric, type FinancialReport, type FinancialStatement } from "./StockFinancials";

const endpoint = "https://datacenter-web.eastmoney.com/api/data/v1/get";
const financialPage = "https://emweb.securities.eastmoney.com/pc_hsf10/pages/index.html";
const cacheKey = "stock-watch-eastmoney-financials-v1";
const cacheTtl = 30 * 60 * 1000;
const timeoutMs = 8000;
const periodEnd = /^(?:19|20)\d{2}-(?:03-31|06-30|09-30|12-31)$/;
const noticeId = /^AN\d+$/;
const kinds = Object.keys(financialStatements) as FinancialStatement[];

const companyTypes = new Map([["1", "S"], ["2", "I"], ["3", "B"], ["4", "G"]]);
const tableNames: Record<FinancialStatement, string> = { income: "INCOME", balance: "BALANCE", cash: "CASHFLOW" };
const fields: Record<FinancialMetric, string> = {
  revenue: "TOTAL_OPERATE_INCOME", cost: "OPERATE_COST", netProfit: "PARENT_NETPROFIT",
  assets: "TOTAL_ASSETS", liabilities: "TOTAL_LIABILITIES", equity: "TOTAL_EQUITY",
  operatingCashFlow: "NETCASH_OPERATE", investingCashFlow: "NETCASH_INVEST", financingCashFlow: "NETCASH_FINANCE"
};
type Row = Record<string, unknown>;
type Table = { fetchedAt: number; rows: FinancialReport[] };
type Filings = Record<string, string>;
type CachedFinancials = {
  instrument: string;
  tables: Partial<Record<FinancialStatement, Table>>;
  filings?: Filings;
};
export type FinancialSnapshot = {
  reports: FinancialReport[];
  originalReports: Record<string, string>;
  stale: FinancialStatement[];
  unavailable: FinancialStatement[];
};

const inFlight = new Map<string, Promise<FinancialSnapshot>>();
const memory = new Map<string, CachedFinancials>();

export function eastmoneyFinancialSource(instrument: string) {
  const [, market, code] = instrument.split(":");
  const query = new URLSearchParams({ type: "web", code: market.toLowerCase() + code, color: "b" });
  return `${financialPage}?${query}#/cwfx`;
}

function readCache(): CachedFinancials[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(cacheKey) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isCachedFinancials) : [];
  } catch {
    return [];
  }
}

function isCachedFinancials(value: unknown): value is CachedFinancials {
  const entry = record(value);
  const tables = record(entry?.tables);
  if (typeof entry?.instrument !== "string" || !tables) return false;
  return kinds.every(kind => {
    if (!(kind in tables)) return true;
    const table = record(tables[kind]);
    return table && typeof table.fetchedAt === "number" && Array.isArray(table.rows) && table.rows.every((item: unknown) => {
      const report = record(item);
      const amounts = record(report?.amounts);
      return typeof report?.end === "string" && periodEnd.test(report.end) && amounts !== undefined &&
        Object.entries(amounts).every(([metric, cents]) =>
          financialStatements[kind].some(allowed => allowed === metric) && Number.isSafeInteger(cents));
    });
  });
}

function saveCache(value: CachedFinancials) {
  memory.delete(value.instrument);
  memory.set(value.instrument, value);
  if (memory.size > 24) {
    const oldest = memory.keys().next().value;
    if (oldest) memory.delete(oldest);
  }
  try {
    const entries = readCache().filter(entry => entry.instrument !== value.instrument);
    localStorage.setItem(cacheKey, JSON.stringify([value, ...entries].slice(0, 24)));
  } catch {
    // A storage failure still leaves the last usable data in memory.
  }
}

function mergeSnapshot(cache: CachedFinancials, stale: FinancialStatement[] = [], unavailable: FinancialStatement[] = []): FinancialSnapshot {
  const reports = new Map<string, FinancialReport>();
  for (const kind of kinds) {
    const table = cache.tables[kind];
    if (!table) continue;
    for (const { end, amounts } of table.rows) {
      const merged = reports.get(end) ?? { end, amounts: {} };
      Object.assign(merged.amounts, amounts);
      reports.set(end, merged);
    }
  }
  const symbol = cache.instrument.slice(-6);
  const originalReports = Object.fromEntries(Object.entries(cache.filings ?? {})
    .filter(([end, id]) => periodEnd.test(end) && noticeId.test(id))
    .map(([end, id]) => [end, `https://data.eastmoney.com/notices/detail/${symbol}/${id}.html`]));
  return { reports: [...reports.values()].sort((a, b) => b.end.localeCompare(a.end)), originalReports, stale, unavailable };
}

function record(value: unknown): Row | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}

async function requestRows(name: string, columns: string[], security: string, instrument: string): Promise<Row[]> {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({
    reportName: name, columns: columns.join(","), filter: `(SECUCODE="${security}")`,
    pageNumber: "1", pageSize: "200", source: "WEB", client: "WEB"
  }).toString();
  if (columns.includes("REPORT_DATE")) {
    url.searchParams.set("sortColumns", "REPORT_DATE");
    url.searchParams.set("sortTypes", "-1");
  }
  const response = canUseTauriTransport()
    ? await fetchMarketText({ url: url.href, timeoutMs, headers: [{ name: "Referer", value: eastmoneyFinancialSource(instrument).split("#")[0] }] })
    : await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
      .then(async result => ({ statusCode: result.status, text: await result.text() }));
  if (response.statusCode !== 200) throw new Error("Eastmoney financial HTTP error");
  const payload = record(JSON.parse(response.text.replace(/^\uFEFF/, "")));
  const result = record(payload?.result);
  if (payload?.success === false && payload.code === 9201 && payload.result === null) return [];
  if (payload?.success !== true || !result || !Array.isArray(result.data) || result.data.length > 200) {
    throw new Error("Invalid Eastmoney financial response");
  }
  return result.data.map((item: unknown) => {
    const row = record(item);
    if (row?.SECUCODE !== security) throw new Error("Eastmoney financial issuer mismatch");
    return row;
  });
}

function asCents(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const cents = Math.round(Math.abs(value) * 100) * Math.sign(value);
  return Number.isSafeInteger(cents) ? cents : undefined;
}

function reportEnd(row: Row) {
  return typeof row.REPORT_DATE === "string" ? row.REPORT_DATE.slice(0, 10) : "";
}

async function fetchTable(kind: FinancialStatement, company: string, security: string, instrument: string): Promise<Table> {
  const specializedIncome = kind === "income" && company !== "G";
  const metrics = specializedIncome ? ["revenue", "netProfit"] as const : financialStatements[kind];
  const providerFields = metrics.map(metric => metric === "revenue" && specializedIncome ? "OPERATE_INCOME" : fields[metric]);
  const rows = await requestRows(`RPT_F10_FINANCE_${company}${tableNames[kind]}`, [
    "SECUCODE", "REPORT_DATE", "CURRENCY", ...providerFields
  ], security, instrument);
  const seen = new Set<string>();
  const reports: FinancialReport[] = [];
  for (const row of rows) {
    const end = reportEnd(row);
    if (!periodEnd.test(end)) throw new Error("Invalid financial reporting period");
    if (row.CURRENCY !== "CNY") continue;
    if (seen.has(end)) throw new Error("Ambiguous duplicate financial reporting period");
    seen.add(end);
    const amounts: FinancialReport["amounts"] = {};
    metrics.forEach((metric, index) => {
      const cents = asCents(row[providerFields[index]]);
      if (cents !== undefined) amounts[metric] = cents;
    });
    if (Object.keys(amounts).length) reports.push({ end, amounts });
  }
  if (rows.some(row => row.CURRENCY === "CNY") && !reports.length) throw new Error("Missing expected financial fields");
  return { fetchedAt: Date.now(), rows: reports };
}

async function fetchFilings(security: string, instrument: string): Promise<Filings> {
  const rows = await requestRows("RPT_PCF10_ORIG_REPORT", ["SECUCODE", "REPORT_DATE", "PUBLISH_SITUATIONS"], security, instrument);
  const ids: Record<string, string> = {};
  for (const row of rows) {
    const id = row.PUBLISH_SITUATIONS;
    const end = reportEnd(row);
    if (typeof id === "string" && noticeId.test(id) && periodEnd.test(end) && !ids[end]) ids[end] = id;
  }
  return ids;
}

async function refreshData(instrument: string, cached: CachedFinancials): Promise<FinancialSnapshot> {
  const [, market, code] = instrument.split(":");
  const security = `${code}.${market}`;
  const filingsRequest = fetchFilings(security, instrument).catch(() => cached.filings);
  const companies = await requestRows("RPT_F10_PUBLIC_COMPANYTPYE", ["SECUCODE", "COMPANY_TYPE"], security, instrument).catch(() => null);
  if (companies === null) {
    return mergeSnapshot(cached, kinds.filter(kind => cached.tables[kind]?.rows.length), kinds.filter(kind => !cached.tables[kind]?.rows.length));
  }
  const companyValue = companies[0]?.COMPANY_TYPE;
  const company = typeof companyValue === "string" ? companyTypes.get(companyValue) : undefined;
  const tables = await Promise.all(kinds.map(async (kind) => {
    if (!companies.length) return { fetchedAt: Date.now(), rows: [] };
    if (!company) return null;
    return fetchTable(kind, company, security, instrument).catch(() => null);
  }));
  const stale: FinancialStatement[] = [];
  const unavailable: FinancialStatement[] = [];
  const next: CachedFinancials = { ...cached, tables: { ...cached.tables }, filings: await filingsRequest };
  kinds.forEach((kind, index) => {
    const table = tables[index];
    if (table && (table.rows.length || !cached.tables[kind]?.rows.length)) {
      next.tables[kind] = table;
    } else if (cached.tables[kind]?.rows.length) {
      stale.push(kind);
    } else {
      unavailable.push(kind);
    }
  });
  saveCache(next);
  return mergeSnapshot(next, stale, unavailable);
}

export function loadEastmoneyFinancials(instrument: string, force = false): Promise<FinancialSnapshot> {
  if (!/^CN:(?:SH|SZ|BJ):\d{6}$/.test(instrument)) return Promise.reject(new Error("Unsupported financial issuer"));
  const running = inFlight.get(instrument);
  if (running) return running;
  const cached = memory.get(instrument) ?? readCache().find(entry => entry.instrument === instrument)
    ?? { instrument, tables: {} };
  const now = Date.now();
  if (!force && kinds.every(kind => now - (cached.tables[kind]?.fetchedAt ?? 0) < cacheTtl)) {
    return Promise.resolve(mergeSnapshot(cached));
  }
  const pending = refreshData(instrument, cached).finally(() => inFlight.delete(instrument));
  inFlight.set(instrument, pending);
  return pending;
}
