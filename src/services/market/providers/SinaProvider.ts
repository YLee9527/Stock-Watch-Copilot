import type { MarketDataProvider } from "../MarketDataProvider";
import type {
  MarketProviderSettings,
  KLineRequest,
  NormalizedKLineSeries,
  NormalizedQuote,
  ProviderCapability,
  ProviderHealth,
  StockIdentity
} from "../../../types/domain";
import { fetchMarketText } from "../marketTransport";
import { createErrorKLineSeries, createErrorQuote } from "./providerUtils";
import { parseSinaKLines, parseSinaQuotes } from "./SinaParser";
import { toProviderSymbol } from "./symbolMapper";

export class SinaProvider implements MarketDataProvider {
  id = "sina" as const;
  name = "行情源S";
  description = "行情源S HTTP 行情源";
  private requestTimeoutMs = 5000;
  capability: ProviderCapability = {
    supportsBatch: true,
    supportsKLine: true,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: false,
    supportsUS: false,
    supportsFutures: true,
    supportsRealtime: true,
    requiresApiKey: false,
    unofficial: true
  };

  async getQuote(input: StockIdentity): Promise<NormalizedQuote> {
    const [quote] = await this.getQuotes([input]);
    return quote;
  }

  async getQuotes(inputs: StockIdentity[]): Promise<NormalizedQuote[]> {
    if (inputs.length === 0) {
      return [];
    }

    const supportedInputs: StockIdentity[] = [];
    const unsupportedQuotes: NormalizedQuote[] = [];
    const providerSymbols: string[] = [];

    for (const input of inputs) {
      try {
        providerSymbols.push(toProviderSymbol(input, this.id));
        supportedInputs.push(input);
      } catch (error) {
        unsupportedQuotes.push(
          createErrorQuote(input, this.id, error instanceof Error ? error.message : "Unsupported market")
        );
      }
    }

    if (supportedInputs.length === 0) {
      return unsupportedQuotes;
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
        return mergeInputOrder(inputs, [
          ...unsupportedQuotes,
          ...supportedInputs.map((input) => createErrorQuote(input, this.id, `行情源S HTTP ${response.statusCode}`))
        ]);
      }

      return mergeInputOrder(inputs, [...parseSinaQuotes(response.text, supportedInputs), ...unsupportedQuotes]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "行情源S request failed";
      return mergeInputOrder(inputs, [
        ...supportedInputs.map((input) => createErrorQuote(input, this.id, message)),
        ...unsupportedQuotes
      ]);
    }
  }

  async getKLines(input: StockIdentity, request: KLineRequest): Promise<NormalizedKLineSeries> {
    if (input.market !== "SH" && input.market !== "SZ" && input.market !== "ETF") {
      return createErrorKLineSeries(input, this.id, request.interval, `行情源S K line does not support ${input.market}`);
    }

    const providerSymbol = toProviderSymbol(input, this.id);
    const limit = Math.max(1, Math.min(240, Math.round(request.limit)));
    const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${providerSymbol}&scale=${request.interval}&ma=no&datalen=${limit}`;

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
        return createErrorKLineSeries(input, this.id, request.interval, `行情源S K line HTTP ${response.statusCode}`);
      }
      return parseSinaKLines(response.text, input, request.interval);
    } catch (error) {
      return createErrorKLineSeries(
        input,
        this.id,
        request.interval,
        error instanceof Error ? error.message : "行情源S K line request failed"
      );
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

function mergeInputOrder(inputs: StockIdentity[], quotes: NormalizedQuote[]): NormalizedQuote[] {
  const byIdentity = new Map(quotes.map((quote) => [`${quote.market}:${quote.symbol.toUpperCase()}`, quote]));

  return inputs.map((input) => {
    const key = `${input.market}:${input.symbol.toUpperCase()}`;
    return byIdentity.get(key) ?? createErrorQuote(input, "sina", "行情源S quote unavailable");
  });
}
