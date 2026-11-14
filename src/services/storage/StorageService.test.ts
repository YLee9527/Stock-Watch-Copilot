import { describe, expect, it } from "vitest";
import { defaultMarketProviderSettings } from "../../data/defaultState";
import { normalizeBusinessState, normalizeSettings, portableUiPreferences } from "./StorageService";
import { createDefaultAppState } from "../../data/defaultState";

describe("StorageService settings normalization", () => {
  it("filters mock fallback providers", () => {
    const settings = normalizeSettings(
      { fallbackProviderIds: ["mock", "sina", "tencent"] },
      defaultMarketProviderSettings
    );

    expect(settings.quoteFallbackProviderIds).toEqual(["tencent"]);
  });

  it("migrates legacy quote settings and supplies chart defaults", () => {
    const settings = normalizeSettings(
      { activeProviderId: "tencent", fallbackProviderIds: ["sina"] },
      defaultMarketProviderSettings
    );

    expect(settings.quoteProviderId).toBe("tencent");
    expect(settings.quoteFallbackProviderIds).toEqual(["sina"]);
    expect(settings.chartProviderId).toBe("sina");
    expect(settings.chartFallbackProviderIds).toEqual([]);
  });

  it("falls back to the default provider when legacy active provider is mock", () => {
    const settings = normalizeSettings({ activeProviderId: "mock" }, defaultMarketProviderSettings);

    expect(settings.quoteProviderId).toBe("sina");
  });

  it("preserves launch at login settings", () => {
    const settings = normalizeSettings({ launchAtLoginEnabled: true }, defaultMarketProviderSettings);

    expect(settings.launchAtLoginEnabled).toBe(true);
  });

  it("preserves AI prompt overrides", () => {
    const settings = normalizeSettings(
      { aiAnalysisPrompt: "custom analysis", technicalAiPrompt: "custom technical" },
      defaultMarketProviderSettings
    );

    expect(settings.aiAnalysisPrompt).toBe("custom analysis");
    expect(settings.technicalAiPrompt).toBe("custom technical");
  });

  it("preserves the technical chart image preference", () => {
    const settings = normalizeSettings({ technicalAiIncludeChartImage: true }, defaultMarketProviderSettings);

    expect(settings.technicalAiIncludeChartImage).toBe(true);
  });

  it("keeps only portable UI preferences in a backup", () => {
    expect(
      portableUiPreferences({
        theme: "light",
        language: "en-US",
        compactCardMode: true,
        collapsedLaneIds: ["lane-a"],
        lastWindowState: { x: 120, y: 80, width: 900 }
      })
    ).toEqual({
      theme: "light",
      language: "en-US",
      compactCardMode: true,
      collapsedLaneIds: ["lane-a"],
      lastSearchKeyword: undefined,
      lastActiveFilter: undefined
    });
  });
});

describe("business state normalization", () => {
  it("preserves planned share quantities and accepts price-only legacy cards", () => {
    const state = createDefaultAppState();
    state.cards[0] = { ...state.cards[0], plannedBuyPrice: 10, plannedBuyQuantity: "100.25", plannedSellQuantity: "50" };
    const normalized = normalizeBusinessState(state, createDefaultAppState());
    expect(normalized.cards[0].plannedBuyQuantity).toBe("100.25");
    expect(normalized.cards[0].plannedSellQuantity).toBe("50");
    expect(normalized.cards[1].plannedBuyQuantity).toBeNull();
  });

  it("preserves card row versions loaded from existing data", () => {
    const state = createDefaultAppState();
    state.cards = [{
      ...state.cards[0],
      id: "existing-card",
      rowVersion: 7
    }];

    const normalized = normalizeBusinessState(state, createDefaultAppState());

    expect(normalized.cards[0].rowVersion).toBe(7);
  });
});
