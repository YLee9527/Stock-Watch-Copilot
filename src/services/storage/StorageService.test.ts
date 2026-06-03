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

  it("falls back to tencent when legacy active provider is mock", () => {
    const settings = normalizeSettings({ activeProviderId: "mock" }, defaultMarketProviderSettings);

    expect(settings.activeProviderId).toBe("tencent");
  });

  it("preserves launch at login settings", () => {
    const settings = normalizeSettings({ launchAtLoginEnabled: true }, defaultMarketProviderSettings);

    expect(settings.launchAtLoginEnabled).toBe(true);
  });
});
