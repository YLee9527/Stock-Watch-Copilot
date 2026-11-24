import { useEffect, useState } from "react";
import type { StockReviewNote, StockTimelineItem, StockTimelinePage, StockTimelineSourceType } from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { normalizeXueqiuPostUrl, xueqiuNoteTag } from "../services/information/xueqiuLinks";
import { XueqiuContentButton } from "./XueqiuContent";
import { StorageService } from "../services/storage/StorageService";

const storage = new StorageService();
const filters: Array<"all" | StockTimelineSourceType> = ["all", "trade", "plan_price_change", "technical_alert", "price_alert", "technical_ai_report", "ai_report", "review_note"];

export function StockReviewTimeline({ stockCardId, language }: {
  stockCardId: string;
  language: SupportedLanguage;
}) {
  const labels = language === "zh-CN" ? zhLabels : enLabels;
  const [filter, setFilter] = useState<(typeof filters)[number]>("all");
  const [page, setPage] = useState<StockTimelinePage>({ items: [], nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState("");
  const [tags, setTags] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(append = false) {
    setLoading(true);
    setError(null);
    try {
      const next = await storage.loadStockTimeline(stockCardId, filter === "all" ? [] : [filter], append ? page.nextCursor : null, 50);
      setPage((current) => ({ items: append ? [...current.items, ...next.items] : next.items, nextCursor: next.nextCursor }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : labels.loadFailed);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(false); }, [stockCardId, filter]);

  async function saveNote() {
    const value = content.trim();
    if (!value) return;
    const now = new Date().toISOString();
    const existing = editingId ? page.items.find((item) => item.sourceId === editingId) : null;
    const note: StockReviewNote = {
      id: editingId ?? createId("review-note"), stockCardId, content: value,
      tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 8),
      occurredAt: existing?.occurredAt ?? now, createdAt: existing?.occurredAt ?? now, updatedAt: now
    };
    try {
      setError(null);
      await storage.saveStockReviewNote(note);
      setContent(""); setTags(""); setEditingId(null); await load(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : labels.saveFailed); }
  }

  function edit(item: StockTimelineItem) {
    setEditingId(item.sourceId);
    setContent(String(item.detailParams.content ?? ""));
    setTags(item.tags.join(", "));
  }

  async function remove(item: StockTimelineItem) {
    try {
      setError(null);
      await storage.deleteStockReviewNote(item.sourceId);
      if (editingId === item.sourceId) { setEditingId(null); setContent(""); setTags(""); }
      await load(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : labels.removeFailed); }
  }

  return (
    <section className="review-timeline-section">
      <div className="review-note-editor">
        <textarea maxLength={4000} value={content} onChange={(event) => setContent(event.target.value)} placeholder={labels.notePlaceholder} />
        <div><input value={tags} onChange={(event) => setTags(event.target.value)} placeholder={labels.tagsPlaceholder} /><button type="button" onClick={() => void saveNote()}>{editingId ? labels.save : labels.add}</button></div>
      </div>
      <div className="timeline-filters">
        {filters.map((item) => <button className={filter === item ? "active" : ""} type="button" key={item} onClick={() => setFilter(item)}>{labels.filters[item]}</button>)}
      </div>
      <div className="timeline-list">
        {error ? <div className="timeline-error"><span>{error}</span><button type="button" onClick={() => void load(false)}>{labels.retry}</button></div> : null}
        {page.items.map((item) => {
          const detail = timelineDetail(item, language);
          const [firstLine, ...remaining] = detail.split("\n");
          const sourceUrl = item.sourceType === "review_note" && item.tags.includes(xueqiuNoteTag)
            ? normalizeXueqiuPostUrl(firstLine) : null;
          const postId = sourceUrl?.split("/").at(-1);
          const description = sourceUrl ? remaining.join("\n") : detail;
          return (
            <article className="timeline-item" key={`${item.sourceType}:${item.sourceId}`}>
              <time>{new Date(item.occurredAt).toLocaleString(language)}</time>
              <div>
                <b>{timelineTitle(item, language)}</b>
                {description && <p>{description}</p>}
                {postId && <XueqiuContentButton request={{ kind: "post", id: postId }}
                  label={language === "zh-CN" ? "查看雪球原帖" : "View Xueqiu post"} />}
                {item.tags.length ? <div className="timeline-tags">{item.tags.map((tag) => <span key={tag}>{tag}</span>)}</div> : null}
              </div>
              {item.sourceType === "review_note" ? <div><button type="button" onClick={() => edit(item)}>{labels.edit}</button><button className="danger-link" type="button" onClick={() => void remove(item)}>{labels.remove}</button></div> : null}
            </article>
          );
        })}
        {!loading && page.items.length === 0 ? <p className="empty-copy">{labels.empty}</p> : null}
        {loading ? <p className="empty-copy">{labels.loading}</p> : null}
        {page.nextCursor && !loading ? <button className="timeline-load-more" type="button" onClick={() => void load(true)}>{labels.more}</button> : null}
      </div>
    </section>
  );
}

function timelineTitle(item: StockTimelineItem, language: SupportedLanguage): string {
  const names = language === "zh-CN"
    ? { trade: "交易记录", plan_price_change: "计划价格变更", technical_alert: "技术条件触发", price_alert: "计划价格提醒", technical_ai_report: "AI 技术解读", ai_report: "AI 综合分析", review_note: "复盘笔记" }
    : { trade: "Trade", plan_price_change: "Plan price changed", technical_alert: "Technical alert", price_alert: "Plan price alert", technical_ai_report: "AI technical report", ai_report: "AI analysis", review_note: "Review note" };
  return names[item.sourceType];
}

function timelineDetail(item: StockTimelineItem, language: SupportedLanguage): string {
  const p = item.detailParams;
  if (item.sourceType === "review_note") return String(p.content ?? "");
  if (item.sourceType === "trade") return `${p.quantity ?? ""} × ${p.unitPrice ?? ""} = ${p.amount ?? ""}${p.note ? ` · ${p.note}` : ""}`;
  if (item.sourceType === "ai_report" || item.sourceType === "technical_ai_report") return String(p.summary ?? "");
  if (item.sourceType === "price_alert") return String(p.message ?? "");
  if (item.sourceType === "technical_alert") return language === "zh-CN" ? "条件在确认完成的 K 线上成立。" : "Condition matched on a confirmed completed bar.";
  try {
    const payload = JSON.parse(item.payloadJson) as Record<string, number | null>;
    return language === "zh-CN"
      ? `买入价 ${formatNullable(payload.oldPlannedBuyPrice)} → ${formatNullable(payload.newPlannedBuyPrice)}；卖出价 ${formatNullable(payload.oldPlannedSellPrice)} → ${formatNullable(payload.newPlannedSellPrice)}`
      : `Buy ${formatNullable(payload.oldPlannedBuyPrice)} → ${formatNullable(payload.newPlannedBuyPrice)}; sell ${formatNullable(payload.oldPlannedSellPrice)} → ${formatNullable(payload.newPlannedSellPrice)}`;
  } catch { return ""; }
}

function formatNullable(value: number | null | undefined): string { return value == null ? "--" : String(value); }
function createId(prefix: string): string { return `${prefix}-${crypto.randomUUID()}`; }

const zhLabels = { notePlaceholder: "记录本次观察、判断或后续验证结果…", tagsPlaceholder: "标签，用逗号分隔", add: "添加笔记", save: "保存", edit: "编辑", remove: "删除", empty: "暂无复盘记录", loading: "正在加载…", more: "加载更多", retry: "重试", loadFailed: "复盘记录加载失败", saveFailed: "笔记保存失败", removeFailed: "笔记删除失败", filters: { all: "全部", trade: "交易", plan_price_change: "计划", technical_alert: "技术提醒", price_alert: "价格提醒", technical_ai_report: "技术 AI", ai_report: "AI", review_note: "笔记" } };
const enLabels = { notePlaceholder: "Record an observation, thesis, or follow-up result…", tagsPlaceholder: "Tags, separated by commas", add: "Add note", save: "Save", edit: "Edit", remove: "Delete", empty: "No review events", loading: "Loading…", more: "Load more", retry: "Retry", loadFailed: "Failed to load timeline", saveFailed: "Failed to save note", removeFailed: "Failed to delete note", filters: { all: "All", trade: "Trades", plan_price_change: "Plans", technical_alert: "Technical", price_alert: "Price alerts", technical_ai_report: "Technical AI", ai_report: "AI", review_note: "Notes" } };
