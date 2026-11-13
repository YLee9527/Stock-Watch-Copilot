import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { NormalizedQuote, StockPositionSummary } from "../types/domain";
import { StockCard } from "./StockCard";
import { FinancialVisibilityContext } from "./FinancialVisibilityContext";

const card = {
  id: "card", laneId: "lane", market: "SH" as const, symbol: "600000", name: "测试股票",
  plannedBuyPrice: null, plannedSellPrice: null, sortOrder: 0, createdAt: "", updatedAt: ""
};
const quote: NormalizedQuote = {
  market: card.market, symbol: card.symbol, name: card.name, providerSymbol: card.symbol,
  quoteProviderId: "mock", price: 12, previousClose: null, open: null, high: null, low: null,
  changeAmount: null, changePercent: null, volume: null, turnoverAmount: null,
  updatedAt: "", status: "ok"
};
const summary: StockPositionSummary = {
  stockCardId: card.id, hasTransactions: true, isClosed: false,
  positionQuantity: "100", remainingCost: "1000", averageCost: "10",
  realizedProfit: "50", totalBuyAmount: "2000", totalSellAmount: "1050"
};

function renderCard(positionSummary = summary, currentQuote: NormalizedQuote | undefined = quote, visible = true) {
  return renderToStaticMarkup(
    <FinancialVisibilityContext.Provider value={visible}>
    <StockCard
      card={card} quote={currentQuote} positionSummary={positionSummary}
      selected={false} fixedToScreen={false} dragging={false} dragDisabled={false}
      expanded={false} nearPriceThreshold={1}
      onClick={() => {}} onDoubleClick={() => {}} onContextMenu={() => {}} onDragPointerDown={() => {}}
    />
    </FinancialVisibilityContext.Provider>
  );
}

describe("StockCard position summary", () => {
  it("masks every financial value and its profit color when global visibility is off", () => {
    const markup = renderCard(summary, quote, false);
    for (const label of ["持仓收益", "持仓收益率", "累计收益", "成本"]) expect(markup).toContain(`${label} ***`);
    expect(markup).toContain("持仓 *** 股");
    for (const value of ["¥10.00", "¥200.00", "20.00%", "¥250.00", 'class="profit"', 'class="loss"']) expect(markup).not.toContain(value);
    expect(markup).toContain("12.00"); // Public stock price remains readable.
  });
  it("also masks closed-position realized profit", () => {
    const markup = renderCard({ ...summary, isClosed: true }, quote, false);
    expect(markup).toContain("累计收益 ***");
    expect(markup).not.toContain("¥50.00");
    expect(markup).not.toContain('class="profit"');
  });
  it("shows position profit, return, open status and cumulative profit after a partial sale", () => {
    const markup = renderCard();
    expect(markup).toContain("持仓收益 +¥200.00");
    expect(markup).toContain("持仓收益率 +20.00%");
    expect(markup).toContain("未清仓");
    expect(markup).toContain("累计收益 +¥250.00");
    expect(markup).not.toContain("已清仓");
  });

  it("shows cumulative profit before any sale", () => {
    expect(renderCard({ ...summary, realizedProfit: "0", totalBuyAmount: "1000", totalSellAmount: "0" }))
      .toContain("累计收益 +¥200.00");
  });

  it("combines realized gains with current losses", () => {
    const markup = renderCard(summary, { ...quote, price: 9 });
    expect(markup).toContain('class="loss">持仓收益 -¥100.00');
    expect(markup).toContain('class="loss">累计收益 -¥50.00');
  });

  it.each(["stale", "error"] as const)("keeps cumulative profit unknown for a %s quote", (status) => {
    const markup = renderCard(summary, { ...quote, status });
    expect(markup).toContain("未清仓");
    expect(markup).toContain("持仓收益 --");
    expect(markup).toContain("持仓收益率 --");
    expect(markup).toContain("累计收益 --");
  });

  it("keeps cumulative profit unknown when the price is missing", () => {
    expect(renderCard(summary, { ...quote, price: null })).toContain("累计收益 --");
  });

  it("shows closed status and realized total even without a usable quote", () => {
    const markup = renderCard({
      ...summary, isClosed: true, positionQuantity: "0", remainingCost: "0", averageCost: null
    }, { ...quote, status: "error", price: null });
    expect(markup).toContain("已清仓");
    expect(markup).toContain("累计收益 +¥50.00");
    expect(markup).not.toContain("未清仓");
    expect(markup).not.toContain("持仓收益");
  });

  it("omits the position summary for cards without transactions", () => {
    const markup = renderCard({ ...summary, hasTransactions: false });
    expect(markup).not.toContain("stock-position-summary");
    expect(markup).not.toContain("未清仓");
    expect(markup).not.toContain("已清仓");
  });
});
