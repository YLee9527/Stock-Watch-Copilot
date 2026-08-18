import { describe, expect, it } from "vitest";
import type { ProviderErrorCode } from "../../types/domain";
import { canFallback } from "./FallbackPolicy";
import { createProviderError } from "./providers/providerUtils";

describe("FallbackPolicy", () => {
  it.each<ProviderErrorCode>([
    "timeout",
    "network",
    "rate_limited",
    "server_error",
    "parse_error",
    "not_found",
    "unsupported_market",
    "unsupported_capability",
    "unknown"
  ])("allows fallback for %s", (code) => {
    expect(canFallback(createProviderError({ market: "SH", symbol: "600000" }, "sina", "quote", code, code))).toBe(true);
  });

  it.each<ProviderErrorCode>(["invalid_request", "auth_error", "cancelled"])("stops fallback for %s", (code) => {
    expect(canFallback(createProviderError({ market: "SH", symbol: "600000" }, "sina", "quote", code, code))).toBe(false);
  });
});
