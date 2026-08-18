import { describe, expect, it } from "vitest";
import { technicalAlertRetryDelayMs } from "./TechnicalAlertScheduler";

describe("technical alert retry policy", () => {
  it("uses deterministic bounded jitter", () => {
    const first = technicalAlertRetryDelayMs("subscription-a", 3, { code: "network" });
    expect(first).toBe(technicalAlertRetryDelayMs("subscription-a", 3, { code: "network" }));
    expect(first).toBeGreaterThanOrEqual(108_000);
    expect(first).toBeLessThanOrEqual(132_000);
    expect(technicalAlertRetryDelayMs("subscription-a", 20, { code: "timeout" })).toBeLessThanOrEqual(990_000);
  });

  it("clamps retry-after and pauses terminal configuration failures", () => {
    expect(technicalAlertRetryDelayMs("subscription", 1, { code: "rate_limited", retryAfterMs: 1 })).toBe(30_000);
    expect(technicalAlertRetryDelayMs("subscription", 1, { code: "rate_limited", retryAfterMs: 99_000_000 })).toBe(1_800_000);
    expect(technicalAlertRetryDelayMs("subscription", 1, { code: "rate_limited", retryAfterMs: Number.NaN })).toBe(300_000);
    expect(technicalAlertRetryDelayMs("subscription", 1, { code: "auth_error" })).toBeNull();
  });
});
