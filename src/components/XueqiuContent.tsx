import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { useInformationAutoRefresh } from "../services/information/useInformationAutoRefresh";
import { canUseTauriTransport } from "../services/market/marketTransport";
import type { NormalizedQuote, StockCard } from "../types/domain";
import { ResearchMarkdown } from "./research/ResearchMarkdown";
import { StockPage } from "./StockPage";
import { XueqiuNoteDialog } from "./XueqiuNoteDialog";

type Request = { kind: "hot" } | { kind: "discussions"; symbol: string } | { kind: "post"; id: string };

interface HotStock { symbol: string; name: string; percent: number | null }
interface Post { id: string; title: string; text: string; author: string; createdAt: number | null; needsFullText?: boolean }
interface PostPage { posts: Post[]; hasMore: boolean }
type Content = { kind: "hot"; stocks: HotStock[] } | ({ kind: "posts"; page: number } & PostPage);

function updatePosts(previous: Content | null, next: Content): Content {
  if (next.kind === "posts" && previous?.kind === "posts" && next.page === 1 && previous.page > 1 && next.hasMore) {
    const latest = new Map(next.posts.map(post => [post.id, post]));
    return { ...previous, posts: [...latest.values(), ...previous.posts.filter(post => !latest.has(post.id))] };
  }
  if (next.kind !== "posts") return next;
  const previousPosts = next.page > 1 && previous?.kind === "posts" ? previous.posts : [];
  const seen = new Set(previousPosts.map(post => post.id));
  const added: Post[] = [];
  for (const post of next.posts) {
    if (seen.has(post.id)) continue;
    seen.add(post.id);
    added.push(post);
  }
  return { ...next, posts: [...previousPosts, ...added], hasMore: next.hasMore && added.length > 0 };
}

async function loadContent(request: Request, page: number): Promise<Content> {
  switch (request.kind) {
    case "hot":
      return { kind: "hot", stocks: await invoke<HotStock[]>("xueqiu_hot_stocks") };
    case "discussions":
      return { kind: "posts", page, ...await invoke<PostPage>("xueqiu_discussions", { symbol: request.symbol, page }) };
    case "post":
      return { kind: "posts", page, hasMore: false, posts: [await invoke<Post>("xueqiu_post", { id: request.id })] };
  }
}

export function XueqiuContentButton({ label, request }: { label: string; request: Request }) {
  const [opened, setOpened] = useState<Request | null>(null);
  return <>
    <button className="ghost-btn xueqiu-link" type="button" onClick={() => setOpened(request)}>{label}</button>
    {opened && <XueqiuContentDialog label={label} request={opened} onClose={() => setOpened(null)} />}
  </>;
}

function XueqiuContentDialog({ label, request, onClose }: { label: string; request: Request; onClose: () => void }) {
  const { language } = useI18n();
  const zh = language === "zh-CN";
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  return <dialog ref={dialog} className="dialog xueqiu-content-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="xueqiu-content-heading">
      <h2 id={titleId}>{label}</h2>
      <button type="button" className="ghost-btn" onClick={close}>{zh ? "关闭" : "Close"}</button>
    </div>
    <XueqiuContent request={request} />
  </dialog>;
}

function PostByline({ post, language }: { post: Post; language: string }) {
  const byline = [post.author, post.createdAt ? new Date(post.createdAt).toLocaleString(language) : ""]
    .filter(Boolean).join(" · ");
  return byline ? <small>{byline}</small> : null;
}

function PostContent({ post, language }: { post: Post; language: string }) {
  return <>
    {post.title && <h3>{post.title}</h3>}
    <PostByline post={post} language={language} />
    {post.text && <ResearchMarkdown text={post.text} />}
  </>;
}

function FullPostContent({ post, language, card }: {
  post: Post;
  language: string;
  card: RefObject<HTMLElement | null>;
}) {
  const zh = language === "zh-CN";
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Post | "failed" | null>(null);
  const id = post.id;

  useEffect(() => {
    const element = card.current;
    if (!element) return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void invoke<Post>("xueqiu_post", { id }).then(full => {
        if (active) setResult(full.text ? full : "failed");
      }).catch(() => {
        if (active) setResult("failed");
      });
    }, { rootMargin: "240px 0px" });
    observer.observe(element);
    return () => { active = false; observer.disconnect(); };
  }, [attempt, card, id]);

  const full = result && result !== "failed" ? result : null;
  return <>
    <PostContent post={full ? { ...post, title: post.title || full.title, text: full.text } : post} language={language} />
    {!result && <small className="xueqiu-full-text-status" role="status">
      {zh ? "正在加载全文…" : "Loading full post…"}
    </small>}
    {result === "failed" && <button type="button" className="ghost-btn xueqiu-full-text-status" onClick={() => {
      setResult(null);
      setAttempt(previous => previous + 1);
    }}>{zh ? "全文加载失败，重试" : "Full post unavailable. Retry"}</button>}
  </>;
}

