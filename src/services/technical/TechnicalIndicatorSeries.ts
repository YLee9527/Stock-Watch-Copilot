import type { KLinePoint, TechnicalIndicatorPoint, TechnicalIndicatorSeries } from "../../types/domain";

const MA_PERIODS = [5, 10, 20, 60] as const;

export function buildTechnicalIndicatorSeries(points: KLinePoint[]): TechnicalIndicatorSeries {
  const closes = points.map((point) => point.close);
  const ema12 = ema(closes, 12);
  const ema26 = ema(closes, 26);
  const dif = closes.map((_, index) => ema12[index] - ema26[index]);
  const dea = ema(dif, 9);
  const rsi = rsiSeries(closes, 14);
  const result: TechnicalIndicatorPoint[] = points.map((point, index) => {
    const macdAvailable = index >= 34;
    const volumeAverage20 = volumeMean(points, index, 20);
    return {
      time: point.time,
      ma5: movingAverage(closes, index, MA_PERIODS[0]),
      ma10: movingAverage(closes, index, MA_PERIODS[1]),
      ma20: movingAverage(closes, index, MA_PERIODS[2]),
      ma60: movingAverage(closes, index, MA_PERIODS[3]),
      macdDif: macdAvailable ? dif[index] : null,
      macdDea: macdAvailable ? dea[index] : null,
      macdHistogram: macdAvailable ? (dif[index] - dea[index]) * 2 : null,
      rsi14: rsi[index],
      volumeAverage20,
      volumeRatio: volumeAverage20 !== null && volumeAverage20 > 0 && point.volume !== null
        ? point.volume / volumeAverage20
        : null
    };
  });
  return { points: result };
}

function movingAverage(values: number[], index: number, period: number): number | null {
  if (index + 1 < period) return null;
  let total = 0;
  for (let cursor = index - period + 1; cursor <= index; cursor += 1) total += values[cursor];
  return total / period;
}

function volumeMean(points: KLinePoint[], index: number, period: number): number | null {
  if (index + 1 < period) return null;
  const values = points.slice(index - period + 1, index + 1).map((point) => point.volume);
  if (values.some((value) => value === null)) return null;
  return values.reduce<number>((total, value) => total + (value ?? 0), 0) / period;
}

function ema(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const multiplier = 2 / (period + 1);
  const result = [values[0]];
  for (let index = 1; index < values.length; index += 1) {
    result.push(values[index] * multiplier + result[index - 1] * (1 - multiplier));
  }
  return result;
}

function rsiSeries(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = Array(values.length).fill(null);
  if (values.length <= period) return result;
  let gains = 0;
  let losses = 0;
  for (let index = 1; index <= period; index += 1) {
    const delta = values[index] - values[index - 1];
    gains += Math.max(delta, 0);
    losses += Math.max(-delta, 0);
  }
  let averageGain = gains / period;
  let averageLoss = losses / period;
  result[period] = rsiValue(averageGain, averageLoss);
  for (let index = period + 1; index < values.length; index += 1) {
    const delta = values[index] - values[index - 1];
    averageGain = (averageGain * (period - 1) + Math.max(delta, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-delta, 0)) / period;
    result[index] = rsiValue(averageGain, averageLoss);
  }
  return result;
}

function rsiValue(averageGain: number, averageLoss: number): number {
  if (averageGain === 0 && averageLoss === 0) return 50;
  if (averageLoss === 0) return 100;
  return 100 - 100 / (1 + averageGain / averageLoss);
}
