import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Toolbar } from "./Toolbar";
import { FinancialVisibilityContext } from "./FinancialVisibilityContext";
it("removes the actual amount from the DOM when total profit is hidden", () => {
  const props = { cardCount: 6, query: "", onQueryChange: () => {}, onCreateLane: () => {}, onAddStock: () => {}, onRefresh: () => {}, calendarOpen: false, onToggleCalendar: () => {}, onToggleProfit: () => {}, profitTotals: [{ currency: "CNY" as const, cents: 123456n }] };
  const hidden = renderToStaticMarkup(<FinancialVisibilityContext.Provider value={false}><Toolbar {...props} /></FinancialVisibilityContext.Provider>);
  expect(hidden).toContain("***");
  expect(hidden).not.toContain("1,234.56");
  expect(hidden).not.toContain('class="up"');
  const visible = renderToStaticMarkup(<FinancialVisibilityContext.Provider value><Toolbar {...props} /></FinancialVisibilityContext.Provider>);
  expect(visible).toContain("+¥1,234.56");
  expect(visible).toContain('aria-pressed="true"');
});
