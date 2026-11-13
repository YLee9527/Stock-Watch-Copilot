import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Toolbar } from "./Toolbar";
it("removes the actual amount from the DOM when total profit is hidden", () => {
  const props = { query: "", onQueryChange: () => {}, onCreateLane: () => {}, onAddStock: () => {}, onRefresh: () => {}, onToggleProfit: () => {}, profitTotals: [{ currency: "CNY" as const, cents: 123456n }] };
  const hidden = renderToStaticMarkup(<Toolbar {...props} profitVisible={false} />);
  expect(hidden).toContain("***");
  expect(hidden).not.toContain("1,234.56");
  expect(hidden).not.toContain('class="up"');
  const visible = renderToStaticMarkup(<Toolbar {...props} profitVisible />);
  expect(visible).toContain("+¥1,234.56");
  expect(visible).toContain('aria-pressed="true"');
});
