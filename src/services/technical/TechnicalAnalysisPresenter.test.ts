import { describe, expect, it } from "vitest";
import { presentTechnicalMessage } from "./TechnicalAnalysisPresenter";

const signalCodes = [
  "signal.macd_golden",
  "signal.macd_death",
  "signal.structure_higher_high_higher_low",
  "signal.structure_lower_high_lower_low",
  "signal.structure_mixed",
  "signal.volume_price_up_volume_up",
  "signal.volume_price_down_volume_up",
  "signal.volume_price_up_volume_down",
  "signal.volume_price_down_volume_down",
  "signal.volume_neutral",
  "signal.pattern_doji",
  "signal.pattern_hammer",
  "signal.pattern_shooting_star",
  "signal.pattern_bullish_engulfing",
  "signal.pattern_bearish_engulfing"
];

describe("TechnicalAnalysisPresenter current signals", () => {
  it.each(signalCodes)("fully translates %s in Chinese and English", (code) => {
    const message = { code, params: { ratio: 1.52 }, evidenceIds: ["evidence"] };
    const chinese = presentTechnicalMessage(message, "zh-CN");
    const english = presentTechnicalMessage(message, "en-US");
    expect(chinese).not.toContain("signal");
    expect(chinese).not.toContain("_");
    expect(english).not.toContain("signal");
    expect(english).not.toContain("_");
  });
});
