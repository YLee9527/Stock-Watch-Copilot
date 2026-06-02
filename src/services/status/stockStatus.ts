import type { NormalizedQuote, StockCard, StockCardStatus } from "../../types/domain";
import { getPriceAlertMatches, isNearPrice } from "../alerts/AlertService";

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

  const alertMatches = getPriceAlertMatches(card, quote, nearPriceThreshold);
  if (alertMatches.some((match) => match.alertKind === "near_sell")) {
    return "near_sell_price";
  }

  if (alertMatches.some((match) => match.alertKind === "near_buy")) {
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

export { isNearPrice };
