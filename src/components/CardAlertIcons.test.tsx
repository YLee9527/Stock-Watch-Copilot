import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CardAlertIcons, CardAlertsContext } from "./CardAlertIcons";
import type { StockCard, TechnicalAlertSubscription } from "../types/domain";
const card: StockCard = { id: "one", laneId: "lane", name: "测试", market: "SH", symbol: "600000", plannedBuyPrice: 10, plannedSellPrice: 12, plannedBuyQuantity: "100", plannedSellQuantity: "50", sortOrder: 0, createdAt: "", updatedAt: "" };
const subscription = (enabled = true, stockCardId = "one") => ({ stockCardId, enabled, currentRevision: { interval: "1d", condition: { kind: "ma_cross", fastPeriod: 5, slowPeriod: 20, direction: "golden" } } }) as TechnicalAlertSubscription;
it("shows configured price plans and describes active technical parameters", () => {
  const html = renderToStaticMarkup(<CardAlertsContext.Provider value={[subscription()]}><CardAlertIcons card={card} /></CardAlertsContext.Provider>);
  expect(html).toContain("买入提醒: 10.00 · 100 股");
  expect(html).toContain("卖出提醒: 12.00 · 50 股");
  expect(html).toContain("日线 · 均线交叉: MA5 × MA20 · 金叉");
  expect(html.match(/class="card-alert-icon /g)).toHaveLength(3);
});
it("hides paused and unrelated technical subscriptions and clears removed price plans", () => {
  const html = renderToStaticMarkup(<CardAlertsContext.Provider value={[subscription(false), subscription(true, "other")]}><CardAlertIcons card={{ ...card, plannedBuyPrice: null, plannedSellPrice: null }} /></CardAlertsContext.Provider>);
  expect(html).toBe("");
});
