import { openUrl } from "@tauri-apps/plugin-opener";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeExternalUrl, openValidatedExternalUrl } from "./externalUrl";
import {
  parseSinaCompanyAnnouncements,
  parseSinaCompanyNews,
  parseSinaResearchReports
} from "./SinaCompanyInformationParser";
import { CompanyInformationService, toAiNewsSnapshot } from "./CompanyInformationService";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

afterEach(() => {
  delete (globalThis as typeof globalThis & { isTauri?: boolean }).isTauri;
  vi.clearAllMocks();
});

const newsHtml = `
  <div>个股相关资讯</div>
  2026-08-20&nbsp;15:16&nbsp;&nbsp;<a href="https://finance.sina.com.cn/example.shtml">公司资讯标题</a><br>
`;
const announcementHtml = `
  <div>快速通道</div>
  2026-08-13&nbsp;<a href="/corp/view/vCB_AllBulletinDetail.php?id=1">公司公告标题</a><br>
`;
const reportHtml = `
  <table><tr><th>序号</th><th>标题</th><th>报告类型</th><th>发布日期</th><th>机构</th><th>研究员</th></tr><tr>
    <td>1</td><td><a title="完整研究报告标题" href="//stock.finance.sina.com.cn/report/1.phtml">缩略标题</a></td>
    <td>公司</td><td>2026-08-19</td><td><span>测试证券</span></td><td>研究员甲</td>
  </tr></table>
`;

describe("Sina company information parsers", () => {
  it("parses news, announcements, and research metadata", () => {
    const news = parseSinaCompanyNews(newsHtml, "https://vip.stock.finance.sina.com.cn/news");
    const announcements = parseSinaCompanyAnnouncements(announcementHtml, "https://vip.stock.finance.sina.com.cn/list");
    const reports = parseSinaResearchReports(reportHtml, "https://stock.finance.sina.com.cn/list");

    expect(news[0]).toMatchObject({ title: "公司资讯标题", publishedAt: "2026-08-20 15:16", kind: "companyNews" });
    expect(announcements[0]).toMatchObject({ title: "公司公告标题", url: "https://vip.stock.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?id=1" });
    expect(reports[0]).toMatchObject({
      title: "完整研究报告标题",
      reportType: "公司",
      organization: "测试证券",
      analyst: "研究员甲"
    });
  });

  it("rejects unsafe external URLs", () => {
    expect(normalizeExternalUrl("http://finance.sina.com.cn/a", "https://finance.sina.com.cn/")).toBeNull();
    expect(normalizeExternalUrl("https://example.com/a", "https://finance.sina.com.cn/")).toBeNull();
    expect(normalizeExternalUrl("not a url", "not a base")).toBeNull();
    expect(normalizeExternalUrl("//cj.sina.cn/articles/1", "https://finance.sina.com.cn/")).toBe("https://cj.sina.cn/articles/1");
  });

  it("rejects an unexpected page structure instead of treating it as an empty list", () => {
    expect(() => parseSinaCompanyNews("<html></html>", "https://vip.stock.finance.sina.com.cn/news")).toThrow(/structure/);
    expect(() => parseSinaResearchReports("<html></html>", "https://stock.finance.sina.com.cn/list")).toThrow(/structure/);
  });

  it("uses the native opener when running in Tauri", async () => {
    (globalThis as typeof globalThis & { isTauri?: boolean }).isTauri = true;
    await expect(openValidatedExternalUrl("https://finance.sina.com.cn/example.shtml")).resolves.toBe(true);
    expect(openUrl).toHaveBeenCalledWith("https://finance.sina.com.cn/example.shtml");
  });
});

