import { describe, expect, it } from "vitest";
import { defaultMarketProviderSettings } from "../../data/defaultState";
import { normalizeSettings, portableUiPreferences } from "./StorageService";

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
