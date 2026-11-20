import type { CompanyInformationItem, CompanyInformationKind, StockIdentity } from "../../types/domain";
import { getLocalDate } from "../market/barTime";
import { toAshareInstrumentId } from "../market/securityIdentity";
import { normalizeExternalUrl } from "./externalUrl";

const name = "东方财富";
const dataOrigin = "https://data.eastmoney.com";
const limit = 20;

export function eastmoneyCompanyRequest(input: StockIdentity, kind: CompanyInformationKind, now: Date) {
  if (!toAshareInstrumentId(input) || !["SH", "SZ"].includes(input.market)) return null;
  const symbol = input.symbol.trim();
  const market = input.market === "SH" ? "1" : "0";
  const referer = `https://quote.eastmoney.com/${input.market.toLowerCase()}${symbol}.html`;
  if (kind === "companyNews") {
    const url = new URL("https://np-listapi.eastmoney.com/comm/web/getListInfo");
    url.search = new URLSearchParams({ cfh: "1", client: "web", mTypeAndCode: `${market}.${symbol}`, type: "1", pageSize: String(limit) }).toString();
    return { url: url.href, referer, overviewUrl: `https://so.eastmoney.com/news/s?keyword=${symbol}` };
  }
  if (kind === "companyAnnouncement") {
    const url = new URL("https://np-anotice-stock.eastmoney.com/api/security/ann");
    url.search = new URLSearchParams({ page_size: String(limit), page_index: "1", market_code: market, stock_list: symbol, client_source: "web" }).toString();
    return { url: url.href, referer, overviewUrl: `${dataOrigin}/notices/stock/${symbol}.html` };
  }
  const endTime = getLocalDate(now, "Asia/Shanghai");
  const from = new Date(`${endTime}T00:00:00Z`);
  from.setUTCFullYear(from.getUTCFullYear() - 1);
  const url = new URL("https://reportapi.eastmoney.com/report/list");
  url.search = new URLSearchParams({
    beginTime: from.toISOString().slice(0, 10), endTime,
    pageNo: "1", pageSize: String(limit), qType: "0", code: symbol,
    fields: "orgSName,encodeUrl,title,publishDate"
  }).toString();
  return { url: url.href, referer, overviewUrl: `${dataOrigin}/report/${symbol}.html` };
}

type Row = Record<string, unknown>;
function record(value: unknown): Row | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}

function field(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

export function parseEastmoneyCompanyInformation(text: string, symbol: string, kind: CompanyInformationKind): CompanyInformationItem[] {
  const payload = record(JSON.parse(text));
  const data = record(payload?.data);
  const rows = kind === "researchReport" ? payload?.data : data?.list;
  if (!Array.isArray(rows) || (kind === "companyNews" && String(payload?.code) !== "1")
      || (kind === "companyAnnouncement" && payload?.success !== true && String(payload?.success) !== "1")) {
    throw new Error("Invalid Eastmoney company information response");
  }
  const items: CompanyInformationItem[] = [];
  const seen = new Set<string>();
  for (const value of rows.slice(0, limit)) {
    const row = record(value);
    if (!row) continue;
    const title = field(kind === "companyNews" ? row.Art_Title : row.title);
    const date = field(kind === "companyNews" ? row.Art_ShowTime : kind === "companyAnnouncement" ? row.notice_date : row.publishDate);
    if (!title || !date || !/^\d{4}-\d{2}-\d{2}(?:\b|T)/.test(date)) continue;

    let rawUrl: string | null = null;
    if (kind === "companyNews") {
      // The listing returns some article URLs with an HTTP scheme; open their HTTPS counterparts.
      rawUrl = (field(row.Art_Url) ?? field(row.Art_OriginUrl))?.replace(/^http:/, "https:") ?? null;
    } else if (kind === "companyAnnouncement") {
      if (!Array.isArray(row.codes) || !row.codes.some(code => record(code)?.stock_code === symbol)) continue;
      const id = field(row.art_code);
      if (id && /^AN\d+$/.test(id)) rawUrl = `${dataOrigin}/notices/detail/${symbol}/${id}.html`;
    } else {
      const id = field(row.encodeUrl);
      if (id) rawUrl = `${dataOrigin}/report/zw_stock.jshtml?${new URLSearchParams({ encodeUrl: id })}`;
    }
    const url = normalizeExternalUrl(rawUrl, dataOrigin);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    items.push({
      kind, title, url, sourceName: name,
      publishedAt: kind === "companyNews" ? date.replace("T", " ").slice(0, 16) : date.slice(0, 10),
      organization: kind === "researchReport" ? field(row.orgSName) : null,
      summary: "", relevance: null, reportType: null, analyst: null
    });
  }
  if (rows.length && !items.length) throw new Error("No valid Eastmoney company information rows");
  return items;
}
