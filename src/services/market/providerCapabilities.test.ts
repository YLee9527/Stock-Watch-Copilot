import { describe, expect, it } from "vitest";
import { SINA_CAPABILITY, supportsProviderFeature } from "./providerCapabilities";
import { toProviderSymbol } from "./providers/symbolMapper";

describe("market provider capabilities", () => {
  it("derives Beijing support from the feature capability", () => {
    expect(supportsProviderFeature(SINA_CAPABILITY, "marketUniverse", "BJ")).toBe(true);
    expect(supportsProviderFeature(SINA_CAPABILITY, "companyInfo", "BJ")).toBe(false);
  });

  it("keeps provider symbols separate from the durable instrument identity", () => {
    expect(toProviderSymbol({ market: "BJ", symbol: "920288" }, "sina")).toBe("bj920288");
    expect(toProviderSymbol({ market: "BJ", symbol: "920288" }, "tencent")).toBe("bj920288");
  });
});
