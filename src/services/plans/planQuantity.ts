import type { StockCard, StockPositionSummary } from "../../types/domain";

function decimal(value: string): [bigint, number] | null {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  if (whole.replace(/^0+/, "").length + fraction.length > 28) return null;
  return [BigInt(whole + fraction), fraction.length];
}
export function validPlanQuantity(value: string): boolean {
  const parsed = decimal(value);
  return !!parsed && parsed[0] > 0n;
}
export function compareQuantities(a: string, b: string): number {
  const left = decimal(a), right = decimal(b);
  if (!left || !right) throw new Error("Invalid share quantity");
  const scale = Math.max(left[1], right[1]);
  const difference = left[0] * 10n ** BigInt(scale - left[1]) - right[0] * 10n ** BigInt(scale - right[1]);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}
export function effectivePlanQuantity(card: StockCard, sell: boolean, position?: StockPositionSummary): string | null {
  const configured = (sell ? card.plannedSellQuantity : card.plannedBuyQuantity) ?? null;
  if (!configured || !validPlanQuantity(configured)) return null;
  if (!sell) return configured;
  if (!position || !validPlanQuantity(position.positionQuantity)) return null;
  return compareQuantities(configured, position.positionQuantity) > 0 ? position.positionQuantity : configured;
}
