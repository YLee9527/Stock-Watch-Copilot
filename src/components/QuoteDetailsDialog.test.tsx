import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KLineChart } from "./QuoteDetailsDialog";

describe("KLineChart", () => {
  it("renders rising and falling candles for a flat-safe price range", () => {
    const markup = renderToStaticMarkup(
      <KLineChart
        points={[
          { time: "2026-06-02 10:00:00", open: 10, high: 10, low: 10, close: 10, volume: 100 },
          { time: "2026-06-02 10:05:00", open: 10.1, high: 10.2, low: 9.9, close: 10, volume: 80 }
        ]}
      />
    );

    expect(markup).toContain("candle up");
    expect(markup).toContain("candle down");
    expect(markup).not.toContain("NaN");
  });
});
