import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CompanyInformationPanel, KLineChart, QuoteDetailsDialog } from "./QuoteDetailsDialog";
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
        informationSnapshot={null}
        informationLoading={false}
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
        onRefreshInformation={() => {}}
        onOpenInformationUrl={() => {}}
        onClose={() => {}}
      />
    );
    expect(markup).toContain("技术分析 · 1d");
    expect(markup).toContain("5分钟");
    expect(markup).toContain("日K");
    expect(markup).not.toContain("周K");
    expect(markup).not.toContain("月K");
    expect(markup).toContain("MA60");
    expect(markup).toContain("AI 技术解读");
    expect(markup.match(/class="candle /g)).toHaveLength(60);
  });
});

describe("CompanyInformationPanel", () => {
  it("renders category tabs, metadata, and safe clickable content", () => {
    const markup = renderToStaticMarkup(
      <CompanyInformationPanel
        loading={false}
        onRefresh={() => {}}
        onOpenUrl={() => {}}
        snapshot={{
          market: "SH",
          symbol: "688276",
          createdAt: "2026-08-20T10:00:00.000Z",
          sources: {
            companyNews: {
              kind: "companyNews", state: "fresh", fetchedAt: "2026-08-20T10:00:00.000Z", errorMessage: null,
              overviewUrl: "https://vip.stock.finance.sina.com.cn/news", items: [{
                kind: "companyNews", sourceName: "新浪财经", title: "公司资讯标题", url: "https://finance.sina.com.cn/a",
                publishedAt: "2026-08-20 10:00", summary: "", relevance: null, reportType: null, organization: null, analyst: null
              }]
            },
            companyAnnouncement: { kind: "companyAnnouncement", state: "empty", fetchedAt: null, errorMessage: null, overviewUrl: null, items: [] },
            researchReport: { kind: "researchReport", state: "empty", fetchedAt: null, errorMessage: null, overviewUrl: null, items: [] }
          }
        }}
      />
    );
    expect(markup).toContain("公司资讯");
    expect(markup).toContain("公司公告");
    expect(markup).toContain("研究报告");
    expect(markup).toContain("公司资讯标题");
    expect(markup).toContain("在新浪查看全部");
  });
});
