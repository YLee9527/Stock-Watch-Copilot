import type { NormalizedQuote, StockCard, StockCardStatus } from "../../types/domain";

export function computeStockCardStatus(
  card: StockCard,
  quote?: NormalizedQuote,
  nearPriceThreshold = 0.01
): StockCardStatus {
  if (!quote || quote.status === "error" || quote.status === "not_found") {
    return quote ? "error" : "stale";
  }

  if (quote.status === "stale") {
    return "stale";
  }

  if (quote.price === null) {
    return "error";
  }

  if (card.plannedSellPrice !== null && isNearPrice(quote.price, card.plannedSellPrice, nearPriceThreshold)) {
    return "near_sell_price";
  }

  if (card.plannedBuyPrice !== null && isNearPrice(quote.price, card.plannedBuyPrice, nearPriceThreshold)) {
    return "near_buy_price";
  }

  return "watching";
}

export function statusLabel(status: StockCardStatus): string {
  switch (status) {
    case "near_buy_price":
      return "接近买入价";
    case "near_sell_price":
      return "接近卖出价";
    case "stale":
      return "数据延迟";
    case "error":
      return "数据异常";
    case "watching":
    default:
      return "观察中";
  }
}

export function isNearPrice(currentPrice: number, targetPrice: number, threshold = 0.01): boolean {
  if (targetPrice <= 0) {
    return false;
  }

  return Math.abs(currentPrice - targetPrice) / targetPrice <= threshold;
}
