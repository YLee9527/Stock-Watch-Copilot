import type { MarketDataProvider } from "../MarketDataProvider";
import type {
  ChartRequest,
  MarketProviderSettings,
  NormalizedChartSeries,
  NormalizedQuote,
  ProviderHealth,
  ProviderResult,
  StockIdentity
} from "../../../types/domain";
import { fetchMarketText } from "../marketTransport";
import {
  classifyRequestError,
  createProviderError,
  errorCodeFromQuote,
  failure,
  httpErrorCode,
  success
} from "./providerUtils";
import { parseTencentQuotes } from "./TencentParser";
import { cardIntradaySession, completeIntraday } from "../cardIntradaySession";
import { parseTencentIntraday } from "./TencentIntradayParser";
import { toProviderSymbol } from "./symbolMapper";
import { asRow, bar, chinaSymbol, ChinaWebError, fetchChinaWeb, lineSeries } from "./chinaWebMarket";
import { TENCENT_CAPABILITY } from "../providerCapabilities";

export class TencentProvider implements MarketDataProvider {
  id = "tencent" as const;
  name = "行情源T";
  description = "行情源T HTTP 行情源";
  private requestTimeoutMs = 5000;
  capability = TENCENT_CAPABILITY;

  async getQuote(input: StockIdentity): Promise<ProviderResult<NormalizedQuote>> {
    const [result] = await this.getQuotes([input]);
    return result;
  }

  async getQuotes(inputs: StockIdentity[]): Promise<ProviderResult<NormalizedQuote>[]> {
    if (inputs.length === 0) {
      return [];
    }

    const providerSymbols = inputs.map((input) => toProviderSymbol(input, this.id));
    const url = `https://qt.gtimg.cn/q=${providerSymbols.join(",")}`;

    try {
      const response = await fetchMarketText({
        url,
        timeoutMs: this.requestTimeoutMs,
        headers: [{ name: "User-Agent", value: "Mozilla/5.0" }]
      });

      if (response.statusCode < 200 || response.statusCode >= 300) {
        return inputs.map((input) => failure(createProviderError(
          input,
          this.id,
          "quote",
          httpErrorCode(response.statusCode),
          `行情源T HTTP ${response.statusCode}`
        )));
      }

      return parseTencentQuotes(response.text, inputs).map((quote) =>
        quote.status === "ok"
          ? success(quote)
          : failure(createProviderError(quote, this.id, "quote", errorCodeFromQuote(quote), quote.errorMessage ?? "行情源T quote unavailable"))
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "行情源T request failed";
      return inputs.map((input) => failure(createProviderError(input, this.id, "quote", classifyRequestError(error), message)));
    }
  }

  async getChartSeries(input: StockIdentity, request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>> {
    if (request.kind === "kline") return this.loadDaily(input, request);
    if (input.market === "FUTURES") {
      return failure(createProviderError(input, this.id, "chart", "unsupported_market", "行情源T暂不支持期货分时"));
    }
    const session = cardIntradaySession(input);
    let best: ProviderResult<NormalizedChartSeries> = failure(createProviderError(input, this.id, "chart", "not_found", "分时数据未返回"));
    for (const endpoint of ["minute", "day"]) {
      try {
        const response = await fetchMarketText({
          url: `https://web.ifzq.gtimg.cn/appstock/app/${endpoint}/query?code=${encodeURIComponent(toProviderSymbol(input, this.id))}`,
          timeoutMs: this.requestTimeoutMs,
          headers: [{ name: "Referer", value: "https://gu.qq.com/" }],
        });
        if (response.statusCode < 200 || response.statusCode >= 300) {
          if (!best.ok) best = failure(createProviderError(input, this.id, "chart", httpErrorCode(response.statusCode), `分时 HTTP ${response.statusCode}`));
          continue;
        }
        const result = parseTencentIntraday(response.text, input, session.date);
        if (result.ok) {
          if (!best.ok || result.data.tradingDate === session.date && (best.data.kind !== "intraday" || best.data.tradingDate !== session.date || result.data.updatedAt >= best.data.updatedAt)) best = result;
          if (result.data.tradingDate === session.date && (session.phase !== "afterClose" || completeIntraday(result.data, session))) return result;
        } else if (!best.ok) best = result;
      } catch (error) {
        if (!best.ok) best = failure(createProviderError(input, this.id, "chart", classifyRequestError(error), error instanceof Error ? error.message : "分时请求失败"));
      }
    }
    return best;
  }

  private async loadDaily(input: StockIdentity, request: Extract<ChartRequest, { kind: "kline" }>): Promise<ProviderResult<NormalizedChartSeries>> {
    if (!chinaSymbol(input)) return failure(createProviderError(input, this.id, "chart", "unsupported_market", "行情源T日 K 线仅支持沪深京股票和场内 ETF"));
    if (request.interval !== "1d") return failure(createProviderError(input, this.id, "chart", "unsupported_capability", "行情源T当前仅支持日 K 线周期"));
    const key = toProviderSymbol(input, this.id);
    const limit = Math.min(240, Math.max(1, Math.floor(request.limit)));
    const params = new URLSearchParams({ param: `${key},day,,,${limit}` });
    try {
      const raw = await fetchChinaWeb(
        `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?${params}`,
        "https://gu.qq.com/", this.requestTimeoutMs
      );
      const payload = asRow(JSON.parse(raw));
      const rows = asRow(asRow(payload?.data)?.[key])?.day;
      const series = payload?.code === 0 && Array.isArray(rows) ? lineSeries(input, this.id, key, "1d", rows.map(row => {
        if (!Array.isArray(row) || typeof row[0] !== "string") return null;
        const [date, open, close, high, low, volume] = row;
        return bar(input, "1d", date, [open, high, low, close, volume], 100);
      }), limit) : null;
      return series ? success(series) : failure(createProviderError(input, this.id, "chart", "not_found", "行情源T未返回不复权日 K 线"));
    } catch (error) {
      return failure(createProviderError(input, this.id, "chart", error instanceof ChinaWebError ? error.code : classifyRequestError(error), String(error)));
    }
  }

  async healthCheck(): Promise<ProviderHealth> {
    return {
      providerId: this.id,
      status: "unknown",
      checkedAt: new Date().toISOString(),
      message: "Checked during quote refresh"
    };
  }

  configure(settings: MarketProviderSettings): void {
    this.requestTimeoutMs = settings.requestTimeoutMs;
  }
}
