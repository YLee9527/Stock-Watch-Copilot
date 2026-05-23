import type { Holding, TradePlan } from "../domain/types";
import type { MockHolding } from "../mocks/marketMock";
import { listHoldings, listTradePlans, saveHolding, saveTradePlan } from "../persistence/repositories";

export interface HoldingMetrics {
  pnlPercent: number;
  pnlAmount: number;
  distanceToRiskPercent?: number;
  distanceToTargetPercent?: number;
  statusText: string;
  planDeviation: string;
}

export function calculateHoldingMetrics(holding: Pick<MockHolding, "cost" | "price" | "riskLine" | "target">): HoldingMetrics {
  const pnlPercent = ((holding.price - holding.cost) / holding.cost) * 100;
  const pnlAmount = holding.price - holding.cost;
  const distanceToRiskPercent = ((holding.price - holding.riskLine) / holding.price) * 100;
  const distanceToTargetPercent = ((holding.target - holding.price) / holding.price) * 100;
  const nearRisk = distanceToRiskPercent <= 3;
  const nearTarget = distanceToTargetPercent <= 4;

  return {
    pnlPercent,
    pnlAmount,
    distanceToRiskPercent,
    distanceToTargetPercent,
    statusText: nearRisk ? "接近风险线" : nearTarget ? "接近压力区" : pnlPercent >= 0 ? "计划内观察" : "需要复核",
    planDeviation: nearRisk
      ? "当前价格接近风险线，优先复核计划偏离。"
      : nearTarget
        ? "当前价格接近压力区，继续观察量能和回撤。"
        : "当前状态未触发主要计划偏离。",
  };
}

export function createHoldingDraft(input: {
  symbol: string;
  name: string;
  quantity: number;
  costPrice: number;
  riskLine?: number;
  targetPrice?: number;
  note?: string;
}): Holding {
  const now = new Date().toISOString();
  return {
    id: `holding-${input.symbol}-${Date.now()}`,
    symbol: input.symbol,
    name: input.name,
    quantity: input.quantity,
    costPrice: input.costPrice,
    riskLine: input.riskLine,
    targetPrice: input.targetPrice,
    note: input.note,
    createdAt: now,
    updatedAt: now,
  };
}

export function createTradePlanDraft(input: {
  symbol: string;
  title: string;
  thesis: string;
  observeZone?: string;
  riskZone?: string;
  pressureZone?: string;
}): TradePlan {
  const now = new Date().toISOString();
  return {
    id: `plan-${input.symbol}-${Date.now()}`,
    symbol: input.symbol,
    title: input.title,
    thesis: input.thesis,
    observeZone: input.observeZone,
    riskZone: input.riskZone,
    pressureZone: input.pressureZone,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
}

export const portfolioService = {
  calculateHoldingMetrics,
  createHoldingDraft,
  createTradePlanDraft,
  listHoldings,
  listTradePlans,
  saveHolding,
  saveTradePlan,
};
