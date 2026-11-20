import type {
  AiNewsSnapshot,
  CompanyInformationItem,
  CompanyInformationProviderId,
  CompanyInformationKind,
  CompanyInformationSnapshot,
  CompanyInformationSourceSnapshot,
  StockIdentity
} from "../../types/domain";
import { fetchMarketText, type MarketTextRequest, type MarketTextResponse } from "../market/marketTransport";
import {
  parseSinaCompanyAnnouncements,
  parseSinaCompanyNews,
  parseSinaResearchReports
} from "./SinaCompanyInformationParser";
import { eastmoneyCompanyRequest, parseEastmoneyCompanyInformation } from "./EastmoneyCompanyInformation";
import { parseTencentCompanyInformation, tencentCompanyRequest } from "./TencentCompanyInformation";
import { parseTonghuashunCompanyInformation, tonghuashunCompanyRequest } from "./TonghuashunCompanyInformation";
import { normalizeExternalUrl } from "./externalUrl";
import { SINA_CAPABILITY, supportsProviderFeature } from "../market/providerCapabilities";

const KINDS: CompanyInformationKind[] = ["companyNews", "companyAnnouncement", "researchReport"];
const DEFAULT_TTL_MS = 15 * 60 * 1000;

type CompanyInformationEndpoint = { url: string; referer: string; overviewUrl: string };
const adapters = {
  sina: {
    request: sinaCompanyRequest,
    parse: (text, input, kind, url) => parseResponse(kind, text, url)
  },
  eastmoney: {
    request: eastmoneyCompanyRequest,
    parse: (text, input, kind) => parseEastmoneyCompanyInformation(text, input.symbol.trim(), kind)
  },
  tencent: { request: tencentCompanyRequest, parse: parseTencentCompanyInformation },
  tonghuashun: {
    request: tonghuashunCompanyRequest,
    parse: (text, input, kind) => parseTonghuashunCompanyInformation(text, kind)
  }
} satisfies Record<CompanyInformationProviderId, {
  request: (input: StockIdentity, kind: CompanyInformationKind, now: Date) => CompanyInformationEndpoint | null;
  parse: (text: string, input: StockIdentity, kind: CompanyInformationKind, url: string) => CompanyInformationItem[];
}>;

type CachedSource = {
  fetchedAt: string;
  items: CompanyInformationItem[];
  overviewUrl: string;
};

type ServiceOptions = {
  fetchText?: (request: MarketTextRequest) => Promise<MarketTextResponse>;
  now?: () => Date;
  ttlMs?: number;
  provider?: CompanyInformationProviderId;
};

export class CompanyInformationService {
  private readonly cache = new Map<string, CachedSource>();
  private readonly fetchText: (request: MarketTextRequest) => Promise<MarketTextResponse>;
  private readonly now: () => Date;
  private readonly provider: CompanyInformationProviderId;
  private readonly ttlMs: number;

  constructor(options: ServiceOptions = {}) {
    this.fetchText = options.fetchText ?? fetchMarketText;
    this.now = options.now ?? (() => new Date());
    this.provider = options.provider ?? "sina";
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  }

  async loadSnapshot(input: StockIdentity, forceRefresh = false, maxItems = this.provider === "sina" ? 10 : 20): Promise<CompanyInformationSnapshot> {
    const createdAt = this.now().toISOString();
    if (this.provider === "sina" && !supportsProviderFeature(SINA_CAPABILITY, "companyInfo", input.market)) {
      return {
        ...input,
        createdAt,
        sources: Object.fromEntries(KINDS.map((kind) => [kind, unsupportedSource(kind)])) as CompanyInformationSnapshot["sources"]
      };
    }

    const loaded = await Promise.all(KINDS.map((kind) => this.loadSource(input, kind, forceRefresh)));
    return {
      ...input,
      createdAt,
      sources: Object.fromEntries(loaded.map(source => [
        source.kind, { ...source, items: source.items.slice(0, maxItems) }
      ])) as CompanyInformationSnapshot["sources"]
    };
  }

