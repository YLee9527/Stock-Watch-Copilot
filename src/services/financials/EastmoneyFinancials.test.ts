import { afterEach, describe, expect, it, vi } from "vitest";
import { loadEastmoneyFinancials } from "./EastmoneyFinancials";

afterEach(() => vi.unstubAllGlobals());

const period = "2026-09-30 00:00:00";

describe("Eastmoney financial statements", () => {
  it.each([
    ["CN:SZ:000001", "000001.SZ", "3", "B"],
    ["CN:SH:601318", "601318.SH", "2", "I"],
    ["CN:SH:600030", "600030.SH", "1", "S"]
  ])("maps the specialized template for %s", async (instrument, security, type, tablePrefix) => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
      const name = url.searchParams.get("reportName") ?? "";
      calls.push(name);
      expect(url.searchParams.get("filter")).toBe(`(SECUCODE="${security}")`);
      if (name.endsWith("INCOME")) {
        expect(url.searchParams.get("columns")).toBe("SECUCODE,REPORT_DATE,CURRENCY,OPERATE_INCOME,PARENT_NETPROFIT");
      }
      const base = { SECUCODE: security, REPORT_DATE: period, CURRENCY: "CNY" };
      const row = name.endsWith("COMPANYTPYE") ? { ...base, COMPANY_TYPE: type }
        : name.endsWith("INCOME") ? { ...base, OPERATE_INCOME: 120.34, TOTAL_OPERATE_INCOME: 200, PARENT_NETPROFIT: -9.01 }
        : name.endsWith("BALANCE") ? { ...base, TOTAL_ASSETS: 200, TOTAL_LIABILITIES: 90, TOTAL_EQUITY: 110 }
        : name.endsWith("CASHFLOW") ? { ...base, NETCASH_OPERATE: 0, NETCASH_INVEST: -10, NETCASH_FINANCE: 15 }
        : { ...base, PUBLISH_SITUATIONS: "AN202610270001234567" };
      return Response.json({ success: true, result: { data: [row] } });
    }));

    const snapshot = await loadEastmoneyFinancials(instrument, true);
    expect(calls).toEqual(expect.arrayContaining(["INCOME", "BALANCE", "CASHFLOW"].map(kind => `RPT_F10_FINANCE_${tablePrefix}${kind}`)));
    expect(snapshot.unavailable).toEqual([]);
    expect(snapshot.reports).toEqual([{
      end: "2026-09-30",
      amounts: {
        revenue: 12034, netProfit: -901, assets: 20000, liabilities: 9000, equity: 11000,
        operatingCashFlow: 0, investingCashFlow: -1000, financingCashFlow: 1500
      }
    }]);
    expect(snapshot.originalReports["2026-09-30"]).toContain("AN202610270001234567.html");
  });

  it("distinguishes an unsupported security from a mismatched issuer", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
      if (url.searchParams.get("filter")?.includes("430047")) {
        return Response.json({ success: false, code: 9201, result: null });
      }
      return Response.json({ success: true, result: { data: [{ SECUCODE: "002463.SZ", COMPANY_TYPE: "4" }] } });
    }));
    const unsupported = await loadEastmoneyFinancials("CN:BJ:430047", true);
    const mismatched = await loadEastmoneyFinancials("CN:SH:600519", true);
    expect(unsupported).toMatchObject({ reports: [], unavailable: [] });
    expect(mismatched).toMatchObject({ reports: [], unavailable: ["income", "balance", "cash"] });
  });
});
