import { detectCockpitEvents } from "../engine/watchEventEngine";
import { disclaimer, focusItems, holdings, quotes } from "../mocks/marketMock";
import { providerRegistry } from "../providers/providerRegistry";
import { generateDailyReview } from "./reviewService";
import { generateZoneAnalysis } from "./zoneAnalysisService";

export function getCockpitSnapshot() {
  const events = detectCockpitEvents(quotes, holdings);
  const zoneAnalysis = generateZoneAnalysis(quotes[0]);
  const dailyReview = generateDailyReview(events, holdings);

  return {
    disclaimer,
    events,
    focusItems,
    holdings,
    quotes,
    providers: providerRegistry.all().map((provider) => ({
      id: provider.id,
      displayName: provider.displayName,
      capabilities: provider.capabilities,
    })),
    intradayEvidence: {
      pageCount: 18,
      estimatedTradeRows: 720,
      largeBillCount: 296,
      largeBillAmountText: "13.19 亿",
      priceDistributionPeak: "54.17",
      basicVariableNote: "流通股本、EPS、每股净资产已预留为基础变量能力。",
    },
    zoneAnalysis,
    dailyReview,
  };
}