function XueqiuPostCard({ post, language }: { post: Post; language: string }) {
  const card = useRef<HTMLElement>(null);
  return <article className="xueqiu-post-card" ref={card}>
    {post.needsFullText
      ? <FullPostContent key={post.text} post={post} language={language} card={card} />
      : <PostContent post={post} language={language} />}
  </article>;
}

function XueqiuPostFeed({ posts, language }: { posts: Post[]; language: string }) {
  const feed = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = feed.current;
    if (!element) return;
    const cards = Array.from(element.querySelectorAll<HTMLElement>(":scope > article"));
    const gap = 14;
    let frame = 0;

    const layout = () => {
      const width = element.clientWidth;
      if (!width) return;
      const columns = Math.max(1, Math.floor((width + gap) / (320 + gap)));
      const cardWidth = (width - gap * (columns - 1)) / columns;
      element.style.setProperty("--xueqiu-card-width", `${cardWidth}px`);
      const heights = cards.map(card => card.offsetHeight);
      const bottoms = Array<number>(columns).fill(0);

      // Keep DOM order while placing each card in the first available shortest column.
      cards.forEach((card, index) => {
        const column = bottoms.indexOf(Math.min(...bottoms));
        card.style.left = `${column * (cardWidth + gap)}px`;
        card.style.top = `${bottoms[column]}px`;
        bottoms[column] += heights[index] + gap;
      });

      element.style.height = `${Math.max(0, Math.max(...bottoms) - gap)}px`;
    };

    layout();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(layout);
    });
    observer.observe(element);
    cards.forEach(card => observer.observe(card));
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [posts]);

  return <div className="xueqiu-post-feed" ref={feed}>
    {posts.map(post => <XueqiuPostCard key={post.id} post={post} language={language} />)}
  </div>;
}

type CommunityControls = {
  autoRefresh: boolean;
  refreshIntervalMs: number;
  active: boolean;
  onSaveNote?: () => void;
};

export function XueqiuCommunityPage({ card, quote, onBack, onOpenReview, autoRefresh, refreshIntervalMs, active }: {
  card: StockCard;
  quote?: NormalizedQuote;
  onBack: () => void;
  onOpenReview: () => void;
} & Omit<CommunityControls, "onSaveNote">) {
  const { t } = useI18n();
  const [savingNote, setSavingNote] = useState(false);
  const symbol = card.market + card.symbol;
  const request = useMemo<Request>(() => ({ kind: "discussions", symbol }), [symbol]);
  return <StockPage card={card} quote={quote} title={t("detail.xueqiuCommunity")}
    className="xueqiu-community-page" onBack={onBack}>
    {savingNote && <XueqiuNoteDialog stockCardId={card.id} onClose={() => setSavingNote(false)} onSaved={onOpenReview} />}
    <div className="xueqiu-community-scroll">
      <div className="stock-page-content xueqiu-community-feed">
        <XueqiuContent key={symbol} request={request} controls={{
          autoRefresh, refreshIntervalMs, active,
          onSaveNote: canUseTauriTransport() ? () => setSavingNote(true) : undefined
        }} />
      </div>
    </div>
  </StockPage>;
}

