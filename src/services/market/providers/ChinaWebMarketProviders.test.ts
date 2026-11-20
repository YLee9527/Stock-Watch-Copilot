import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defaultMarketProviderSettings } from "../../../data/defaultState";
import { MarketDataService } from "../MarketDataService";
import { ProviderRegistry } from "../ProviderRegistry";
import { fetchMarketText } from "../marketTransport";

vi.mock("../marketTransport", () => ({ fetchMarketText: vi.fn() }));
const stock = { market: "SZ" as const, symbol: "300910" };
const mockRequest = vi.mocked(fetchMarketText);
const json = (data: unknown) => ({ statusCode: 200, text: JSON.stringify(data) });
const jsonp = (callback: string, data: unknown) => ({ statusCode: 200, text: `${callback}(${JSON.stringify(data)});` });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-20T08:00:00Z"));
  mockRequest.mockReset();
});
afterEach(() => vi.useRealTimers());

it("uses Eastmoney for quotes and both charts and plots the minute close field", async () => {
  const service = new MarketDataService(new ProviderRegistry(), {
    ...defaultMarketProviderSettings, quoteProviderId: "eastmoney", chartProviderId: "eastmoney"
  });
  mockRequest.mockResolvedValueOnce(json({ rc: 0, data: { diff: [
    { f12: "600519", f13: 1, f14: "贵州茅台", f2: 1485.75, f18: 1460.21 },
    { f12: "300910", f13: 0, f14: "瑞丰新材", f2: 23.52, f18: 23.50, f3: 0.09, f5: 77457, f124: 1795160067 }
  ] } }));
  mockRequest.mockResolvedValueOnce(json({ rc: 0, data: { code: "300910", market: 0, preClose: 23.50, trends: [
    "2026-11-19 15:00,23.50,23.50,23.50,23.50,100,235000,23.500",
    "2026-11-20 15:00,23.48,23.52,23.52,23.48,699,1644048.00,23.389"
  ] } }));
  mockRequest.mockResolvedValueOnce(json({ rc: 0, data: { code: "300910", market: 0, klines: [
    "2026-11-20,23.08,23.52,23.97,22.60,77457,181159463.21"
  ] } }));
  const refreshed = await service.refreshQuotes([stock, { market: "SH", symbol: "600519" }]);
  expect(refreshed.quotes.map(quote => quote.symbol)).toEqual(["300910", "600519"]);
  expect(refreshed.quotes[0]).toMatchObject({ price: 23.52, previousClose: 23.50, tradingDate: "2026-11-20", volume: 7745700 });
  const intraday = await service.loadChart(stock, { kind: "intraday", limit: 500 });
  expect(intraday.series).toMatchObject({
    chartProviderId: "eastmoney", previousClose: 23.50, points: [{ time: "2026-11-20T07:00:00.000Z", price: 23.52, volume: 69900 }]
  });
  const daily = await service.loadChart(stock, { kind: "kline", interval: "1d", limit: 100 });
  expect(daily.series?.points[0]).toMatchObject({ close: 23.52, high: 23.97, volume: 7745700 });
  const query = new URL(mockRequest.mock.calls[2][0].url).searchParams;
  expect(query.get("fqt")).toBe("0");
  expect(query.get("klt")).toBe("101");
});

it("uses Tonghuashun for a quote, trading-session minutes and unadjusted daily bars", async () => {
  const service = new MarketDataService(new ProviderRegistry(), {
    ...defaultMarketProviderSettings, quoteProviderId: "tonghuashun", chartProviderId: "tonghuashun"
  });
  mockRequest.mockResolvedValueOnce(jsonp("quotebridge_v6_realhead_hs_300910_last", { items: {
    "5": "300910", "10": "23.52", "6": "23.50", "13": "7745673", name: "瑞丰新材", updateTime: "2026-11-20 15:30"
  } }));
  mockRequest.mockResolvedValueOnce(jsonp("quotebridge_v6_time_hs_300910_last", { hs_300910: {
    date: "20261120", pre: "23.50", data: "0930,23.08,396976,23.080,17200;1500,23.52,1644048,23.389,69900;1530,23.52,18816,23.389,800"
  } }));
  mockRequest.mockResolvedValueOnce(jsonp("quotebridge_v6_line_hs_300910_00_last", {
    data: "20261119,23.70,23.88,23.36,23.50,5356656;20261120,23.08,23.97,22.60,23.52,7745673"
  }));
  const refreshed = await service.refreshQuotes([stock]);
  expect(refreshed.quotes[0]).toMatchObject({ quoteProviderId: "tonghuashun", price: 23.52, tradingDate: "2026-11-20", volume: 7745673 });
  const chart = await service.loadChart(stock, { kind: "intraday", limit: 500 });
  expect(chart.series?.points).toHaveLength(2);
  expect(chart.series?.points.at(-1)).toMatchObject({ price: 23.52, time: "2026-11-20T07:00:00.000Z" });
  const daily = await service.loadChart(stock, { kind: "kline", interval: "1d", limit: 1 });
  expect(daily.series?.points).toEqual([{ time: "2026-11-20T07:00:00.000Z", open: 23.08, high: 23.97, low: 22.60, close: 23.52, volume: 7745673 }]);
  expect(mockRequest.mock.calls.map(([request]) => new URL(request.url).hostname)).toEqual(Array(3).fill("d.10jqka.com.cn"));
});

