import type { ChartRequest, MarketProviderSettings, NormalizedChartSeries, NormalizedQuote, ProviderHealth, ProviderResult, StockIdentity } from "../../../types/domain";
import type { MarketDataProvider } from "../MarketDataProvider";
import { normalizeBarEndTime } from "../barTime";
import { cardIntradaySession } from "../cardIntradaySession";
import { chinaWebCapability } from "../providerCapabilities";
import { asRow, bar, chinaDate, chinaSymbol, ChinaWebError, fetchChinaWeb, intradayPoint, intradaySeries, lineSeries, numberField, positive, quoteDateTime } from "./chinaWebMarket";
import { classifyRequestError, computeChange, createProviderError, failure, success } from "./providerUtils";

const id = "tonghuashun";
const origin = "https://d.10jqka.com.cn/v6";

export class TonghuashunProvider implements MarketDataProvider {
  readonly id = id;
  readonly name = "同花顺";
  readonly description = "同花顺网页行情（沪深京与场内 ETF，K 线支持日线）";
  readonly capability = chinaWebCapability(false);
  private timeoutMs = 5000;

  configure(settings: MarketProviderSettings) {
    this.timeoutMs = settings.requestTimeoutMs;
  }

  async healthCheck(): Promise<ProviderHealth> {
    return { providerId: id, status: "unknown", checkedAt: new Date().toISOString(), message: "Checked during quote refresh" };
  }

  async getQuotes(inputs: StockIdentity[]): Promise<ProviderResult<NormalizedQuote>[]> {
    const results: ProviderResult<NormalizedQuote>[] = [];
    // The web endpoint is single-security, so limit concurrent requests per batch.
    for (let start = 0; start < inputs.length; start += 4) {
      results.push(...await Promise.all(inputs.slice(start, start + 4).map(input => this.getQuote(input))));
    }
    return results;
  }

  async getQuote(input: StockIdentity): Promise<ProviderResult<NormalizedQuote>> {
    const symbol = chinaSymbol(input);
    if (!symbol) return failure(createProviderError(input, id, "quote", "unsupported_market", "同花顺暂不支持此标的"));
    const providerSymbol = `hs_${symbol}`;
    try {
      const data = await this.request(`realhead/${providerSymbol}/last`, symbol);
      const row = asRow(data?.items);
      const price = positive(row?.["10"]);
      if (!row || String(row["5"]) !== symbol || Number(row.stop) === 1 || price === null || typeof row.name !== "string" || !row.name.trim()) {
        return failure(createProviderError(input, id, "quote", "not_found", "同花顺未返回有效报价"));
      }
      const previousClose = positive(row["6"]);
      const change = computeChange(price, previousClose);
      const stamp = typeof row.updateTime === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(row.updateTime)
        ? normalizeBarEndTime(row.updateTime, input.market, "5m", symbol) : null;
      return success({
        ...input, providerSymbol, quoteProviderId: id, name: row.name, price, previousClose,
        open: positive(row["7"]), high: positive(row["8"]), low: positive(row["9"]),
        changeAmount: numberField(row["264648"]) ?? change.changeAmount,
        changePercent: numberField(row["199112"]) ?? change.changePercent,
        volume: numberField(row["13"]), turnoverAmount: numberField(row["19"]),
        currency: "CNY", ...(stamp ? quoteDateTime(stamp) : {}), updatedAt: stamp ?? new Date().toISOString(), status: "ok"
      });
    } catch (error) {
      return failure(createProviderError(input, id, "quote", error instanceof ChinaWebError ? error.code : classifyRequestError(error), String(error)));
    }
  }

  async getChartSeries(input: StockIdentity, request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>> {
    const symbol = chinaSymbol(input);
    if (!symbol) return failure(createProviderError(input, id, "chart", "unsupported_market", "同花顺暂不支持此标的"));
    const key = `hs_${symbol}`;
    try {
      let series: NormalizedChartSeries | null = null;
      if (request.kind === "intraday") {
        const data = await this.request(`time/${key}/last`, symbol);
        const row = asRow(data?.[key]);
        const date = cardIntradaySession(input).date;
        if (typeof row?.date === "string" && chinaDate(row.date) === date && typeof row.data === "string") {
          const samples = row.data.split(";").map(line => {
            const [clock, price, , average, volume] = line.split(",");
            if (!/^\d{4}$/.test(clock)) return null;
            return intradayPoint(input, `${date} ${clock.slice(0, 2)}:${clock.slice(2)}`, price, average, volume);
          });
          series = intradaySeries(input, id, key, date, positive(row.pre), samples);
        }
      } else {
        const { interval } = request;
        if (interval !== "1d" && interval !== "1w" && interval !== "1mo") {
          return failure(createProviderError(input, id, "chart", "unsupported_capability", "同花顺网页 K 线当前支持日 K、周 K 和月 K"));
        }
        const period = { "1d": "00", "1w": "10", "1mo": "20" }[interval];
        const data = await this.request(`line/${key}/${period}/last`, symbol);
        if (typeof data?.data === "string") {
          series = lineSeries(input, id, key, interval, data.data.split(";").map(line => {
            const [date, open, high, low, close, volume] = line.split(",");
            return /^\d{8}$/.test(date) ? bar(input, interval, date, [open, high, low, close, volume]) : null;
          }), request.limit);
        }
      }
      return series ? success(series) : failure(createProviderError(input, id, "chart", "not_found", "同花顺未返回有效图表数据"));
    } catch (error) {
      return failure(createProviderError(input, id, "chart", error instanceof ChinaWebError ? error.code : classifyRequestError(error), String(error)));
    }
  }

  private async request(path: string, symbol: string) {
    const text = (await fetchChinaWeb(`${origin}/${path}.js`, `https://stockpage.10jqka.com.cn/${symbol}/`, this.timeoutMs)).trim();
    const callback = `quotebridge_v6_${path.replaceAll("/", "_")}(`;
    if (!text.startsWith(callback) || !/\);?$/.test(text)) throw new SyntaxError("同花顺响应格式无效");
    return asRow(JSON.parse(text.slice(callback.length, text.lastIndexOf(")"))));
  }
}
