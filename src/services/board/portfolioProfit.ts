import type { NormalizedQuote, StockCard, StockPositionSummary } from "../../types/domain";
import { identityKey } from "../market/MarketDataService";

export function positionProfit(summary: StockPositionSummary, quote?: NormalizedQuote): number | null {
  if (quote?.status !== "ok" || quote.price === null) return null;
  const amount = Number(summary.positionQuantity) * quote.price - Number(summary.remainingCost);
  return Number.isFinite(amount) ? amount : null;
}
export function cumulativeProfit(summary: StockPositionSummary, quote?: NormalizedQuote): number | null {
  const realized = Number(summary.realizedProfit);
  const holding = summary.isClosed ? 0 : positionProfit(summary, quote);
  const total = holding === null ? null : realized + holding;
  return total !== null && Number.isFinite(total) ? total : null;
}
export type ProfitTotal = { currency: "CNY" | "HKD" | "USD"; cents: bigint | null };
export function profitCurrency(card: StockCard, quote?: NormalizedQuote): ProfitTotal["currency"] {
  return card.market === "HK" || quote?.currency === "HKD" ? "HKD" : card.market === "US" || quote?.currency === "USD" ? "USD" : "CNY";
}
const centFormatter = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function profitCents(value: number): bigint {
  return BigInt(centFormatter.format(value).replace(".", ""));
}

export function portfolioProfit(cards: StockCard[], summaries: ReadonlyMap<string, StockPositionSummary>, quotes: ReadonlyMap<string, NormalizedQuote>): ProfitTotal[] {
  const totals = new Map<ProfitTotal["currency"], bigint | null>();
  const seen = new Set<string>();
  for (const card of cards) {
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    const summary = summaries.get(card.id);
    if (!summary?.hasTransactions) continue;
    const quote = quotes.get(identityKey(card));
    const currency = profitCurrency(card, quote);
    const value = cumulativeProfit(summary, quote);
    const current = totals.get(currency) ?? 0n;
    // Sum the same two-decimal amounts displayed on cards, using integer cents.
    totals.set(currency, value === null || totals.get(currency) === null ? null
      : current + profitCents(value));
  }
  return totals.size ? [...totals].map(([currency, cents]) => ({ currency, cents })) : [{ currency: "CNY", cents: 0n }];
}
export function formatProfitTotal(total: ProfitTotal, language: string): string {
  const currency = { CNY: "¥", HKD: "HK$", USD: "US$" }[total.currency];
  if (total.cents === null) return `${currency}--`;
  const absolute = total.cents < 0n ? -total.cents : total.cents;
  return `${total.cents < 0n ? "-" : total.cents > 0n ? "+" : ""}${currency}${(absolute / 100n).toLocaleString(language)}.${String(absolute % 100n).padStart(2, "0")}`;
}
