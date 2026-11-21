import { Fragment, memo, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useI18n } from "../../services/i18n/useI18n";

export function researchLink(value: string): string | null {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
      ? url.href : null;
  } catch { return null; }
}

export function ResearchLink({ url, children }: { url: string; children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const { language } = useI18n();
  const href = researchLink(url);
  if (!href) return <span>{children}</span>;
  return <><a href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => {
    if (!isTauri()) return;
    event.preventDefault();
    setFailed(false);
    void openUrl(href).catch(() => setFailed(true));
  }}>{children}</a>{failed && <small role="alert" className="research-link-error">{language === "zh-CN" ? " 无法打开浏览器，请重试或复制链接。" : " Could not open the browser. Retry or copy the link."}</small>}</>;
}

const inlineTokens = /(`+)([^`\n]+?)\1|\[([^\]\n]+)\]\(([^\s)]+)\)|\*\*([^\n]+?)\*\*|__([^\n]+?)__|~~([^\n]+?)~~|\*([^*\n]+)\*|_([^_\n]+)_|==([^\n]+?)==|【([^】\n]{1,40})】|https?:\/\/[^\s<>]+/g;

// A deliberately bounded Markdown subset for research reports. All source
// content stays React text: no raw HTML, remote images, or executable URLs.
function inline(text: string, depth = 0): ReactNode {
  if (depth > 8) return text;
  const result: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(inlineTokens)) {
    const at = match.index!;
    result.push(text.slice(last, at));
    const [token, ticks, code, label, url, bold, strong, deleted, emphasis, italic, highlight, section] = match;
    let node: ReactNode;
    if (ticks) node = <code>{code}</code>;
    else if (url) node = <ResearchLink url={url}>{inline(label, depth + 1)}</ResearchLink>;
    else if (bold || strong) node = <strong>{inline(bold || strong, depth + 1)}</strong>;
    else if (deleted) node = <del>{inline(deleted, depth + 1)}</del>;
    else if (emphasis || italic) node = <em>{inline(emphasis || italic, depth + 1)}</em>;
    else if (highlight) node = <mark>{inline(highlight, depth + 1)}</mark>;
    else if (section) node = <strong className="research-section-label">【{section}】</strong>;
    else {
      const address = token.replace(/[.,;，。；）]+$/, "");
      node = <><ResearchLink url={address}>{address}</ResearchLink>{token.slice(address.length)}</>;
    }
    result.push(<Fragment key={at}>{node}</Fragment>);
    last = at + token.length;
  }
  result.push(text.slice(last));
  return result;
}
const listItem = /^(\s*)([-+*]|\d+[.)])\s+(.+)$/;
const heading = /^(#{1,6})\s+(.+?)(?:\s+#+)?$/;
const fence = /^\s*(`{3,}|~{3,})(.*)$/;
function closingFence(marker: string): RegExp {
  return new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`);
}

function plainInline(text: string, depth = 0): string {
  if (depth > 8) return text;
  return text.replace(inlineTokens, (token, ticks, code, label, url, bold, strong, deleted, emphasis, italic, highlight) => {
    const formatted = url ? label : bold || strong || deleted || emphasis || italic || highlight;
    return ticks ? code : formatted ? plainInline(formatted, depth + 1) : token;
  });
}

export function researchReportTitle(report: string): string {
  const firstLine = report.split(/\r\n?|\n/).find(line => line.trim());
  if (!firstLine) return "";
  const markdownTitle = firstLine.match(heading)?.[2];
  const boldTitle = firstLine.trim().match(/^(?:\*\*(.+?)\*\*|__(.+?)__)$/);
  return plainInline(markdownTitle ?? boldTitle?.[1] ?? boldTitle?.[2] ?? "").trim();
}

const rule = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
function cells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map(s => s.trim().replace(/\\\|/g, "|"));
}
function tableAt(lines: string[], i: number): boolean {
  return lines[i]?.includes("|") && !!lines[i + 1]?.includes("|")
    && cells(lines[i + 1]).every(cell => /^:?-{3,}:?$/.test(cell))
    && cells(lines[i]).length === cells(lines[i + 1]).length;
}

