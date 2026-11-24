import type { ChartInterval, ChartRequest, MarketProviderSettings, NormalizedChartSeries, NormalizedQuote, ProviderHealth, ProviderResult, StockIdentity } from "../../../types/domain";
import type { MarketDataProvider } from "../MarketDataProvider";
import { chinaWebCapability } from "../providerCapabilities";
import { cardIntradaySession } from "../cardIntradaySession";
import { asRow, bar, chinaSymbol, ChinaWebError, fetchChinaWeb, intradayPoint, intradaySeries, lineSeries, numberField, positive, quoteDateTime, timestampFromEpoch } from "./chinaWebMarket";
import { classifyRequestError, computeChange, createProviderError, failure, success } from "./providerUtils";

const id = "eastmoney";
const referer = "https://quote.eastmoney.com/";
const quoteOrigin = "https://push2.eastmoney.com";
const chartOrigin = "https://push2his.eastmoney.com";
const intervals: Record<ChartInterval, number> = { "5m": 5, "15m": 15, "30m": 30, "60m": 60, "1d": 101, "1w": 102, "1mo": 103 };

function secid(input: StockIdentity): string | null {
  const symbol = chinaSymbol(input);
  if (!symbol) return null;
  const shanghai = input.market === "SH" || (input.market === "ETF" && /^5/.test(symbol));
  return `${shanghai ? 1 : 0}.${symbol}`;
}

export class EastmoneyProvider implements MarketDataProvider {
  readonly id = id;
  readonly name = "东方财富";
  readonly description = "东方财富网页行情（沪深京与场内 ETF）";
  readonly capability = chinaWebCapability(true);
  private timeoutMs = 5000;

  configure(settings: MarketProviderSettings) {
    this.timeoutMs = settings.requestTimeoutMs;
  }

  async healthCheck(): Promise<ProviderHealth> {
    return { providerId: id, status: "unknown", checkedAt: new Date().toISOString(), message: "Checked during quote refresh" };
  }

  async getQuote(input: StockIdentity): Promise<ProviderResult<NormalizedQuote>> {
    return (await this.getQuotes([input]))[0];
  }

  async getQuotes(inputs: StockIdentity[]): Promise<ProviderResult<NormalizedQuote>[]> {
    const secids = inputs.map(secid);
    const valid = [...new Set(secids.filter((value): value is string => value !== null))];
    try {
      const data = valid.length ? await this.request(quoteOrigin, "ulist.np/get", {
        secids: valid.join(","), fltt: "2", fields: "f2,f3,f4,f5,f6,f12,f13,f14,f15,f16,f17,f18,f124"
      }) : undefined;
      const rows = new Map<string, ReturnType<typeof asRow>>();
      if (Array.isArray(data?.diff)) {
        for (const value of data.diff) {
          const row = asRow(value);
          if (typeof row?.f12 === "string" && [0, 1].includes(numberField(row.f13) ?? -1)) {
            rows.set(`${row.f13}.${row.f12}`, row);
          }
        }
      }
      return inputs.map((input, index) => {
        const key = secids[index];
        if (!key) return failure(createProviderError(input, id, "quote", "unsupported_market", "东方财富暂不支持此标的"));
        const row = rows.get(key);
        const price = positive(row?.f2);
        if (!row || price === null || typeof row.f14 !== "string" || !row.f14.trim()) {
          return failure(createProviderError(input, id, "quote", "not_found", "东方财富未返回有效报价"));
        }
        const previousClose = positive(row.f18);
        const change = computeChange(price, previousClose);
        const timestamp = timestampFromEpoch(row.f124);
        const volume = numberField(row.f5);
        return success({
          ...input, providerSymbol: key, quoteProviderId: id, name: row.f14, price, previousClose,
          open: positive(row.f17), high: positive(row.f15), low: positive(row.f16),
          changeAmount: numberField(row.f4) ?? change.changeAmount,
          changePercent: numberField(row.f3) ?? change.changePercent,
          volume: volume !== null && volume >= 0 ? volume * 100 : null, turnoverAmount: numberField(row.f6),
          currency: "CNY", ...(timestamp ? quoteDateTime(timestamp) : {}), updatedAt: timestamp ?? new Date().toISOString(), status: "ok"
        });
      });
    } catch (error) {
      return inputs.map(input => failure(createProviderError(input, id, "quote", error instanceof ChinaWebError ? error.code : classifyRequestError(error), String(error))));
    }
  }

  async getChartSeries(input: StockIdentity, request: ChartRequest): Promise<ProviderResult<NormalizedChartSeries>> {
    const key = secid(input);
    if (!key) return failure(createProviderError(input, id, "chart", "unsupported_market", "东方财富暂不支持此标的"));
    try {
      let series: NormalizedChartSeries | null = null;
      if (request.kind === "intraday") {
        const data = await this.request(chartOrigin, "stock/trends2/get", {
          secid: key, ndays: "1", iscr: "0", fields1: "f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13",
          fields2: "f51,f52,f53,f54,f55,f56,f57,f58"
        });
        const date = cardIntradaySession(input).date;
        if (String(data?.code) === input.symbol && String(data?.market) === key.split(".")[0] && Array.isArray(data?.trends)) {
          const points = data.trends.flatMap(line => {
            if (typeof line !== "string" || !line.startsWith(date + " ")) return [];
            const [time, , close, , , volume, , average] = line.split(",");
            return [intradayPoint(input, time, close, average, volume, 100)];
          });
          series = intradaySeries(input, id, key, date, positive(data.preClose), points);
        }
      } else {
        const limit = Math.min(request.interval === "1d" ? 270 : 240, Math.max(1, Math.floor(request.limit)));
        const data = await this.request(chartOrigin, "stock/kline/get", {
          secid: key, klt: String(intervals[request.interval]), fqt: "0", lmt: String(limit),
          end: "20500101", fields1: "f1,f2,f3,f4,f5,f6", fields2: "f51,f52,f53,f54,f55,f56,f57"
        });
        if (String(data?.code) === input.symbol && String(data?.market) === key.split(".")[0] && Array.isArray(data?.klines)) {
          series = lineSeries(input, id, key, request.interval, data.klines.map(line => {
            if (typeof line !== "string") return null;
            const [stamp, open, close, high, low, volume] = line.split(",");
            return bar(input, request.interval, stamp, [open, high, low, close, volume], 100);
          }), limit);
        }
      }
      return series ? success(series) : failure(createProviderError(input, id, "chart", "not_found", "东方财富未返回有效图表数据"));
    } catch (error) {
      return failure(createProviderError(input, id, "chart", error instanceof ChinaWebError ? error.code : classifyRequestError(error), String(error)));
    }
  }

  private async request(origin: string, path: string, params: Record<string, string>) {
    const text = await fetchChinaWeb(`${origin}/api/qt/${path}?${new URLSearchParams(params)}`, referer, this.timeoutMs);
    const payload = asRow(JSON.parse(text));
    if (payload?.rc !== 0) return undefined;
    return asRow(payload.data);
  }
}
