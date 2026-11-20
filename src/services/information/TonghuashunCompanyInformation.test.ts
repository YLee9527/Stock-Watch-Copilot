import { expect, it, vi } from "vitest";
import { CompanyInformationService } from "./CompanyInformationService";
import { parseTonghuashunCompanyInformation, tonghuashunCompanyRequest } from "./TonghuashunCompanyInformation";

it("loads separate Tonghuashun news, all-category notices and research lists", async () => {
  const stock = { market: "SZ", symbol: "002463" } as const;
  const fetchText = vi.fn(async ({ url }: { url: string }) => {
    const request = new URL(url);
    expect(request.searchParams.get("code")).toBe("002463");
    expect(request.searchParams.get("marketId")).toBe("33");
    const row = { title: "测试资料", publishTime: Date.parse("2026-11-19T17:30:00Z"), source: "测试证券", author: "测试分析师" };
    const response = request.pathname.endsWith("/notices")
      ? { noticeList: [{ ...row, jumpUrl: "http://news.10jqka.com.cn/field/sn/20261120/1.shtml" }] }
      : request.pathname.endsWith("/reports")
        ? { reportList: [{ ...row, jumpUrl: "http://news.10jqka.com.cn/field/sr/20261120/2.shtml" }] }
        : { newsList: [{ ...row, jumpUrl: "https://news.10jqka.com.cn/20261120/c3.shtml" }] };
    return { statusCode: 200, text: JSON.stringify({ status_code: 0, data: response }) };
  });
  const service = new CompanyInformationService({ provider: "tonghuashun", fetchText });
  const { sources } = await service.loadSnapshot(stock);
  const requests = fetchText.mock.calls.map(([request]) => new URL(request.url));
  expect(requests.map(url => url.pathname)).toEqual([
    "/timeline_web/web/v1/news/list/", "/stock_page/api/v1/stockpage/notices", "/stock_page/api/v1/stockpage/reports"
  ]);
  expect(requests[0].searchParams.get("offset")).toBe("first");
  expect(requests[1].searchParams.get("noticeCategory")).toBe("all");
  expect(sources.companyNews).toMatchObject({ items: [{ publishedAt: "2026-11-20 01:30", sourceName: "同花顺" }] });
  expect(sources.companyAnnouncement).toMatchObject({
    items: [{ publishedAt: "2026-11-20", url: "https://news.10jqka.com.cn/field/sn/20261120/1.shtml" }]
  });
  expect(sources.researchReport).toMatchObject({ items: [{ organization: "测试证券", analyst: "测试分析师", url: "https://news.10jqka.com.cn/field/sr/20261120/2.shtml" }] });
  const shanghai = tonghuashunCompanyRequest({ market: "SH", symbol: "600519" }, "researchReport");
  expect(shanghai?.url).toContain("marketId=17");
});

it("treats provider errors or mismatched list types as failures", () => {
  expect(() => parseTonghuashunCompanyInformation('{"status_code":1,"data":{"reportList":[]}}', "researchReport")).toThrow();
  expect(() => parseTonghuashunCompanyInformation('{"status_code":0,"data":{"newsList":[]}}', "researchReport")).toThrow();
  expect(parseTonghuashunCompanyInformation('{"status_code":0,"data":{"reportList":[]}}', "researchReport")).toEqual([]);
});
