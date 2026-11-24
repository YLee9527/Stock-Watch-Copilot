import { invoke } from "@tauri-apps/api/core";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "../services/i18n/useI18n";
import { canUseTauriTransport } from "../services/market/marketTransport";
import type { NormalizedQuote, StockCard } from "../types/domain";
import { ResearchMarkdown } from "./research/ResearchMarkdown";
import { StockPage } from "./StockPage";

type Request = { kind: "hot" } | { kind: "discussions"; symbol: string } | { kind: "post"; id: string };

interface HotStock { symbol: string; name: string; percent: number | null }
interface Post { id: string; title: string; text: string; author: string; createdAt: number | null }
interface PostPage { posts: Post[]; hasMore: boolean }
type Content = { kind: "hot"; stocks: HotStock[] } | ({ kind: "posts"; page: number } & PostPage);

function appendPosts(previous: Content | null, next: Content): Content {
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

  return <dialog ref={dialog} className="dialog xueqiu-content-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="xueqiu-content-heading">
      <h2 id={titleId}>{label}</h2>
      <button type="button" className="ghost-btn" onClick={onClose}>{zh ? "关闭" : "Close"}</button>
    </div>
    <XueqiuContent request={request} />
  </dialog>;
}

export function XueqiuCommunityPage({ card, quote, onBack, backLabel }: {
  card: StockCard;
  quote?: NormalizedQuote;
  onBack: () => void;
  backLabel?: string;
}) {
  const { t } = useI18n();
  const symbol = card.market + card.symbol;
  const request = useMemo<Request>(() => ({ kind: "discussions", symbol }), [symbol]);
  return <StockPage card={card} quote={quote} title={t("detail.xueqiuCommunity")}
    className="xueqiu-community-page" onBack={onBack} backLabel={backLabel}>
    <div className="xueqiu-community-scroll">
      <div className="stock-page-content xueqiu-community-feed">
        <XueqiuContent key={symbol} request={request} />
      </div>
    </div>
  </StockPage>;
}

function XueqiuContent({ request }: { request: Request }) {
  const { language } = useI18n();
  const zh = language === "zh-CN";
  const [content, setContent] = useState<Content | null>(null);
  const [failure, setFailure] = useState<{ code: string; status?: number } | null>(null);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const sentinel = useRef<HTMLDivElement>(null);
  const pending = useRef<{ request: Request; revision: number; page: number; response: Promise<Content> } | null>(null);
  const paginated = request.kind === "discussions";
  const readyToLoad = paginated && !failure && content?.kind === "posts" && content.page === page && content.hasMore;

  useEffect(() => {
    if (!canUseTauriTransport()) {
      setFailure({ code: "desktop_required" });
      return;
    }
    let current = true;
    setFailure(null);
    if (page === 1) setContent(null);
    const active = pending.current;
    const response = active?.request === request && active.page === page && active.revision === revision
      ? active.response : loadContent(request, page);
    pending.current = { request, page, revision, response };
    void response.then(result => {
      if (current) setContent(previous => appendPosts(previous, result));
    }).catch((reason: unknown) => {
      if (!current) return;
      const error = reason as { code?: string; httpStatus?: number } | null;
      setFailure({ code: typeof error?.code === "string" ? error.code : "unknown", status: error?.httpStatus });
    });
    return () => { current = false; };
  }, [request, page, revision]);

  useEffect(() => {
    const marker = sentinel.current;
    if (!marker || !readyToLoad) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setPage(page + 1);
    });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [page, readyToLoad]);

  function errorMessage(code: string) {
    if (code === "desktop_required") return zh ? "请在桌面应用中查看雪球数据。" : "Open the desktop app to view Xueqiu data.";
    if (code === "not_connected" || code === "session_expired") {
      return zh ? "请前往「设置 → 行情数据 → 雪球」连接账号后重试。" : "Connect Xueqiu in Settings → Market Data → Xueqiu and try again.";
    }
    if (code === "access_blocked") return zh ? "雪球拒绝了当前桌面请求。" : "Xueqiu declined this desktop request.";
    return zh ? "暂时无法读取雪球数据。" : "Could not load Xueqiu data.";
  }

  return <div className="xueqiu-content-body">
    {!failure && !content && <p role="status">{zh ? "正在读取雪球…" : "Loading Xueqiu…"}</p>}
    {content?.kind === "hot" && (content.stocks.length ? <table>
      <thead><tr><th>{zh ? "排名" : "Rank"}</th><th>{zh ? "股票" : "Stock"}</th><th>{zh ? "涨跌幅" : "Change"}</th></tr></thead>
      <tbody>{content.stocks.map((stock, index) => <tr key={stock.symbol}>
        <td>{index + 1}</td><td>{stock.name} <span>{stock.symbol}</span></td>
        <td>{stock.percent === null ? "—" : `${stock.percent > 0 ? "+" : ""}${stock.percent.toFixed(2)}%`}</td>
      </tr>)}</tbody>
    </table> : <p>{zh ? "暂无雪球热股。" : "No trending stocks returned."}</p>)}
    {content?.kind === "posts" && (content.posts.length ? content.posts.map(post => <article key={post.id}>
      {post.title && <h3>{post.title}</h3>}
      {(post.author || post.createdAt) && <small>
        {[post.author, post.createdAt ? new Date(post.createdAt).toLocaleString(language) : ""].filter(Boolean).join(" · ")}
      </small>}
      {post.text && <ResearchMarkdown text={post.text} />}
    </article>) : <p>{zh ? "暂无雪球讨论。" : "No Xueqiu discussions returned."}</p>)}
    {failure && <div>
      <p role="alert">{errorMessage(failure.code)}{failure.status ? ` (HTTP ${failure.status})` : ""}</p>
      {failure.code !== "desktop_required" && <button type="button" className="ghost-btn" onClick={() => setRevision(value => value + 1)}>
        {zh ? "重试" : "Retry"}
      </button>}
    </div>}
    {paginated && !failure && content?.kind === "posts" && content.page < page && (
      <p role="status">{zh ? "正在加载更多讨论…" : "Loading more discussions…"}</p>
    )}
    {readyToLoad && <div ref={sentinel} className="xueqiu-list-end" aria-hidden="true" />}
  </div>;
}
