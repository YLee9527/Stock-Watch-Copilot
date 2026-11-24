import type { MarketDataProvider } from "../MarketDataProvider";
import type {
  ChartInterval,
  ChartRequest,
  KLineSeries,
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
import { parseSinaKLines, parseSinaQuotes } from "./SinaParser";
import { toProviderSymbol } from "./symbolMapper";
import { SINA_CAPABILITY } from "../providerCapabilities";

export class SinaProvider implements MarketDataProvider {
  id = "sina" as const;
  name = "新浪财经";
  description = "新浪财经 HTTP 行情源";
  private requestTimeoutMs = 5000;
  capability = SINA_CAPABILITY;

  async getQuote(input: StockIdentity): Promise<ProviderResult<NormalizedQuote>> {
    const [result] = await this.getQuotes([input]);
    return result;
  }

  async getQuotes(inputs: StockIdentity[]): Promise<ProviderResult<NormalizedQuote>[]> {
    if (inputs.length === 0) {
      return [];
    }

    const supportedInputs: StockIdentity[] = [];
    const unsupported = new Map<string, ProviderResult<NormalizedQuote>>();
    const providerSymbols: string[] = [];

    for (const input of inputs) {
      try {
        providerSymbols.push(toProviderSymbol(input, this.id));
        supportedInputs.push(input);
      } catch (error) {
        unsupported.set(
          identityKey(input),
          failure(createProviderError(
            input,
            this.id,
            "quote",
            "unsupported_market",
            error instanceof Error ? error.message : "Unsupported market"
          ))
        );
      }
    }

    if (supportedInputs.length === 0) {
      return inputs.map((input) => unsupported.get(identityKey(input))!);
    }

    const url = `https://hq.sinajs.cn/list=${providerSymbols.join(",")}`;

    try {
      const response = await fetchMarketText({
        url,
        timeoutMs: this.requestTimeoutMs,
        headers: [
          { name: "Referer", value: "https://finance.sina.com.cn/" },
          { name: "User-Agent", value: "Mozilla/5.0" }
        ]
      });

      if (response.statusCode < 200 || response.statusCode >= 300) {
        const failed = new Map(supportedInputs.map((input) => [
          identityKey(input),
          failure<NormalizedQuote>(createProviderError(input, this.id, "quote", httpErrorCode(response.statusCode), `新浪财经 HTTP ${response.statusCode}`))
        ]));
        return inputs.map((input) => unsupported.get(identityKey(input)) ?? failed.get(identityKey(input))!);
      }

      const parsed = new Map(parseSinaQuotes(response.text, supportedInputs).map((quote) => [identityKey(quote), quoteResult(quote)]));
      return inputs.map((input) => unsupported.get(identityKey(input)) ?? parsed.get(identityKey(input))!);
    } catch (error) {
      const message = error instanceof Error ? error.message : "新浪财经 request failed";
      const failed = new Map(supportedInputs.map((input) => [
        identityKey(input),
        failure<NormalizedQuote>(createProviderError(input, this.id, "quote", classifyRequestError(error), message))
      ]));
      return inputs.map((input) => unsupported.get(identityKey(input)) ?? failed.get(identityKey(input))!);
    }
  }

  async getChartSeries(input: StockIdentity, request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>> {
    if (request.kind !== "kline") {
      return failure(createProviderError(input, this.id, "chart", "unsupported_capability", "新浪财经暂不支持分时数据"));
    }
    if (input.market !== "SH" && input.market !== "SZ" && input.market !== "BJ" && input.market !== "ETF") {
      return failure(createProviderError(input, this.id, "chart", "unsupported_market", `新浪财经 K line does not support ${input.market}`));
    }

    const providerSymbol = toProviderSymbol(input, this.id);
    const limit = Math.max(1, Math.min(request.interval === "1d" ? 270 : 240, Math.round(request.limit)));
    const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${providerSymbol}&scale=${toSinaScale(request.interval)}&ma=no&datalen=${limit}`;

    try {
      const response = await fetchMarketText({
        url,
        timeoutMs: this.requestTimeoutMs,
        headers: [
          { name: "Referer", value: "https://finance.sina.com.cn/" },
          { name: "User-Agent", value: "Mozilla/5.0" }
        ]
      });
      if (response.statusCode < 200 || response.statusCode >= 300) {
        return failure(createProviderError(input, this.id, "chart", httpErrorCode(response.statusCode), `新浪财经 K line HTTP ${response.statusCode}`));
      }
      return parseSinaKLines(response.text, input, request.interval);
    } catch (error) {
      const message = error instanceof Error ? error.message : "新浪财经 K line request failed";
      return failure(createProviderError(input, this.id, "chart", classifyRequestError(error), message));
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

function quoteResult(quote: NormalizedQuote): ProviderResult<NormalizedQuote> {
  return quote.status === "ok"
    ? success(quote)
    : failure(createProviderError(quote, "sina", "quote", errorCodeFromQuote(quote), quote.errorMessage ?? "新浪财经 quote unavailable"));
}

function identityKey(input: StockIdentity): string {
  return `${input.market}:${input.symbol.toUpperCase()}`;
}

export function toSinaScale(interval: ChartInterval): 5 | 15 | 30 | 60 | 240 | 1200 | 7200 {
  switch (interval) {
    case "5m": return 5;
    case "15m": return 15;
    case "30m": return 30;
    case "60m": return 60;
    case "1d": return 240;
    case "1w": return 1200;
    case "1mo": return 7200;
  }
}
