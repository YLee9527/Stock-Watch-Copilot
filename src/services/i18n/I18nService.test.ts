import { describe, expect, it } from "vitest";
import { createDefaultAppState } from "../../data/defaultState";
import type { NormalizedQuote } from "../../types/domain";
import { AlertService } from "../alerts/AlertService";
import { statusLabel } from "../status/stockStatus";
import { translations, type TranslationKey } from "./I18nService";

describe("i18n", () => {
  it("keeps Chinese and English translation keys aligned", () => {
    const zhKeys = Object.keys(translations["zh-CN"]).sort();
    const enKeys = Object.keys(translations["en-US"]).sort();

    expect(enKeys).toEqual(zhKeys);
    expect(zhKeys.length).toBeGreaterThan(0);
    expect(zhKeys.every((key) => translations["en-US"][key as TranslationKey])).toBe(true);
  });

  it("localizes stock status labels", () => {
    expect(statusLabel("watching", "zh-CN")).toBe("观察中");
    expect(statusLabel("watching", "en-US")).toBe("Watching");
    expect(statusLabel("near_buy_price", "en-US")).toBe("Near buy");
  });

  it("localizes alert notification copy", () => {
    const state = createDefaultAppState();
    const card = { ...state.cards[0], plannedBuyPrice: 100, plannedSellPrice: null };
    const quote: NormalizedQuote = {
      market: card.market,
      symbol: card.symbol,
      providerSymbol: card.symbol,
      quoteProviderId: "mock",
      name: "Sample",
      price: 100,
      previousClose: null,
      open: null,
      high: null,
      low: null,
      changeAmount: null,
      changePercent: null,
      volume: null,
      turnoverAmount: null,
      updatedAt: "2026-06-03T00:00:00.000Z",
      status: "ok"
    };

    const result = new AlertService().evaluate({
      cards: [card],
      quotes: new Map([[`${card.market}:${card.symbol}`, quote]]),
      settings: { ...state.settings, notificationsEnabled: true },
      alertStates: [],
      refreshResult: {
        requestedQuoteProviderId: "mock",
        effectiveQuoteProviderId: "mock",
        requested: 1,
        succeeded: 1,
        failed: 0,
        quotes: [quote],
        errors: [],
        startedAt: "2026-06-03T00:00:00.000Z",
        finishedAt: "2026-06-03T00:00:01.000Z"
      },
      language: "en-US",
      now: new Date("2026-06-03T00:00:02.000Z")
    });

    expect(result.candidates[0]?.title).toBe("Price Alert");
    expect(result.candidates[0]?.body).toBe(
      'Your "Sample" is now near the configured buy price 100.00. Please pay attention.'
    );
    expect(result.candidates[0]?.message).toBe(result.candidates[0]?.body);
  });
});
