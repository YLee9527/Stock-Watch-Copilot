import type { CompanyInformationItem, CompanyInformationKind } from "../../types/domain";
import { normalizeExternalUrl } from "./externalUrl";

const listLimit = 20;

export function parseSinaCompanyNews(html: string, baseUrl: string): CompanyInformationItem[] {
  return parseDatedLinks(requiredSectionFrom(html, "个股相关资讯"), "companyNews", baseUrl, true);
}

export function parseSinaCompanyAnnouncements(html: string, baseUrl: string): CompanyInformationItem[] {
  return parseDatedLinks(requiredSectionFrom(html, "快速通道"), "companyAnnouncement", baseUrl, false);
}

export function parseSinaResearchReports(html: string, baseUrl: string): CompanyInformationItem[] {
  if (!html.includes("发布日期")) throw new Error("Research report page structure is unavailable");
  const items: CompanyInformationItem[] = [];
  const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  for (const rowMatch of html.matchAll(rowPattern)) {
    const cells = Array.from(rowMatch[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), (match) => match[1]);
    if (cells.length < 6) continue;
    const link = cells[1].match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    const href = link?.[1].match(/href\s*=\s*(['"])(.*?)\1/i)?.[2] ?? null;
    const fullTitle = link?.[1].match(/title\s*=\s*(['"])(.*?)\1/i)?.[2];
    const title = decodeHtmlText(fullTitle ?? link?.[2] ?? "");
    if (!title) continue;
    items.push({
      kind: "researchReport",
      sourceName: "新浪财经",
      title,
      url: normalizeExternalUrl(href, baseUrl),
      publishedAt: normalizeDate(decodeHtmlText(cells[3])),
      summary: "",
      relevance: null,
      reportType: decodeHtmlText(cells[2]) || null,
      organization: decodeHtmlText(cells[4]) || null,
      analyst: decodeHtmlText(cells[5]) || null
    });
    if (items.length === listLimit) break;
  }
  return items;
}

function parseDatedLinks(
  html: string,
  kind: Exclude<CompanyInformationKind, "researchReport">,
  baseUrl: string,
  includesTime: boolean
): CompanyInformationItem[] {
  const items: CompanyInformationItem[] = [];
  const pattern = /(\d{4}-\d{2}-\d{2})(?:(?:&nbsp;)|\s)*(?:(\d{2}:\d{2})(?:(?:&nbsp;)|\s)*)?<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(pattern)) {
    const href = match[3].match(/href\s*=\s*(['"])(.*?)\1/i)?.[2] ?? null;
    const title = decodeHtmlText(match[4]);
    if (!title) continue;
    items.push({
      kind,
      sourceName: "新浪财经",
      title,
      url: normalizeExternalUrl(href, baseUrl),
      publishedAt: includesTime && match[2] ? `${match[1]} ${match[2]}` : match[1],
      summary: "",
      relevance: null,
      reportType: null,
      organization: null,
      analyst: null
    });
    if (items.length === listLimit) break;
  }
  return items;
}

function requiredSectionFrom(html: string, marker: string): string {
  const index = html.indexOf(marker);
  if (index < 0) throw new Error("Company information page structure is unavailable");
  return html.slice(index);
}

function normalizeDate(value: string): string | null {
  const match = value.match(/\d{4}-\d{2}-\d{2}/);
  return match?.[0] ?? null;
}

function decodeHtmlText(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/\s+/g, " ")
    .trim();
}