export function researchReportExcerpt(report: string, hasTitle: boolean): string {
  const lines = report.trim().split(/\r\n?|\n/);
  for (let i = hasTitle ? 1 : 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const code = line.match(fence);
    if (code) {
      const close = closingFence(code[1]);
      while (++i < lines.length && !close.test(lines[i])) { /* skip code */ }
      continue;
    }
    if (tableAt(lines, i)) {
      i++;
      while (lines[i + 1]?.trim() && lines[i + 1].includes("|")) i++;
      continue;
    }
    if (!line || heading.test(line) || rule.test(line)) continue;
    const text = plainInline((line.match(listItem)?.[3] ?? line).replace(/^>\s*/, ""))
      .replace(/\s+/g, " ").trim();
    if (!text) continue;
    const characters = Array.from(text);
    return characters.length > 160 ? characters.slice(0, 160).join("").trimEnd() + "…" : text;
  }
  return "";
}

function blockStart(lines: string[], i: number): boolean {
  const line = lines[i] ?? "";
  return !line.trim() || heading.test(line) || fence.test(line) || rule.test(line)
    || /^>\s?/.test(line) || listItem.test(line) || tableAt(lines, i);
}
function blocks(source: string, depth = 0): ReactNode[] {
  if (depth > 12) return [source];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const output: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const start = i, line = lines[i];
    if (!line.trim()) { i++; continue; }
    const code = line.match(fence);
    const title = line.match(heading);
    if (code) {
      const content: string[] = [];
      i++;
      const close = closingFence(code[1]);
      while (i < lines.length && !close.test(lines[i])) content.push(lines[i++]);
      i++;
      output.push(<pre key={start}><code>{content.join("\n")}</code></pre>);
    } else if (title) {
      const Tag = `h${title[1].length}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      output.push(<Tag key={start}>{inline(title[2])}</Tag>); i++;
    } else if (rule.test(line)) { output.push(<hr key={start} />); i++; }
    else if (tableAt(lines, i)) {
      const headers = cells(line), dividers = cells(lines[i + 1]);
      const align = dividers.map(s => s.startsWith(":") && s.endsWith(":") ? "center" as const : s.endsWith(":") ? "right" as const : "left" as const);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(cells(lines[i++]));
      output.push(<div className="research-table" tabIndex={0} key={start}><table>
        <thead><tr>{headers.map((h, n) => <th key={n} style={{ textAlign: align[n] }}>{inline(h)}</th>)}</tr></thead>
        <tbody>{rows.map((row, n) => <tr key={n}>{headers.map((_, c) => <td key={c} style={{ textAlign: align[c] }}>{inline(row[c] ?? "")}</td>)}</tr>)}</tbody>
      </table></div>);
    } else if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ""));
      output.push(<blockquote key={start}>{blocks(quote.join("\n"), depth + 1)}</blockquote>);
    } else if (listItem.test(line)) {
      const first = line.match(listItem)!;
      const ordered = /^\d/.test(first[2]);
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const item = lines[i].match(listItem);
        if (!item || item[1].length !== first[1].length || /^\d/.test(item[2]) !== ordered) break;
        const contents = [item[3]];
        i++;
        while (i < lines.length && lines[i].trim() && (lines[i].match(/^\s+/)?.[0].length ?? 0) > first[1].length) {
          contents.push(lines[i++].slice(first[1].length + 2));
        }
        items.push(<li key={items.length}>{blocks(contents.join("\n"), depth + 1)}</li>);
      }
      output.push(ordered ? <ol key={start} start={parseInt(first[2])}>{items}</ol> : <ul key={start}>{items}</ul>);
    } else {
      const paragraph = [line]; i++;
      while (i < lines.length && !blockStart(lines, i)) paragraph.push(lines[i++]);
      output.push(<p key={start}>{paragraph.map((s, n) => <Fragment key={n}>{n > 0 && <br />}{inline(s)}</Fragment>)}</p>);
    }
  }
  return output;
}

export const ResearchMarkdown = memo(function ResearchMarkdown({ text }: { text: string }) {
  return <div className="research-markdown">{blocks(text)}</div>;
});
