import type { CompanyInformationItem, CompanyInformationKind, StockIdentity } from "../../types/domain";
import { getLocalDate } from "../market/barTime";
import { toAshareInstrumentId } from "../market/securityIdentity";
import { normalizeExternalUrl } from "./externalUrl";

const stockOrigin = "https://stockpage.10jqka.com.cn";
const newsOrigin = "https://news.10jqka.com.cn";
const limit = 20;
const timeZone = "Asia/Shanghai";
const chinaClock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const categories = {
  companyNews: { endpoint: `${newsOrigin}/timeline_web/web/v1/news/list/`, list: "newsList" },
  companyAnnouncement: { endpoint: `${stockOrigin}/stock_page/api/v1/stockpage/notices`, list: "noticeList" },
  researchReport: { endpoint: `${stockOrigin}/stock_page/api/v1/stockpage/reports`, list: "reportList" }
} as const;

export function tonghuashunCompanyRequest(input: StockIdentity, kind: CompanyInformationKind) {
  if (!toAshareInstrumentId(input) || (input.market !== "SH" && input.market !== "SZ")) return null;
  const code = input.symbol.trim();
  const marketId = input.market === "SH" ? "17" : "33";
  const overviewUrl = `${stockOrigin}/${code}/news/`;
  const url = new URL(categories[kind].endpoint);
  url.search = new URLSearchParams({ code, marketId, size: String(limit) }).toString();
  if (kind === "companyNews") url.searchParams.set("offset", "first");
  if (kind === "companyAnnouncement") url.searchParams.set("noticeCategory", "all");
  return { url: url.href, referer: overviewUrl, overviewUrl };
}

type TonghuashunRow = { title?: unknown; publishTime?: unknown; jumpUrl?: unknown; source?: unknown; author?: unknown; summary?: unknown };

function textField(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

export function parseTonghuashunCompanyInformation(text: string, kind: CompanyInformationKind): CompanyInformationItem[] {
  const payload: { status_code?: unknown; data?: Record<string, unknown> } | null = JSON.parse(text);
  const rows = payload?.data?.[categories[kind].list];
  if (payload?.status_code !== 0 || !Array.isArray(rows)) throw new Error("Invalid Tonghuashun company information response");

  const items: CompanyInformationItem[] = [];
  const seen = new Set<string>();
  for (const row of rows.slice(0, limit) as (TonghuashunRow | null)[]) {
    const title = textField(row?.title);
    if (!title || typeof row?.publishTime !== "number" || row.publishTime <= 0) continue;
    const date = new Date(row.publishTime);
    if (!Number.isFinite(date.getTime())) continue;
    const publishedDate = getLocalDate(date, timeZone);
    const publishedAt = kind === "companyNews" ? `${publishedDate} ${chinaClock.format(date)}` : publishedDate;
    const rawUrl = textField(row.jumpUrl)?.replace(/^http:/i, "https:");
    const normalizedUrl = normalizeExternalUrl(rawUrl, newsOrigin);
    const url = normalizedUrl?.startsWith(`${newsOrigin}/`) ? normalizedUrl : null;
    const key = url ?? `${title}:${publishedAt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      kind, title, publishedAt, url, sourceName: "同花顺",
      organization: kind === "researchReport" ? textField(row.source) : null,
      analyst: kind === "researchReport" ? textField(row.author) : null,
      summary: textField(row.summary) ?? "", relevance: null, reportType: null
    });
  }
  if (rows.length && !items.length) throw new Error("No valid Tonghuashun company information rows");
  return items;
}
