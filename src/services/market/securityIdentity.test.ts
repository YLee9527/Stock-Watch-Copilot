import { describe, expect, it } from "vitest";
import { toAshareInstrumentId } from "./securityIdentity";

describe("A-share durable identity", () => {
  it("creates provider-independent stock identities", () => {
    expect(toAshareInstrumentId({ market: "SH", symbol: "600519" })).toBe("CN:SH:600519");
    expect(toAshareInstrumentId({ market: "SZ", symbol: "300750" })).toBe("CN:SZ:300750");
    expect(toAshareInstrumentId({ market: "BJ", symbol: "920288" })).toBe("CN:BJ:920288");
  });

  it("does not classify ETFs or overseas cards as A-share equities", () => {
    expect(toAshareInstrumentId({ market: "SH", symbol: "510300" })).toBeUndefined();
    expect(toAshareInstrumentId({ market: "SZ", symbol: "159915" })).toBeUndefined();
    expect(toAshareInstrumentId({ market: "US", symbol: "AAPL" })).toBeUndefined();
  });
});