  private async loadSource(
    input: StockIdentity,
    kind: CompanyInformationKind,
    forceRefresh: boolean
  ): Promise<CompanyInformationSourceSnapshot> {
    const key = `${input.market}:${input.symbol.toUpperCase()}:${kind}`;
    const cached = this.cache.get(key);
    const now = this.now();
    if (!forceRefresh && cached && now.getTime() - Date.parse(cached.fetchedAt) < this.ttlMs) {
      return sourceSnapshot(kind, cached.items.length ? "fresh" : "empty", cached, null);
    }

    const adapter = adapters[this.provider];
    const endpoint = adapter.request(input, kind, now);
    if (!endpoint) return unsupportedSource(kind);
    try {
      const response = await this.fetchText({
        url: endpoint.url,
        timeoutMs: 5000,
        headers: [
          { name: "Referer", value: endpoint.referer },
          { name: "User-Agent", value: "Mozilla/5.0" }
        ]
      });
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new Error(`Company information HTTP ${response.statusCode}`);
      }
      const items = adapter.parse(response.text, input, kind, endpoint.url);
      const next: CachedSource = { fetchedAt: now.toISOString(), items, overviewUrl: endpoint.overviewUrl };
      this.cache.set(key, next);
      return sourceSnapshot(kind, items.length ? "fresh" : "empty", next, null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Company information request failed";
      return cached
        ? sourceSnapshot(kind, "cached", cached, message)
        : { kind, state: "error", fetchedAt: null, items: [], errorMessage: message, overviewUrl: normalizeExternalUrl(endpoint.overviewUrl, endpoint.overviewUrl) };
    }
  }
}

export function toAiNewsSnapshot(snapshot: CompanyInformationSnapshot): AiNewsSnapshot {
  const sources = KINDS.map((category) => snapshot.sources[category]);
  const items = sources.flatMap((source) => source.items.slice(0, 10).map((item) => ({
    category: item.kind,
    cacheState: source.state === "cached" ? "cached" as const : "fresh" as const,
    sourceName: item.sourceName,
    title: item.title,
    url: item.url,
    publishedAt: item.publishedAt,
    summary: item.summary,
    relevance: item.relevance
  })));
  const fetchedTimes = sources.map((source) => source.fetchedAt).filter((value): value is string => Boolean(value)).sort();
  return {
    hasNewsData: items.length > 0,
    newsDataUpdatedAt: fetchedTimes.at(-1) ?? null,
    unavailableReason: items.length ? null : "No company information data is available.",
    items,
    sources: sources.map((source) => ({
      category: source.kind,
      state: source.state,
      fetchedAt: source.fetchedAt,
      errorMessage: source.errorMessage
    }))
  };
}

function sinaCompanyRequest(input: StockIdentity, kind: CompanyInformationKind) {
  const url = sinaEndpoint(input, kind);
  return { url, overviewUrl: url, referer: "https://finance.sina.com.cn/" };
}

function sinaEndpoint(input: StockIdentity, kind: CompanyInformationKind): string {
  const symbol = input.symbol.replace(/\D/g, "");
  const prefixed = `${input.market.toLowerCase()}${symbol}`;
  switch (kind) {
    case "companyNews":
      return `https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_AllNewsStock/symbol/${prefixed}.phtml`;
    case "companyAnnouncement":
      return `https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_AllBulletin/stockid/${symbol}.phtml`;
    case "researchReport":
      return `https://stock.finance.sina.com.cn/stock/go.php/vReport_List/kind/search/index.phtml?symbol=${symbol}&t1=all`;
  }
}

function parseResponse(kind: CompanyInformationKind, html: string, endpoint: string): CompanyInformationItem[] {
  switch (kind) {
    case "companyNews": return parseSinaCompanyNews(html, endpoint);
    case "companyAnnouncement": return parseSinaCompanyAnnouncements(html, endpoint);
    case "researchReport": return parseSinaResearchReports(html, endpoint);
  }
}

function sourceSnapshot(
  kind: CompanyInformationKind,
  state: CompanyInformationSourceSnapshot["state"],
  cached: CachedSource,
  errorMessage: string | null
): CompanyInformationSourceSnapshot {
  return {
    kind,
    state,
    fetchedAt: cached.fetchedAt,
    items: cached.items,
    errorMessage,
    overviewUrl: normalizeExternalUrl(cached.overviewUrl, cached.overviewUrl)
  };
}

function unsupportedSource(kind: CompanyInformationKind): CompanyInformationSourceSnapshot {
  return { kind, state: "unsupported", fetchedAt: null, items: [], errorMessage: null, overviewUrl: null };
}

// AI input and selection retain their existing default. The detail page can select an independent cache.
export const companyInformationService = new CompanyInformationService();
export const companyInformationProviders = {
  sina: companyInformationService,
  eastmoney: new CompanyInformationService({ provider: "eastmoney" }),
  tencent: new CompanyInformationService({ provider: "tencent" }),
  tonghuashun: new CompanyInformationService({ provider: "tonghuashun" })
};
