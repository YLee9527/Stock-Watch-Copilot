import { describe, expect, it } from "vitest";
import { collapseExpandedCardOnClick, toggleExpandedCard } from "./cardExpansion";

describe("card expansion", () => {
  it("toggles the same card on double click", () => {
    expect(toggleExpandedCard(null, "card-a")).toBe("card-a");
    expect(toggleExpandedCard("card-a", "card-a")).toBeNull();
  });

  it("collapses the current card when another card is clicked", () => {
    expect(collapseExpandedCardOnClick("card-a", "card-b")).toBeNull();
    expect(collapseExpandedCardOnClick("card-a", "card-a")).toBe("card-a");
    expect(collapseExpandedCardOnClick(null, "card-b")).toBeNull();
  });
});
