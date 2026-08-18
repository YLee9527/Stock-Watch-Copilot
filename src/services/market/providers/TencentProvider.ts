import type { MarketDataProvider } from "../MarketDataProvider";
import type {
  ChartRequest,
  MarketProviderSettings,
  NormalizedChartSeries,
  NormalizedQuote,
  ProviderCapability,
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
import { toProviderSymbol } from "./symbolMapper";

export class TencentProvider implements MarketDataProvider {
  id = "tencent" as const;
  name = "行情源T";
  description = "行情源T HTTP 行情源";
  private requestTimeoutMs = 5000;
  capability: ProviderCapability = {
    supportsBatch: true,
    supportsQuote: true,
    supportsKLine: false,
    supportsIntraday: false,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: true,
    supportsUS: true,
    supportsFutures: false,
    supportsRealtime: true,
    requiresApiKey: false,
    unofficial: true
  };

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

  async getChartSeries(input: StockIdentity, _request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>> {
    return failure(createProviderError(input, this.id, "chart", "unsupported_capability", "行情源T暂不支持图表数据"));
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
