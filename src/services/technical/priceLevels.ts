import type { KLinePoint, PriceZone, SwingPoint } from "../../types/domain";
import type { TechnicalRuleSet } from "./TechnicalAnalysisConfig";

type Candidate = {
  price: number;
  time: string;
  basis: PriceZone["basis"][number];
};

export function detectPriceZones(input: {
  points: KLinePoint[];
  swings: SwingPoint[];
  atr: number | null;
  ma20: number | null;
  ma60: number | null;
  rules: TechnicalRuleSet;
}): { supports: PriceZone[]; resistances: PriceZone[] } {
  const { points, swings, atr, ma20, ma60, rules } = input;
  const current = points.at(-1)?.close;
  if (!current || points.length === 0) return { supports: [], resistances: [] };
  const candidates: Candidate[] = swings.map((point) => ({ price: point.price, time: point.time, basis: "pivot" }));
  for (const length of [20, 60]) {
    const sample = points.slice(-length);
    if (sample.length < length) continue;
    const low = sample.reduce((best, point) => point.low < best.low ? point : best);
    const high = sample.reduce((best, point) => point.high > best.high ? point : best);
    candidates.push({ price: low.low, time: low.time, basis: "range_extreme" });
    candidates.push({ price: high.high, time: high.time, basis: "range_extreme" });
  }
  const lastTime = points.at(-1)!.time;
  if (ma20 !== null) candidates.push({ price: ma20, time: lastTime, basis: "moving_average" });
  if (ma60 !== null) candidates.push({ price: ma60, time: lastTime, basis: "moving_average" });

  const clusterDistance = Math.max((atr ?? 0) * rules.priceLevels.clusterAtrMultiplier, current * rules.priceLevels.clusterPricePercent);
  const halfWidth = Math.max((atr ?? 0) * rules.priceLevels.zoneAtrMultiplier, current * rules.priceLevels.zonePricePercent);
  const clusters: Candidate[][] = [];
  for (const candidate of [...candidates].sort((a, b) => a.price - b.price || a.time.localeCompare(b.time))) {
    const cluster = clusters.find((items) => Math.abs(mean(items.map((item) => item.price)) - candidate.price) <= clusterDistance);
    if (cluster) cluster.push(candidate);
    else clusters.push([candidate]);
  }
  const zones = clusters.map((items) => {
    const center = mean(items.map((item) => item.price));
    const side: PriceZone["side"] = center <= current ? "support" : "resistance";
    return {
      id: `zone:${side}:${center.toFixed(6)}`,
      side,
      low: center - halfWidth,
      high: center + halfWidth,
      center,
      touches: items.length,
      lastTouchedAt: [...items].sort((a, b) => b.time.localeCompare(a.time))[0].time,
      basis: [...new Set(items.map((item) => item.basis))]
    } satisfies PriceZone;
  });
  const rank = (a: PriceZone, b: PriceZone) => b.touches - a.touches
    || b.lastTouchedAt.localeCompare(a.lastTouchedAt)
    || Math.abs(a.center - current) - Math.abs(b.center - current);
  return {
    supports: zones.filter((zone) => zone.side === "support").sort(rank).slice(0, rules.priceLevels.maxZonesPerSide),
    resistances: zones.filter((zone) => zone.side === "resistance").sort(rank).slice(0, rules.priceLevels.maxZonesPerSide)
  };
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