it("uses configured fallbacks when web access is refused or the minute period is unsupported", async () => {
  const service = new MarketDataService(new ProviderRegistry(), {
    ...defaultMarketProviderSettings, quoteProviderId: "eastmoney", quoteFallbackProviderIds: ["tonghuashun"],
    chartProviderId: "tonghuashun", chartFallbackProviderIds: ["eastmoney"], enableChartFallback: true
  });
  mockRequest.mockResolvedValueOnce({ statusCode: 403, text: "" });
  mockRequest.mockResolvedValueOnce(jsonp("quotebridge_v6_realhead_hs_300910_last", { items: { "5": "300910", "10": "23.52", name: "瑞丰新材" } }));
  const refreshed = await service.refreshQuotes([stock]);
  expect(refreshed.quotes[0].quoteProviderId).toBe("tonghuashun");
  mockRequest.mockResolvedValueOnce(json({ rc: 0, data: { code: "300910", market: 0, klines: [
    "2026-11-20 14:55,23.48,23.50,23.52,23.48,1000"
  ] } }));
  const chart = await service.loadChart(stock, { kind: "kline", interval: "5m", limit: 40 });
  expect(chart.effectiveChartProviderId).toBe("eastmoney");
  expect(chart.attempts[0]?.code).toBe("unsupported_capability");
  expect(chart.series?.points[0].time).toBe("2026-11-20T06:55:00.000Z");
});

it("reads Tencent's unadjusted daily row in the shared OHLC order", async () => {
  const service = new MarketDataService(new ProviderRegistry(), { ...defaultMarketProviderSettings, chartProviderId: "tencent" });
  mockRequest.mockResolvedValueOnce(json({ code: 0, data: { sz300910: {
    day: [["2026-11-20", "23.080", "23.520", "23.970", "22.600", "77457.000"]]
  } } }));
  const chart = await service.loadChart(stock, { kind: "kline", interval: "1d", limit: 3 });
  expect(chart.series?.points[0]).toMatchObject({ open: 23.08, close: 23.52, high: 23.97, low: 22.60, volume: 7745700 });
  expect(new URL(mockRequest.mock.calls[0][0].url).searchParams.get("param")).toBe("sz300910,day,,,3");
});

it.each([
  { interval: "1w", scale: "1200", klt: "102", param: "week", path: "10" },
  { interval: "1mo", scale: "7200", klt: "103", param: "month", path: "20" }
] as const)("loads $interval independently from each of the four providers", async ({ interval, scale, klt, param, path }) => {
  const periodDate = "2025-11-28";
  const row = { day: periodDate, open: 23, high: 26, low: 22, close: 25, volume: 12300 };
  mockRequest.mockResolvedValueOnce(json([row]))
    .mockResolvedValueOnce(json({ code: 0, data: { sz300910: { [param]: [[periodDate, 23, 25, 26, 22, 123]] } } }))
    .mockResolvedValueOnce(json({ rc: 0, data: { code: "300910", market: 0, klines: [`${periodDate},23,25,26,22,123`] } }))
    .mockResolvedValueOnce(jsonp(`quotebridge_v6_line_hs_300910_${path}_last`, { data: "20251128,23,26,22,25,12300" }));

  for (const chartProviderId of ["sina", "tencent", "eastmoney", "tonghuashun"] as const) {
    const service = new MarketDataService(new ProviderRegistry(), { ...defaultMarketProviderSettings, chartProviderId });
    const chart = await service.loadChart(stock, { kind: "kline", interval, limit: 3 });
    expect(chart.error).toBeUndefined();
    expect(chart.effectiveChartProviderId).toBe(chartProviderId);
    expect(chart.series).toMatchObject({
      kind: "kline", interval,
      points: [{ time: "2025-11-28T07:00:00.000Z", open: 23, high: 26, low: 22, close: 25, volume: 12300 }]
    });
  }
  const [sina, tencent, eastmoney, tonghuashun] = mockRequest.mock.calls.map(([request]) => new URL(request.url));
  expect(sina.searchParams.get("scale")).toBe(scale);
  expect(tencent.searchParams.get("param")).toBe(`sz300910,${param},,,3`);
  expect(eastmoney.searchParams.get("klt")).toBe(klt);
  expect(eastmoney.searchParams.get("fqt")).toBe("0");
  expect(tonghuashun.pathname).toBe(`/v6/line/hs_300910/${path}/last.js`);
});
