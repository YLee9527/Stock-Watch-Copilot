import type { IntradayPoint, IntradaySeries, ProviderResult, StockIdentity } from "../../../types/domain";
import { normalizeBarEndTime } from "../barTime";
import { createProviderError, failure, success } from "./providerUtils";
import { toProviderSymbol } from "./symbolMapper";

export function parseTencentIntraday(text: string, input: StockIdentity, expectedDate?: string): ProviderResult<IntradaySeries> {
  const fail = (message: string) => failure<IntradaySeries>(createProviderError(input, "tencent", "chart", "parse_error", message));
  try {
    const payload = JSON.parse(text);
    const providerSymbol = toProviderSymbol(input, "tencent");
    const row = payload?.data?.[providerSymbol];
    const timelines = Array.isArray(row?.data) ? row.data : [row?.data];
    const candidates = timelines.filter((v: { date?: unknown }) => typeof v?.date === "string");
    const dateKey = (v: { date: string }) => v.date.replaceAll("-", "");
    const raw = candidates.find((v: { date: string }) => dateKey(v) === expectedDate?.replaceAll("-", ""))
      ?? candidates.sort((a: { date: string }, b: { date: string }) => dateKey(a).localeCompare(dateKey(b))).at(-1);
    if (payload.code !== 0 || !Array.isArray(raw?.data) || typeof raw.date !== "string") return fail("分时数据为空或格式无效");
    const date = raw.date.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return fail("分时交易日期无效");
    const points = new Map<string, IntradayPoint>();
    for (const line of raw.data) {
      if (typeof line !== "string") continue;
      const [clock, priceText, volumeText] = line.trim().split(/\s+/);
      if (!/^\d{4}$/.test(clock) || Number(clock.slice(0, 2)) > 23 || Number(clock.slice(2)) > 59) continue;
      const price = Number(priceText), volume = volumeText ? Number(volumeText) : NaN;
      if (!Number.isFinite(price) || price <= 0) continue;
      const time = normalizeBarEndTime(`${date} ${clock.slice(0, 2)}:${clock.slice(2)}:00`, input.market, "5m", input.symbol);
      if (time) points.set(time, { time, price, averagePrice: null, volume: Number.isFinite(volume) && volume >= 0 ? volume : null });
    }
    const sorted = [...points.values()].sort((a, b) => a.time.localeCompare(b.time));
    if (!sorted.length) return fail("暂无可用分时点");
    const previousClose = Number(row?.qt?.[providerSymbol]?.[4]);
    return success({ ...input, kind: "intraday", providerSymbol, chartProviderId: "tencent", tradingDate: date,
      previousClose: Number.isFinite(previousClose) && previousClose > 0 ? previousClose : null,
      points: sorted, updatedAt: sorted.at(-1)!.time });
  } catch { return fail("分时响应解析失败"); }
}
