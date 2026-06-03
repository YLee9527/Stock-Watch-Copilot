import { describe, expect, it } from "vitest";
import { normalizeUiPreferences } from "./UiPreferences";

describe("UiPreferences", () => {
  it("normalizes language and light theme", () => {
    const preferences = normalizeUiPreferences({ theme: "light", language: "en-US" });

    expect(preferences.theme).toBe("light");
    expect(preferences.language).toBe("en-US");
  });

  it("falls back to Chinese and dark theme for unknown values", () => {
    const preferences = normalizeUiPreferences({ theme: "blue" as never, language: "fr-FR" as never });

    expect(preferences.theme).toBe("dark");
    expect(preferences.language).toBe("zh-CN");
  });
});
