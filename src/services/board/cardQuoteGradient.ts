const MIN_MAGNITUDE = 1;
const MAX_MAGNITUDE = 10;

const UP_LIGHT = [254, 226, 226] as const;
const UP_DEEP = [185, 28, 28] as const;
const DOWN_LIGHT = [220, 252, 231] as const;
const DOWN_DEEP = [21, 128, 61] as const;

export function quoteCornerGradientColor(changePercent: number | null): string | null {
  if (changePercent === null || !Number.isFinite(changePercent) || changePercent === 0) return null;
  const progress = (Math.min(MAX_MAGNITUDE, Math.max(MIN_MAGNITUDE, Math.abs(changePercent))) - MIN_MAGNITUDE)
    / (MAX_MAGNITUDE - MIN_MAGNITUDE);
  const [light, deep] = changePercent > 0 ? [UP_LIGHT, UP_DEEP] : [DOWN_LIGHT, DOWN_DEEP];
  return `rgb(${light.map((value, index) => Math.round(value + (deep[index] - value) * progress)).join(" ")})`;
}
