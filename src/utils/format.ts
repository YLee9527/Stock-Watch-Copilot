export function formatPrice(price: number | null): string {
  if (price === null) {
    return "--";
  }

  const decimals = price < 10 ? 3 : 2;
  return price.toFixed(decimals);
}

export function formatChangePercent(value: number | null): string {
  if (value === null) {
    return "--";
  }

  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatTime(iso?: string): string {
  if (!iso) {
    return "--:--:--";
  }

  return new Date(iso).toLocaleTimeString("zh-CN", { hour12: false });
}