describe("CompanyInformationService", () => {
  it("caches each symbol and information kind independently", async () => {
    const fetchText = vi.fn(async ({ url }: { url: string }) => ({ statusCode: 200, text: fixtureFor(url) }));
    const service = new CompanyInformationService({ fetchText, now: () => new Date("2026-08-20T10:00:00.000Z") });

    const first = await service.loadSnapshot({ market: "SH", symbol: "688276" });
    const second = await service.loadSnapshot({ market: "SH", symbol: "688276" });
    await service.loadSnapshot({ market: "SZ", symbol: "000001" });

    expect(fetchText).toHaveBeenCalledTimes(6);
    expect(first.sources.companyNews.state).toBe("fresh");
    expect(second.sources.researchReport.state).toBe("fresh");
  });

  it("freezes cached state into the AI snapshot when a forced refresh fails", async () => {
    let failing = false;
    const fetchText = vi.fn(async ({ url }: { url: string }) => {
      if (failing) throw new Error("network unavailable");
      return { statusCode: 200, text: fixtureFor(url) };
    });
    const service = new CompanyInformationService({ fetchText, now: () => new Date("2026-08-20T10:00:00.000Z") });
    const fresh = await service.loadSnapshot({ market: "SH", symbol: "688276" });
    failing = true;
    const fallback = await service.loadSnapshot({ market: "SH", symbol: "688276" }, true);
    const aiSnapshot = toAiNewsSnapshot(fallback);

    expect(fallback.sources.companyNews).toMatchObject({ state: "cached", fetchedAt: fresh.sources.companyNews.fetchedAt });
    expect(aiSnapshot.sources.every((source) => source.state === "cached")).toBe(true);
    expect(aiSnapshot.items.every((item) => item.cacheState === "cached")).toBe(true);
  });

  it("does not request unsupported markets", async () => {
    const fetchText = vi.fn();
    const service = new CompanyInformationService({ fetchText });
    const snapshot = await service.loadSnapshot({ market: "ETF", symbol: "510300" });
    expect(fetchText).not.toHaveBeenCalled();
    expect(snapshot.sources.companyNews.state).toBe("unsupported");
  });

  it("loads all three Eastmoney lists and preserves that source's cached data on failure", async () => {
    const responses = {
      "np-listapi.eastmoney.com": { code: 1, data: { list: [
        { Art_Title: "公司新闻", Art_ShowTime: "2026-11-20 09:15:00", Art_Url: "http://finance.eastmoney.com/a/123.html" }
      ] } },
      "np-anotice-stock.eastmoney.com": { success: 1, data: { list: [
        { title: "公司公告", notice_date: "2026-11-20", art_code: "AN123", codes: [{ stock_code: "002463" }] },
        { title: "其他公司公告", notice_date: "2026-11-20", art_code: "AN456", codes: [{ stock_code: "000001" }] }
      ] } },
      "reportapi.eastmoney.com": { data: [
        { title: "公司研报", publishDate: "2026-11-20", orgSName: "测试证券", encodeUrl: "abc+=" }
      ] }
    };
    let failing = false;
    const fetchText = vi.fn(async ({ url }: { url: string }) => {
      const host = new URL(url).hostname as keyof typeof responses;
      return { statusCode: 200, text: JSON.stringify(failing ? {} : responses[host]) };
    });
    const service = new CompanyInformationService({ provider: "eastmoney", fetchText, now: () => new Date("2026-11-19T17:00:00Z") });
    const stock = { market: "SZ", symbol: "002463" } as const;
    const { sources } = await service.loadSnapshot(stock);
    expect(sources.companyNews.items).toMatchObject([{ sourceName: "东方财富", publishedAt: "2026-11-20 09:15", url: "https://finance.eastmoney.com/a/123.html" }]);
    expect(sources.companyAnnouncement.items).toMatchObject([{ title: "公司公告", url: "https://data.eastmoney.com/notices/detail/002463/AN123.html" }]);
    expect(sources.researchReport.items).toMatchObject([{ organization: "测试证券", url: "https://data.eastmoney.com/report/zw_stock.jshtml?encodeUrl=abc%2B%3D" }]);
    expect(fetchText.mock.calls.map(([request]) => request.url)).toEqual(expect.arrayContaining([
      expect.stringContaining("mTypeAndCode=0.002463"),
      expect.stringContaining("stock_list=002463"),
      expect.stringContaining("endTime=2026-11-20")
    ]));
    failing = true;
    const fallback = await service.loadSnapshot(stock, true);
    expect(fallback.sources.companyAnnouncement).toMatchObject({ state: "cached", items: sources.companyAnnouncement.items });
  });
});

function fixtureFor(url: string): string {
  if (url.includes("AllNewsStock")) return newsHtml;
  if (url.includes("AllBulletin")) return announcementHtml;
  return reportHtml;
}