function XueqiuContent({ request, controls }: { request: Request; controls?: CommunityControls }) {
  const { language, t } = useI18n();
  const zh = language === "zh-CN";
  const [content, setContent] = useState<Content | null>(null);
  const [failure, setFailure] = useState<{ code: string; status?: number } | null>(null);
  const [job, setJob] = useState({ page: 1 });
  const [finished, setFinished] = useState<typeof job | null>(null);
  const lastCompleted = useRef<typeof job | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const pending = useRef<{ request: Request; job: typeof job; response: Promise<Content> } | null>(null);
  const paginated = request.kind === "discussions";
  const loading = job !== finished;
  const nextPage = !loading && !failure && paginated && content?.kind === "posts" && content.hasMore
    ? content.page + 1 : null;

  const refresh = useCallback(() => {
    setJob(previous => previous === lastCompleted.current ? { page: 1 } : previous);
  }, []);
  useInformationAutoRefresh(refresh, controls?.autoRefresh ?? false, controls?.active ?? false,
    controls?.refreshIntervalMs ?? 0);

  useEffect(() => {
    if (!canUseTauriTransport()) {
      setFailure({ code: "desktop_required" });
      lastCompleted.current = job;
      setFinished(job);
      return;
    }
    let current = true;
    setFailure(null);
    const active = pending.current;
    const response = active?.request === request && active.job === job ? active.response : loadContent(request, job.page);
    pending.current = { request, job, response };
    void response.then(result => {
      if (current) setContent(previous => updatePosts(previous, result));
    }).catch((reason: unknown) => {
      if (!current) return;
      const error = reason as { code?: string; httpStatus?: number } | null;
      setFailure({ code: typeof error?.code === "string" ? error.code : "unknown", status: error?.httpStatus });
    }).finally(() => {
      if (!current) return;
      lastCompleted.current = job;
      setFinished(job);
    });
    return () => { current = false; };
  }, [request, job]);

  useEffect(() => {
    const marker = sentinel.current;
    if (!marker || nextPage === null) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setJob(previous => previous === finished ? { page: nextPage } : previous);
    });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [nextPage, finished]);

  function errorMessage(code: string) {
    if (code === "desktop_required") return zh ? "请在桌面应用中查看雪球数据。" : "Open the desktop app to view Xueqiu data.";
    if (code === "not_connected" || code === "session_expired") {
      return zh ? "请前往「设置 → 行情数据 → 雪球」连接账号后重试。" : "Connect Xueqiu in Settings → Market Data → Xueqiu and try again.";
    }
    if (code === "access_blocked") return zh ? "雪球拒绝了当前桌面请求。" : "Xueqiu declined this desktop request.";
    return zh ? "暂时无法读取雪球数据。" : "Could not load Xueqiu data.";
  }

  return <>
    {controls && (controls.onSaveNote || !controls.autoRefresh) && <div className="company-information-toolbar">
      {controls.onSaveNote && <button type="button" className="ghost-btn xueqiu-save-note" onClick={controls.onSaveNote}>
        {zh ? "保存雪球线索" : "Save Xueqiu link"}
      </button>}
      {!controls.autoRefresh && <button type="button" className="ghost-btn" onClick={refresh} disabled={loading}>
        {t(loading && job.page === 1 ? "detail.informationRefreshing" : "detail.informationRefresh")}
      </button>}
    </div>}
    <div className="xueqiu-content-body">
      {!failure && !content && <p role="status">{zh ? "正在读取雪球…" : "Loading Xueqiu…"}</p>}
      {content?.kind === "hot" && (content.stocks.length ? <table>
        <thead><tr><th>{zh ? "排名" : "Rank"}</th><th>{zh ? "股票" : "Stock"}</th><th>{zh ? "涨跌幅" : "Change"}</th></tr></thead>
        <tbody>{content.stocks.map((stock, index) => <tr key={stock.symbol}>
          <td>{index + 1}</td><td>{stock.name} <span>{stock.symbol}</span></td>
          <td>{stock.percent === null ? "—" : `${stock.percent > 0 ? "+" : ""}${stock.percent.toFixed(2)}%`}</td>
        </tr>)}</tbody>
      </table> : <p>{zh ? "暂无雪球热股。" : "No trending stocks returned."}</p>)}
      {content?.kind === "posts" && (content.posts.length === 0
        ? <p>{zh ? "暂无雪球讨论。" : "No Xueqiu discussions returned."}</p>
        : paginated ? <XueqiuPostFeed posts={content.posts} language={language} />
          : content.posts.map(post => <article key={post.id}><PostContent post={post} language={language} /></article>))}
      {failure && <div>
        <p role="alert">{errorMessage(failure.code)}{failure.status ? ` (HTTP ${failure.status})` : ""}</p>
        {failure.code !== "desktop_required" && <button type="button" className="ghost-btn" onClick={() => setJob({ page: job.page })}>
          {zh ? "重试" : "Retry"}
        </button>}
      </div>}
      {paginated && !failure && content?.kind === "posts" && loading && job.page > 1 && (
        <p role="status">{zh ? "正在加载更多讨论…" : "Loading more discussions…"}</p>
      )}
      {nextPage !== null && <div ref={sentinel} className="xueqiu-list-end" aria-hidden="true" />}
    </div>
  </>;
}
