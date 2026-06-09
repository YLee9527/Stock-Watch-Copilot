import { describe, expect, it } from "vitest";
import { defaultMarketProviderSettings } from "../../data/defaultState";
import { normalizeSettings } from "./StorageService";

describe("StorageService settings normalization", () => {
  it("filters mock fallback providers", () => {
    const settings = normalizeSettings(
      { fallbackProviderIds: ["mock", "sina", "tencent"] },
      defaultMarketProviderSettings
    );

    expect(settings.fallbackProviderIds).toEqual(["sina", "tencent"]);
  });

  it("migrates the old Tencent primary default to Sina primary", () => {
    const settings = normalizeSettings(
      { activeProviderId: "tencent", fallbackProviderIds: ["sina"] },
      defaultMarketProviderSettings
    );

    expect(settings.activeProviderId).toBe("sina");
    expect(settings.fallbackProviderIds).toEqual(["tencent"]);
  });

  it("falls back to the default provider when legacy active provider is mock", () => {
    const settings = normalizeSettings({ activeProviderId: "mock" }, defaultMarketProviderSettings);

    expect(settings.activeProviderId).toBe("sina");
  });

  it("preserves launch at login settings", () => {
    const settings = normalizeSettings({ launchAtLoginEnabled: true }, defaultMarketProviderSettings);

    expect(settings.launchAtLoginEnabled).toBe(true);
  });
});
