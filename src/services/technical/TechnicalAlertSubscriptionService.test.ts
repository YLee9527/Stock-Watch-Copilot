import { describe, expect, it } from "vitest";
import type {
  KLineSeries,
  StockCard,
  TechnicalAlertSubscription
} from "../../types/domain";
import type { SwitchTechnicalAlertRevisionRequest } from "../storage/StorageService";
import {
  TechnicalAlertRevisionPreparationError,
  TechnicalAlertSubscriptionService
} from "./TechnicalAlertSubscriptionService";

const card: StockCard = {
  id: "card", laneId: "lane", name: "测试", market: "SH", symbol: "600000",
  plannedBuyPrice: null, plannedSellPrice: null, sortOrder: 0,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z"
};

describe("TechnicalAlertSubscriptionService", () => {
  it("builds and persists a version-locked baseline revision", async () => {
    const captured: SwitchTechnicalAlertRevisionRequest[] = [];
    const storage = {
      switchTechnicalAlertRevision: async (request: SwitchTechnicalAlertRevisionRequest) => {
        captured.push(request);
        return { id: request.subscriptionId } as TechnicalAlertSubscription;
      }
    };
    const service = new TechnicalAlertSubscriptionService(
      storage,
      undefined,
      (prefix) => `${prefix}-id`,
      () => new Date("2026-06-02T03:16:00.000Z")
    );
    await service.switchRevision({
      card,
      series: series(),
      existing: null,
      condition: {
        kind: "resistance_breakout",
        zone: { id: "zone", side: "resistance", low: 10.8, high: 11, center: 10.9, touches: 2, lastTouchedAt: "2026-06-02T02:00:00.000Z", basis: ["pivot"] },
        minimumVolumeRatio: 1.5
      }
    });
    expect(captured[0]?.baselineMatchState).toBe("matched");
    expect(captured[0]?.baselineBarTime).toBe("2026-06-02T03:15:00.000Z");
    expect(captured[0]?.revision.technicalRulesVersion).toBe("technical-rules-v1");
    expect(captured[0]?.signatureVersion).toBe("technical-condition-signature-v1");
  });

  it("does not create a revision outside calendar coverage", async () => {
    const service = new TechnicalAlertSubscriptionService(
      { switchTechnicalAlertRevision: async () => { throw new Error("unexpected write"); } },
      undefined,
      undefined,
      () => new Date("2027-06-02T03:16:00.000Z")
    );
    const uncovered = { ...series(), points: series().points.map((point) => ({ ...point, time: point.time.replace("2026", "2027") })) };
    await expect(service.switchRevision({
      card,
      series: uncovered,
      existing: null,
      condition: { kind: "volume_expansion", minimumVolumeRatio: 1.5 }
    })).rejects.toMatchObject({ code: "calendar_unavailable" } satisfies Partial<TechnicalAlertRevisionPreparationError>);
  });
});

function series(): KLineSeries {
  return {
    kind: "kline", market: "SH", symbol: "600000", providerSymbol: "sh600000", interval: "5m", chartProviderId: "mock",
    updatedAt: "2026-06-02T03:16:00.000Z",
    points: Array.from({ length: 21 }, (_, index) => ({
      time: new Date(Date.UTC(2026, 5, 2, 1, 35 + index * 5)).toISOString(),
      open: index === 20 ? 10.5 : 10,
      high: index === 20 ? 12.2 : 10.5,
      low: 9.5,
      close: index === 20 ? 12 : 10,
      volume: index === 20 ? 300 : 100
    }))
  };
}
