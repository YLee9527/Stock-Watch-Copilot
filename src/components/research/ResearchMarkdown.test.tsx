import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResearchMarkdown, researchLink, researchReportExcerpt, researchReportTitle } from "./ResearchMarkdown";

const render = (text: string) => renderToStaticMarkup(<ResearchMarkdown text={text} />);

describe("research report Markdown", () => {
  it("reads a leading Markdown title or standalone bold title without promoting sections", () => {
    expect(researchReportTitle("\r\n## **持仓盘前观察**（2026-11-19） ##\r\n## 大盘与板块"))
      .toBe("持仓盘前观察（2026-11-19）");
    expect(researchReportTitle("**持仓盘前观察（2026-11-20）**\n\n北京时间：07:30\n\n## 一、A股盘前背景"))
      .toBe("持仓盘前观察（2026-11-20）");
    expect(researchReportTitle("## [季度业绩](https://example.com) 与 `现金流`")).toBe("季度业绩 与 现金流");
    expect(researchReportTitle("北京时间：07:30\n\n## 一、A股盘前背景")).toBe("");
    expect(researchReportTitle("~~~text\n# 示例\n~~~\n\n## 附录")).toBe("");
  });
  it("takes a plain-text excerpt from older and newer reports without duplicating titles or markup", () => {
    const report = "**季度跟踪**\r\n\r\n~~~text\r\n内部示例\r\n~~~\r\n## 核心判断\r\n| 项目 | 数值 |\r\n| --- | --- |\r\n| 收入 | 10 |\r\n- **收入**增长，见[报告](https://example.com)。";
    expect(researchReportExcerpt(report, true)).toBe("收入增长，见报告。");
    expect(researchReportExcerpt("【核心判断】保持观察", false)).toBe("【核心判断】保持观察");
    expect(researchReportExcerpt("## 标题\n\n---", true)).toBe("");
    expect(researchReportExcerpt("📈".repeat(161), false)).toBe("📈".repeat(160) + "…");
  });
  it("renders headings, emphasis, nested lists, quotations, code and comparison tables", () => {
    const html = render("## 核心判断\n\n**增长**与*风险*\n\n1. 事实\n   - 子项\n2. 推断\n\n> 待核实\n\n```ts\nconst value = 1;\n```\n\n| 周期 | 观点 |\n| --- | ---: |\n| 短期 | 观察 |\n| 长期 | `增长` |\n");
    for (const fragment of ["<h2>核心判断</h2>", "<strong>增长</strong>", "<em>风险</em>", '<ol start="1">', "<ul>", "子项", "<blockquote>", "<pre><code>const value = 1;", "<table>", '<th style="text-align:right">观点</th>', "<code>增长</code>"]) {
      expect(html).toContain(fragment);
    }
  });
  it("opens only public web links and treats HTML and image markup as text", () => {
    const html = render('[来源](https://example.com/report)\n\n[危险](javascript:alert%281%29)\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n![图](https://example.com/pixel.png)');
    expect(html).toContain('href="https://example.com/report"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
    for (const value of ["file:///etc/passwd", "data:text/html,test", "https://user:secret@example.com", "//example.com", "tauri://localhost"]) expect(researchLink(value)).toBeNull();
  });
  it("keeps legacy plain text and bare source URLs readable", () => {
    const html = render("【核心判断】保持观察\n第一行\n第二行\n\nhttps://example.com/report。\n\n| 无表头分隔 | 保留原文 |");
    expect(html).toContain('<strong class="research-section-label">【核心判断】</strong>保持观察<br/>第一行<br/>第二行');
    expect(html).toContain('href="https://example.com/report"');
    expect(html).not.toContain("<table>");
  });
  it("highlights key takeaways while preserving bold nesting and code literals", () => {
    const html = render("## **核心判断**\n\n==**关键风险**== 与 **==重要数字==**\n\n`==不高亮==`\n\n==<script>alert(1)</script>==");
    expect(html).toContain("<h2><strong>核心判断</strong></h2>");
    expect(html).toContain("<mark><strong>关键风险</strong></mark>");
    expect(html).toContain("<strong><mark>重要数字</mark></strong>");
    expect(html).toContain("<code>==不高亮==</code>");
    expect(html).toContain("<mark>&lt;script&gt;alert(1)&lt;/script&gt;</mark>");
    expect(html).not.toContain("<script>");
  });
});
