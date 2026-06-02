import { describe, expect, it } from "vitest";
import { parseSinaQuotes } from "./SinaParser";

describe("parseSinaQuotes", () => {
  it("normalizes A-share and ETF quotes", () => {
    const text = [
      'var hq_str_sh600000="浦发银行,9.300,9.320,9.270,9.430,9.260,9.270,9.280,53640980,501566616.000,3100,9.270,668500,9.260,537400,9.250,303200,9.240,166900,9.230,121100,9.280,10200,9.290,19400,9.300,51600,9.310,98200,9.320,2026-06-02,11:30:00,00,";',
      'var hq_str_sh510300="沪深300ETF华泰柏瑞,4.867,4.868,4.904,4.912,4.856,4.904,4.905,313998879,1533629192.000,49200,4.904,331200,4.903,19900,4.902,16700,4.901,68600,4.900,158100,4.905,246400,4.906,214500,4.907,140600,4.908,250500,4.909,2026-06-02,11:30:00,00,";'
    ].join("\n");

    const quotes = parseSinaQuotes(text, [
      { market: "SH", symbol: "600000" },
      { market: "ETF", symbol: "510300" }
    ]);

    expect(quotes[0]).toMatchObject({ name: "浦发银行", price: 9.27, previousClose: 9.32, status: "ok" });
    expect(quotes[0].changePercent).toBeCloseTo(-0.5364, 3);
    expect(quotes[1]).toMatchObject({ name: "沪深300ETF华泰柏瑞", providerSymbol: "sh510300" });
  });

  it("returns unsupported errors for markets outside Sina MVP support", () => {
    const [quote] = parseSinaQuotes("", [{ market: "US", symbol: "AAPL" }]);
    expect(quote.status).toBe("error");
    expect(quote.errorMessage).toContain("does not support US");
  });
});
