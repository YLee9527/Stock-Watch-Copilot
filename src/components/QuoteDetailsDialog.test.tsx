import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KLineChart } from "./QuoteDetailsDialog";
import { QuoteDetailsDialog } from "./QuoteDetailsDialog";
import { TechnicalAnalysisEngine } from "../services/technical/TechnicalAnalysisEngine";
import { makeSeries } from "../services/technical/technicalTestFixtures";
import { TechnicalInterpretationEngine } from "../services/technical/TechnicalInterpretationEngine";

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

  it("renders technical analysis while limiting the visible chart to 60 bars", () => {
    const series = makeSeries(100);
    const analysis = new TechnicalAnalysisEngine().analyze(series);
    const card = {
      id: "card", laneId: "lane", market: "SH" as const, symbol: "600000", name: "测试股票",
      plannedBuyPrice: 98, plannedSellPrice: 115, sortOrder: 0, createdAt: "", updatedAt: ""
    };
    const interpretation = new TechnicalInterpretationEngine().interpret({ analysis, card });
    const markup = renderToStaticMarkup(
      <QuoteDetailsDialog
        open
        card={card}
        interval="1d"
        chartResult={{ requestedChartProviderId: "sina", effectiveChartProviderId: "sina", series, attempts: [] }}
        chartLoading={false}
        technicalAnalysis={analysis}
        technicalInterpretation={interpretation}
        technicalAiRequest={null}
        technicalAiReport={null}
        technicalAiHistory={[]}
        technicalAiRunning={false}
        technicalAiError={null}
        technicalAiHistoryOpen={false}
        aiProviderAvailable={false}
        onRunTechnicalAi={() => {}}
        onToggleTechnicalAiHistory={() => {}}
        onIntervalChange={() => {}}
        onClose={() => {}}
      />
    );
    expect(markup).toContain("技术分析 · 1d");
    expect(markup).toContain("MA60");
    expect(markup).toContain("AI 技术解读");
    expect(markup.match(/class="candle /g)).toHaveLength(60);
  });
});
