import { beforeEach, expect, it, vi } from "vitest";
import { MarketDataService } from "../MarketDataService";
import { ProviderRegistry } from "../ProviderRegistry";
import { defaultMarketProviderSettings } from "../../../data/defaultState";
import { fetchMarketText } from "../marketTransport";

vi.mock("../marketTransport", () => ({ fetchMarketText: vi.fn() }));
beforeEach(() => vi.mocked(fetchMarketText).mockReset());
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
