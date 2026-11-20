import { expect, it, vi } from "vitest";
import { CompanyInformationService } from "./CompanyInformationService";
import { parseTencentCompanyInformation } from "./TencentCompanyInformation";

const stock = { market: "SZ", symbol: "002463" } as const;

it("loads Tencent news, announcements and research with the corresponding detail and overview links", async () => {
  const fetchText = vi.fn(async ({ url }: { url: string }) => {
    const query = new URL(url).searchParams;
    const report = query.get("_var") === "gg_yjbg";
    const news = query.get("type") === "2";
    const id = report ? "res123" : news ? "nes123" : "nos123";
    expect(query.get("symbol")).toBe("sz002463");
    expect(query.get("n")).toBe("20");
    if (!report && !news) expect(query.get("_appver")).toBe("1.0");
    const row = {
      title: report ? "【测试证券】公司研报" : "公司资料",
      id, symbol: "sz002463", time: "2026-11-20 15:30:23", typeStr: "季度点评",
      url: news ? "https://gu.qq.com/resources/shy/news/detail-v2/index.html#/index?id=nes123&s=b" : ""
    };
    const rows = [row, row, { ...row, id: "other", symbol: "sz000001" }];
    return { statusCode: 200, text: `${query.get("_var")}=${JSON.stringify({ code: 0, data: { data: rows } })};` };
  });
  const service = new CompanyInformationService({ provider: "tencent", fetchText });
  const { sources } = await service.loadSnapshot(stock);
  expect(fetchText).toHaveBeenCalledTimes(3);
  expect(sources.companyNews).toMatchObject({
    state: "fresh", overviewUrl: "https://gu.qq.com/sz002463/gp/news",
    items: [{ publishedAt: "2026-11-20 15:30", url: "https://gu.qq.com/resources/shy/news/detail-v2/index.html#/index?id=nes123&s=b" }]
  });
  expect(sources.companyAnnouncement).toMatchObject({
    state: "fresh", overviewUrl: "https://gu.qq.com/sz002463/gp/notice",
    items: [{ publishedAt: "2026-11-20", url: "https://gu.qq.com/sz002463/gp/notice/nos123" }]
  });
  expect(sources.researchReport).toMatchObject({
    state: "fresh", overviewUrl: "https://gu.qq.com/sz002463/gp/yjbg",
    items: [{ organization: "测试证券", reportType: "季度点评", url: "https://gu.qq.com/resources/shy/news/detail-v2/index.html#/?id=res123&s=b" }]
  });
});

it("rejects provider errors and unexpected script responses while allowing an empty list", () => {
  expect(() => parseTencentCompanyInformation("finance_notice=alert(1);", stock, "companyNews")).toThrow();
  expect(() => parseTencentCompanyInformation('finance_notice={"code":1,"data":{"data":[]}}', stock, "companyNews")).toThrow();
  expect(parseTencentCompanyInformation('gg_yjbg={"code":0,"data":{"data":[]}}', stock, "researchReport")).toEqual([]);
});
