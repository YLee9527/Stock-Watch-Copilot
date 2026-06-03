import type { NormalizedQuote, StockCard, StockCardStatus } from "../../types/domain";
import { getPriceAlertMatches, isNearPrice } from "../alerts/AlertService";
import { translate, type SupportedLanguage } from "../i18n/I18nService";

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

export function statusLabel(status: StockCardStatus, language: SupportedLanguage = "zh-CN"): string {
  switch (status) {
    case "near_buy_price":
      return translate(language, "badge.nearBuy");
    case "near_sell_price":
      return translate(language, "badge.nearSell");
    case "stale":
      return translate(language, "badge.stale");
    case "error":
      return translate(language, "badge.error");
    case "watching":
    default:
      return translate(language, "badge.watching");
  }
}

export { isNearPrice };
