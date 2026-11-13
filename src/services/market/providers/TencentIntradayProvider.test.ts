import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MarketDataService } from "../MarketDataService";
import { ProviderRegistry } from "../ProviderRegistry";
import { defaultMarketProviderSettings } from "../../../data/defaultState";
import { fetchMarketText } from "../marketTransport";

vi.mock("../marketTransport", () => ({ fetchMarketText: vi.fn() }));
beforeEach(() => { vi.mocked(fetchMarketText).mockReset(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-13T03:00Z")); });
afterEach(() => vi.useRealTimers());
const stock = { market: "SZ" as const, symbol: "002463" };
it("routes card timelines through the selected quote source and its allowed fallback", async () => {
  vi.mocked(fetchMarketText).mockResolvedValue({ statusCode: 200, text: JSON.stringify({ code: 0, data: { sz002463: { data: { date: "20261113", data: ["0930 82.20 100"] } } } }) });
  const service = new MarketDataService(new ProviderRegistry(), defaultMarketProviderSettings);
  const result = await service.loadChart(stock, { kind: "intraday", limit: 500 });
  expect(result.requestedChartProviderId).toBe("sina");
  expect(result.effectiveChartProviderId).toBe("tencent");
  expect(result.series?.kind).toBe("intraday");
  expect(vi.mocked(fetchMarketText).mock.calls[0][0].url).toBe("https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=sz002463");
});
it("does not contact another provider when user-controlled fallback is disabled", async () => {
  const service = new MarketDataService(new ProviderRegistry(), { ...defaultMarketProviderSettings, enableQuoteFallback: false });
  expect((await service.loadChart(stock, { kind: "intraday", limit: 500 })).series).toBeNull();
  expect(fetchMarketText).not.toHaveBeenCalled();
});
it("falls back to the day endpoint when minute data is missing", async () => {
  vi.mocked(fetchMarketText)
    .mockResolvedValueOnce({ statusCode: 200, text: "{}" })
    .mockResolvedValueOnce({ statusCode: 200, text: JSON.stringify({ code: 0, data: { sz002463: { data: [
      { date: "20261112", data: ["1500 80 100"] }, { date: "20261113", data: ["0930 82 100"] },
    ] } } }) });
  const service = new MarketDataService(new ProviderRegistry(), defaultMarketProviderSettings);
  const result = await service.loadChart(stock, { kind: "intraday", limit: 500 });
  expect(result.series?.kind === "intraday" && result.series.tradingDate).toBe("2026-11-13");
  expect(vi.mocked(fetchMarketText).mock.calls[1][0].url).toContain("/day/query");
});
it("fetches the completed day instead of treating a partial minute response as the closing chart", async () => {
  vi.setSystemTime(new Date("2026-11-13T08:00Z"));
  vi.mocked(fetchMarketText)
    .mockResolvedValueOnce({ statusCode: 200, text: JSON.stringify({ code: 0, data: { sz002463: { data: { date: "20261113", data: ["0930 82 100"] } } } }) })
    .mockResolvedValueOnce({ statusCode: 200, text: JSON.stringify({ code: 0, data: { sz002463: { data: [{ date: "20261113", data: ["0930 82 100", "1500 81 500"] }] } } }) });
  const service = new MarketDataService(new ProviderRegistry(), defaultMarketProviderSettings);
  const result = await service.loadChart(stock, { kind: "intraday", limit: 500 });
  expect(result.series?.points.at(-1)?.time).toBe("2026-11-13T07:00:00.000Z");
  expect(fetchMarketText).toHaveBeenCalledTimes(2);
});
