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
import { parseTencentQuotes } from "./TencentParser";
import { toProviderSymbol } from "./symbolMapper";

export class TencentProvider implements MarketDataProvider {
  id = "tencent" as const;
  name = "行情源T";
  description = "行情源T HTTP 行情源";
  private requestTimeoutMs = 5000;
  capability: ProviderCapability = {
    supportsBatch: true,
    supportsKLine: false,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: true,
    supportsUS: true,
    supportsFutures: false,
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

    const providerSymbols = inputs.map((input) => toProviderSymbol(input, this.id));
    const url = `https://qt.gtimg.cn/q=${providerSymbols.join(",")}`;

    try {
      const response = await fetchMarketText({
        url,
        timeoutMs: this.requestTimeoutMs,
        headers: [{ name: "User-Agent", value: "Mozilla/5.0" }]
      });

      if (response.statusCode < 200 || response.statusCode >= 300) {
        return inputs.map((input) => createErrorQuote(input, this.id, `行情源T HTTP ${response.statusCode}`));
      }

      return parseTencentQuotes(response.text, inputs);
    } catch (error) {
      const message = error instanceof Error ? error.message : "行情源T request failed";
      return inputs.map((input) => createErrorQuote(input, this.id, message));
    }
  }

  async getKLines(input: StockIdentity, request: KLineRequest): Promise<NormalizedKLineSeries> {
    return createErrorKLineSeries(input, this.id, request.interval, "行情源T暂不支持 K 线数据");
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
