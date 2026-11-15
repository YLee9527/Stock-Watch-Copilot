import { describe, expect, it } from "vitest";
import { compareSelectionRuns } from "./comparison";
import type { SelectionRun } from "../../types/selection";

const saved = { request: { strategyId: "quote", strategyVersion: "quote-conditions-1", boards: ["main"], conditions: [], sortBy: "price", descending: true, confirmed: true, preview: true }, input: { providerId: "fixture", nodeId: "hs_a", marketDate: null, rows: [{ quote: { instrumentId: "CN:SH:600000", name: "fixture", price: 10, fetchedAt: "1", freshness: "Fresh" }, risks: [], industry: null, industryVersion: null, board: null, listedTradingDays: null }] }, result: { candidates: [{ instrumentId: "CN:SH:600000", formal: false }] } } as unknown as SelectionRun;
describe("selection history attribution", () => {
  it("ignores collection age without turning it into a market signal", () => {
    const next = structuredClone(saved); next.input.rows[0].quote.fetchedAt = "2"; next.input.rows[0].quote.freshness = "Stale";
    expect(compareSelectionRuns(saved, next)).toEqual([]);
  });
  it("separates configuration, classification, provider and observed price changes", () => {
    const next = structuredClone(saved); next.request.descending = false; next.input.rows[0].quote.price = 9;
    next.input.rows[0].industry = "new"; next.input.providerId = "other";
    const changes = compareSelectionRuns(saved, next);
    expect(changes[0].causes).toEqual(["conditions", "source", "marketData", "classification"]);
    expect(changes[0].isFormal).toBe(false);
  });
  it("does not present a same-day data difference as a proven market move", () => {
    const previous = structuredClone(saved), next = structuredClone(saved);
    previous.input.marketDate = "2026-11-13"; next.input.marketDate = "2026-11-13"; next.input.rows[0].quote.price = 9;
    expect(compareSelectionRuns(previous, next)[0].causes).toEqual(["revision"]);
  });
});
