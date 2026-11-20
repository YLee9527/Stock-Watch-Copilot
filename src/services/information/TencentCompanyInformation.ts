import type { CompanyInformationItem, CompanyInformationKind, StockIdentity } from "../../types/domain";
import { toAshareInstrumentId } from "../market/securityIdentity";
import { normalizeExternalUrl } from "./externalUrl";

const origin = "https://gu.qq.com";
const apiBase = "https://proxy.finance.qq.com/ifzqgtimg/appstock";
const limit = 20;
const categories = {
  companyNews: { tab: "news", variable: "finance_notice", path: "news/info/search", params: { type: "2" } },
  companyAnnouncement: { tab: "notice", variable: "finance_notice", path: "news/info/search", params: { type: "0", _appver: "1.0" } },
  researchReport: { tab: "yjbg", variable: "gg_yjbg", path: "app/investRate/getReport", params: {} }
} satisfies Record<CompanyInformationKind, { tab: string; variable: string; path: string; params: Record<string, string> }>;

function qualifiedSymbol(input: StockIdentity): string {
  return `${input.market.toLowerCase()}${input.symbol.trim()}`;
}

export function tencentCompanyRequest(input: StockIdentity, kind: CompanyInformationKind) {
  if (!toAshareInstrumentId(input) || (input.market !== "SH" && input.market !== "SZ")) return null;
  const { tab, variable, path, params } = categories[kind];
  const symbol = qualifiedSymbol(input);
  const overviewUrl = `${origin}/${symbol}/gp/${tab}`;
  const query = new URLSearchParams({ page: "1", symbol, n: String(limit), _var: variable });
  for (const [name, value] of Object.entries(params)) query.set(name, value);
  return { url: `${apiBase}/${path}?${query}`, referer: overviewUrl, overviewUrl };
}

type TencentRow = { id?: unknown; symbol?: unknown; title?: unknown; time?: unknown; url?: unknown; typeStr?: unknown };

export function parseTencentCompanyInformation(text: string, input: StockIdentity, kind: CompanyInformationKind): CompanyInformationItem[] {
  // Tencent wraps its JSON in a named assignment. Strip the wrapper without executing it.
  const prefix = new RegExp(`^\\s*(?:var\\s+)?${categories[kind].variable}\\s*=\\s*`);
  if (!prefix.test(text)) throw new Error("Invalid Tencent company information response");
  const payload: { code?: unknown; data?: { data?: unknown } } | null = JSON.parse(text.replace(prefix, "").replace(/;\s*$/, ""));
  const rows = payload?.data?.data;
  if (payload?.code !== 0 || !Array.isArray(rows)) throw new Error("Invalid Tencent company information response");

  const symbol = qualifiedSymbol(input);
  const seen = new Set<string>();
  const items: CompanyInformationItem[] = [];
  for (const row of rows.slice(0, limit) as (TencentRow | null)[]) {
    if (row?.symbol !== symbol || typeof row.id !== "string" || !/^[a-zA-Z0-9]+$/.test(row.id) || seen.has(row.id)) continue;
    if (typeof row.title !== "string" || !row.title.trim() || typeof row.time !== "string" || !/^\d{4}-\d{2}-\d{2}(?: |$)/.test(row.time)) continue;
    seen.add(row.id);

    const title = row.title.trim();
    const url = kind === "companyAnnouncement"
      ? `${origin}/${symbol}/gp/notice/${row.id}`
      : `${origin}/resources/shy/news/detail-v2/index.html#/?id=${row.id}&s=b`;
    items.push({
      kind, title, sourceName: "腾讯财经",
      url: normalizeExternalUrl(kind === "companyNews" && typeof row.url === "string" ? row.url : null, origin) ?? url,
      publishedAt: kind === "companyNews" ? row.time.slice(0, 16) : row.time.slice(0, 10),
      organization: kind === "researchReport" ? /^【([^】]+)】/.exec(title)?.[1] ?? null : null,
      reportType: kind === "researchReport" && typeof row.typeStr === "string" ? row.typeStr.trim() || null : null,
      summary: "", relevance: null, analyst: null
    });
  }
  if (rows.length && !items.length) throw new Error("No valid Tencent company information rows");
  return items;
}
