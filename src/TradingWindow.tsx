import { Select } from "./components/Select";
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "./services/i18n/useI18n";
import { applyThemePreference } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import {
  APP_DATA_IMPORTED_EVENT,
  STOCK_TRADING_QUOTE_UPDATED_EVENT,
  STOCK_TRADING_CLOSE_REQUESTED_EVENT,
  StorageService,
  type BackupImportResult
} from "./services/storage/StorageService";
import type {
  NormalizedQuote,
  StockTrade,
  StockTradeMutation,
  StockTradeSide,
  StockTradingContext
} from "./types/domain";

const storage = new StorageService();

type TradeForm = {
  id: string;
  side: StockTradeSide;
  quantity: string;
  unitPrice: string;
  amount: string;
  date: string;
  time: string;
  note: string;
  createdAt: string;
};

type TradingQuoteEvent = {
  stockCardId: string;
  quote?: NormalizedQuote;
};

const zhCopy = {
  loading: "正在加载交易记录...",
  loadFailed: "交易数据加载失败",
  title: "交易与收益",
  buy: "记录买入",
  sell: "记录卖出",
  currentPrice: "当前价格",
  change: "当前涨跌",
  holdingQuantity: "当前持仓数量",
  averageCost: "平均每股成本",
  currentProfit: "当前收益",
  returnRate: "当前收益率",
  overview: "收益概览",
  remainingCost: "持仓成本总额",
  marketValue: "当前持仓市值",
  unrealizedProfit: "当前持仓收益",
  realizedProfit: "已实现收益",
  cumulativeProfit: "累计收益",
  totalBuy: "累计买入金额",
  totalSell: "累计卖出金额",
  closed: "已清仓",
  history: "交易记录",
  emptyTitle: "暂无交易记录",
  emptyBody: "记录你的第一笔买入或卖出，客户端将自动统计该股票的持仓和收益。",
  firstTrade: "记录第一笔交易",
  type: "交易类型",
  quantity: "成交数量",
  unitPrice: "成交价格",
  amount: "成交金额",
  date: "成交日期",
  time: "成交时间",
  note: "备注",
  notePlaceholder: "可选",
  save: "保存交易",
  cancel: "取消",
  edit: "编辑",
  delete: "删除",
  noProfit: "—",
  amountMismatch: "成交金额与数量 × 成交价格不一致；将按你填写的成交金额计算收益。",
  requiredError: "请填写有效且大于 0 的数量、价格和成交金额。",
  saveFailed: "保存失败",
  deleteFailed: "删除失败",
  deleteTitle: "删除交易记录",
  deleteMessage: "删除后将重新计算后续持仓和收益，确定继续吗？",
  confirmDelete: "确认删除",
  unsavedTitle: "当前交易记录尚未保存",
  unsavedMessage: "确定要放弃当前输入吗？",
  continueEditing: "继续编辑",
  discardClose: "放弃并关闭",
  discardChanges: "放弃更改",
  stale: "行情已过期",
  quoteError: "行情异常",
  quoteMissing: "暂无行情"
};

const enCopy: typeof zhCopy = {
  loading: "Loading trades...",
  loadFailed: "Failed to load trading data",
  title: "Trading & Returns",
  buy: "Record Buy",
  sell: "Record Sell",
  currentPrice: "Current Price",
  change: "Change",
  holdingQuantity: "Position",
  averageCost: "Average Cost",
  currentProfit: "Current Return",
  returnRate: "Return Rate",
  overview: "Return Overview",
  remainingCost: "Position Cost",
  marketValue: "Market Value",
  unrealizedProfit: "Unrealized P&L",
  realizedProfit: "Realized P&L",
  cumulativeProfit: "Total P&L",
  totalBuy: "Total Bought",
  totalSell: "Total Sold",
  closed: "Position Closed",
  history: "Trade History",
  emptyTitle: "No trades yet",
  emptyBody: "Record your first trade and the app will calculate this stock's position and returns.",
  firstTrade: "Record First Trade",
  type: "Side",
  quantity: "Quantity",
  unitPrice: "Execution Price",
  amount: "Execution Amount",
  date: "Date",
  time: "Time",
  note: "Note",
  notePlaceholder: "Optional",
  save: "Save Trade",
  cancel: "Cancel",
  edit: "Edit",
  delete: "Delete",
  noProfit: "—",
  amountMismatch: "Amount differs from quantity × price. Returns will use the entered amount.",
  requiredError: "Enter a valid quantity, price, and amount greater than zero.",
  saveFailed: "Save failed",
  deleteFailed: "Delete failed",
  deleteTitle: "Delete Trade",
  deleteMessage: "Later positions and returns will be recalculated. Continue?",
  confirmDelete: "Delete",
  unsavedTitle: "Unsaved trade",
  unsavedMessage: "Discard the current input?",
  continueEditing: "Continue Editing",
  discardClose: "Discard and Close",
  discardChanges: "Discard Changes",
  stale: "Quote stale",
  quoteError: "Quote error",
  quoteMissing: "Quote unavailable"
};

export function TradingWindow() {
  const uiPreferences = useUiPreferences(storage);
  const { language } = useI18n(uiPreferences);
  const copy = language === "en-US" ? enCopy : zhCopy;
  const stockCardId = decodeURIComponent(window.location.hash.slice("#/trading/".length));
  const [context, setContext] = useState<StockTradingContext | null>(null);
  const [quote, setQuote] = useState<NormalizedQuote | undefined>();
  const [loadingError, setLoadingError] = useState("");
  const [form, setForm] = useState<TradeForm | null>(null);
  const [formError, setFormError] = useState("");
  const [operationError, setOperationError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteTradeId, setDeleteTradeId] = useState<string | null>(null);
  const [discardAction, setDiscardAction] = useState<"close" | "switch" | null>(null);
  const initialFormRef = useRef("");
  const pendingFormRef = useRef<TradeForm | null>(null);

  useEffect(() => applyThemePreference(uiPreferences.theme), [uiPreferences.theme]);

  useEffect(() => {
    let cancelled = false;
    void storage
      .loadStockTradingContext(stockCardId)
      .then((loaded) => {
        if (!cancelled) {
          setContext(loaded);
          setQuote(loaded.quote);
          void getCurrentWindow().setTitle(`${loaded.card.name} · ${copy.title}`).catch(() => {});
          void storage.notifyStockTradingWindowReady(stockCardId).catch(() => {});
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadingError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [copy.title, stockCardId]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<TradingQuoteEvent>(STOCK_TRADING_QUOTE_UPDATED_EVENT, (event) => {
      if (event.payload.stockCardId === stockCardId) {
        setQuote(event.payload.quote);
      }
    }).then((handler) => {
      unlisten = handler;
    });
    return () => unlisten?.();
  }, [stockCardId]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<BackupImportResult>(APP_DATA_IMPORTED_EVENT, (event) => {
      storage.saveUiPreferences(event.payload.uiPreferences);
      void storage.loadStockTradingContext(stockCardId)
        .then(() => window.location.reload())
        .catch(() => void storage.forceCloseStockTradingWindow(stockCardId).catch(() => {}));
    }).then((handler) => {
      unlisten = handler;
    }).catch(() => {});
    return () => unlisten?.();
  }, [stockCardId]);

  const formDirty = form !== null && serializeForm(form) !== initialFormRef.current;

  useEffect(() => {
    void storage.setStockTradingWindowDirty(stockCardId, formDirty).catch((error) => {
      console.error("failed to sync trading window dirty state", error);
    });
  }, [formDirty, stockCardId]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen(STOCK_TRADING_CLOSE_REQUESTED_EVENT, () => setDiscardAction("close")).then((handler) => {
      unlisten = handler;
    });
    return () => unlisten?.();
  }, []);

  const performance = useMemo(() => calculatePerformance(context, quote), [context, quote]);
  const currency = currencySymbol(context?.card.market, quote?.currency);
  const canSell = Number(context?.summary.positionQuantity ?? "0") > 0;

  function startForm(nextForm: TradeForm) {
    if (formDirty) {
      pendingFormRef.current = nextForm;
      setDiscardAction("switch");
      return;
    }
    setFormAndBaseline(nextForm);
  }

  function requestCloseForm() {
    pendingFormRef.current = null;
    if (formDirty) {
      setDiscardAction("switch");
    } else {
      setFormAndBaseline(null);
    }
  }

  function setFormAndBaseline(nextForm: TradeForm | null) {
    setForm(nextForm);
    initialFormRef.current = nextForm ? serializeForm(nextForm) : "";
    setFormError("");
  }

  function beginNew(side: StockTradeSide) {
    if (side === "sell" && !canSell) {
      return;
    }
    const now = new Date();
    startForm({
      id: createId("trade"),
      side,
      quantity: "",
      unitPrice: "",
      amount: "",
      date: toDateInput(now),
      time: toTimeInput(now),
      note: "",
      createdAt: now.toISOString()
    });
  }

  function beginEdit(trade: StockTrade) {
    const executedAt = new Date(trade.executedAt);
    startForm({
      id: trade.id,
      side: trade.side,
      quantity: trade.quantity,
      unitPrice: trade.unitPrice,
      amount: trade.amount,
      date: toDateInput(executedAt),
      time: toTimeInput(executedAt),
      note: trade.note,
      createdAt: trade.createdAt
    });
  }

  async function saveTrade(event: React.FormEvent) {
    event.preventDefault();
    if (!form || !context) {
      return;
    }
    if (![form.quantity, form.unitPrice, form.amount].every(isPositiveDecimal)) {
      setFormError(copy.requiredError);
      return;
    }
    const executionDate = new Date(`${form.date}T${form.time}`);
    if (!form.date || !form.time || Number.isNaN(executionDate.getTime())) {
      setFormError(copy.requiredError);
      return;
    }
    const executedAt = executionDate.toISOString();
    const existing = context.trades.some((trade) => trade.id === form.id);
    const mutation: StockTradeMutation = {
      id: form.id,
      stockCardId,
      side: form.side,
      quantity: form.quantity,
      unitPrice: form.unitPrice,
      amount: form.amount,
      executedAt,
      note: form.note,
      createdAt: form.createdAt,
      updatedAt: new Date().toISOString()
    };
    setSaving(true);
    setFormError("");
    try {
      const updated = existing
        ? await storage.updateStockTrade(mutation)
        : await storage.createStockTrade(mutation);
      setContext(updated);
      setOperationError("");
      setFormAndBaseline(null);
    } catch (error) {
      setFormError(`${copy.saveFailed}：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeleteTrade() {
    if (!deleteTradeId) {
      return;
    }
    try {
      const updated = await storage.deleteStockTrade(stockCardId, deleteTradeId);
      setContext(updated);
      setDeleteTradeId(null);
      setOperationError("");
    } catch (error) {
      setOperationError(`${copy.deleteFailed}：${error instanceof Error ? error.message : String(error)}`);
      setDeleteTradeId(null);
    }
  }

  function confirmDiscard() {
    if (discardAction === "close") {
      void storage.forceCloseStockTradingWindow(stockCardId);
      return;
    }
    setFormAndBaseline(pendingFormRef.current);
    pendingFormRef.current = null;
    setDiscardAction(null);
  }

  function cancelDiscard() {
    pendingFormRef.current = null;
    setDiscardAction(null);
  }

  if (loadingError) {
    return <main className="trading-window-state error">{copy.loadFailed}：{loadingError}</main>;
  }
  if (!context) {
    return <main className="trading-window-state">{copy.loading}</main>;
  }

  const summary = context.summary;
  const displayName = quote?.name || context.card.name;
  const quoteStatus = getQuoteStatus(copy, quote);

  return (
    <main className={`trading-window ${form ? "drawer-open" : ""}`}>
      <section className="trading-content">
        <header className="trading-hero">
          <div>
            <p className="trading-eyebrow">{copy.title}</p>
            <h1>{displayName}</h1>
            <p className="trading-symbol">{context.card.market} · {context.card.symbol}</p>
          </div>
          <div className="trading-actions">
            <button className="solid-btn trading-buy" type="button" onClick={() => beginNew("buy")}>+ {copy.buy}</button>
            <button className="solid-btn trading-sell" type="button" disabled={!canSell} onClick={() => beginNew("sell")}>− {copy.sell}</button>
          </div>
        </header>
        {operationError ? <p className="trading-operation-error">{operationError}</p> : null}

        <section className="trading-core-grid" aria-label={copy.overview}>
          <Metric label={copy.currentPrice} value={formatMoney(quote?.price, currency)} detail={quoteStatus} />
          <Metric label={copy.change} value={formatPercent(quote?.changePercent)} tone={toneOf(quote?.changePercent)} />
          <Metric label={copy.holdingQuantity} value={formatQuantity(summary.positionQuantity)} />
          <Metric label={copy.averageCost} value={formatMoney(summary.averageCost, currency)} />
          <Metric label={copy.currentProfit} value={formatMoney(performance.cumulativeProfit, currency, true)} tone={toneOf(performance.cumulativeProfit)} />
          <Metric label={copy.returnRate} value={formatPercent(performance.returnRate)} tone={toneOf(performance.returnRate)} />
        </section>

        <section className="trading-section">
          <div className="trading-section-heading">
            <h2>{copy.overview}</h2>
            {summary.isClosed ? <span className="trading-closed-badge">{copy.closed}</span> : null}
          </div>
          <div className="trading-overview-grid">
            {summary.isClosed ? (
              <>
                <Metric label={copy.totalBuy} value={formatMoney(summary.totalBuyAmount, currency)} />
                <Metric label={copy.totalSell} value={formatMoney(summary.totalSellAmount, currency)} />
                <Metric label={copy.realizedProfit} value={formatMoney(summary.realizedProfit, currency, true)} tone={toneOf(summary.realizedProfit)} />
                <Metric label={copy.cumulativeProfit} value={formatMoney(summary.realizedProfit, currency, true)} tone={toneOf(summary.realizedProfit)} />
              </>
            ) : (
              <>
                <Metric label={copy.holdingQuantity} value={formatQuantity(summary.positionQuantity)} />
                <Metric label={copy.averageCost} value={formatMoney(summary.averageCost, currency)} />
                <Metric label={copy.remainingCost} value={formatMoney(summary.remainingCost, currency)} />
                <Metric label={copy.marketValue} value={formatMoney(performance.marketValue, currency)} />
                <Metric label={copy.unrealizedProfit} value={formatMoney(performance.unrealizedProfit, currency, true)} tone={toneOf(performance.unrealizedProfit)} />
                <Metric label={copy.realizedProfit} value={formatMoney(summary.realizedProfit, currency, true)} tone={toneOf(summary.realizedProfit)} />
                <Metric label={copy.cumulativeProfit} value={formatMoney(performance.cumulativeProfit, currency, true)} tone={toneOf(performance.cumulativeProfit)} />
              </>
            )}
          </div>
        </section>

        <section className="trading-section trading-history">
          <div className="trading-section-heading"><h2>{copy.history}</h2></div>
          {context.trades.length === 0 ? (
            <div className="trading-empty">
              <h3>{copy.emptyTitle}</h3>
              <p>{copy.emptyBody}</p>
              <button className="solid-btn" type="button" onClick={() => beginNew("buy")}>{copy.firstTrade}</button>
            </div>
          ) : (
            <div className="trading-list">
              {context.trades.map((trade) => (
                <article className="trading-row" key={trade.id}>
                  <span className={`trade-side ${trade.side}`}>{trade.side === "buy" ? copy.buy : copy.sell}</span>
                  <div className="trade-main">
                    <strong>{formatQuantity(trade.quantity)} × {formatMoney(trade.unitPrice, currency)}</strong>
                    <span>{formatDateTime(trade.executedAt, language)}</span>
                    {trade.note ? <small>{trade.note}</small> : null}
                  </div>
                  <div className="trade-amount">
                    <strong>{formatMoney(trade.amount, currency)}</strong>
                    {trade.side === "sell" ? <span className={toneOf(trade.realizedProfit)}>{formatMoney(trade.realizedProfit, currency, true)}</span> : null}
                  </div>
                  <div className="trade-row-actions">
                    <button type="button" onClick={() => beginEdit(trade)}>{copy.edit}</button>
                    <button className="destructive" type="button" onClick={() => setDeleteTradeId(trade.id)}>{copy.delete}</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </section>

      {form ? (
        <aside className="trading-drawer" aria-label={form.side === "buy" ? copy.buy : copy.sell}>
          <div className="trading-drawer-header">
            <div><p className="trading-eyebrow">{displayName}</p><h2>{form.side === "buy" ? copy.buy : copy.sell}</h2></div>
            <button className="icon-button" type="button" onClick={requestCloseForm}>×</button>
          </div>
          <form onSubmit={saveTrade}>
            <label>{copy.type}<Select value={form.side} onChange={(event) => setForm({ ...form, side: event.target.value as StockTradeSide })}>
              <option value="buy">{copy.buy}</option>
              <option value="sell" disabled={!canSell && form.side !== "sell"}>{copy.sell}</option>
            </Select></label>
            <label>{copy.quantity}<input inputMode="decimal" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
            <label>{copy.unitPrice}<input inputMode="decimal" value={form.unitPrice} onChange={(event) => setForm({ ...form, unitPrice: event.target.value })} /></label>
            <label>{copy.amount}<input inputMode="decimal" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
            {amountMismatch(form) ? <p className="trading-form-warning">{copy.amountMismatch}</p> : null}
            <div className="trading-form-columns">
              <label>{copy.date}<input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
              <label>{copy.time}<input type="time" step="60" value={form.time} onChange={(event) => setForm({ ...form, time: event.target.value })} /></label>
            </div>
            <label>{copy.note}<textarea placeholder={copy.notePlaceholder} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
            {formError ? <p className="trading-form-error">{formError}</p> : null}
            <div className="trading-form-actions">
              <button className="ghost-btn" type="button" onClick={requestCloseForm}>{copy.cancel}</button>
              <button className="solid-btn" type="submit" disabled={saving}>{copy.save}</button>
            </div>
          </form>
        </aside>
      ) : null}

      {deleteTradeId ? <ConfirmOverlay title={copy.deleteTitle} message={copy.deleteMessage} cancel={copy.cancel} confirm={copy.confirmDelete} destructive onCancel={() => setDeleteTradeId(null)} onConfirm={() => void confirmDeleteTrade()} /> : null}
      {discardAction ? <ConfirmOverlay title={copy.unsavedTitle} message={copy.unsavedMessage} cancel={copy.continueEditing} confirm={discardAction === "close" ? copy.discardClose : copy.discardChanges} destructive onCancel={cancelDiscard} onConfirm={confirmDiscard} /> : null}
    </main>
  );
}

function Metric({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: string }) {
  return <div className="trading-metric"><span>{label}</span><strong className={tone}>{value}</strong>{detail ? <small>{detail}</small> : null}</div>;
}

function ConfirmOverlay(props: { title: string; message: string; cancel: string; confirm: string; destructive?: boolean; onCancel: () => void; onConfirm: () => void }) {
  return <div className="dialog-backdrop" role="presentation" onClick={props.onCancel}><div className="dialog" role="dialog" onClick={(event) => event.stopPropagation()}><h3>{props.title}</h3><p className="popover-note">{props.message}</p><div className="popover-actions"><button className="ghost-btn" type="button" onClick={props.onCancel}>{props.cancel}</button><button className={props.destructive ? "solid-btn destructive" : "solid-btn"} type="button" onClick={props.onConfirm}>{props.confirm}</button></div></div></div>;
}

function calculatePerformance(context: StockTradingContext | null, quote?: NormalizedQuote) {
  if (!context || !quote || quote.status !== "ok" || quote.price === null || Number(context.summary.positionQuantity) === 0) {
    return { marketValue: null, unrealizedProfit: null, cumulativeProfit: context?.summary.isClosed ? Number(context.summary.realizedProfit) : null, returnRate: null };
  }
  const marketValue = Number(context.summary.positionQuantity) * quote.price;
  const unrealizedProfit = marketValue - Number(context.summary.remainingCost);
  const cumulativeProfit = unrealizedProfit + Number(context.summary.realizedProfit);
  const returnRate = Number(context.summary.remainingCost) === 0 ? null : unrealizedProfit / Number(context.summary.remainingCost) * 100;
  return { marketValue, unrealizedProfit, cumulativeProfit, returnRate };
}

function currencySymbol(market?: string, quoteCurrency?: string) {
  if (quoteCurrency === "HKD") return "HK$";
  if (quoteCurrency === "USD") return "US$";
  if (quoteCurrency === "CNY" || quoteCurrency === "RMB") return "¥";
  return market === "HK" ? "HK$" : market === "US" ? "US$" : "¥";
}

function formatMoney(value: string | number | null | undefined, currency: string, signed = false) {
  if (value === null || value === undefined || value === "") return "--";
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  const sign = number < 0 ? "-" : signed && number > 0 ? "+" : "";
  return `${sign}${currency}${Math.abs(number).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatPercent(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function formatQuantity(value: string) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString(undefined, { maximumFractionDigits: 8 }) : value;
}

function toneOf(value: string | number | null | undefined) {
  const number = Number(value);
  return !Number.isFinite(number) || number === 0 ? "neutral" : number > 0 ? "profit" : "loss";
}

function getQuoteStatus(copy: typeof zhCopy, quote?: NormalizedQuote) {
  if (!quote) return copy.quoteMissing;
  if (quote.status === "stale") return copy.stale;
  if (quote.status !== "ok") return copy.quoteError;
  return "";
}

function amountMismatch(form: TradeForm) {
  const quantity = Number(form.quantity);
  const price = Number(form.unitPrice);
  const amount = Number(form.amount);
  return quantity > 0 && price > 0 && amount > 0 && Math.abs(quantity * price - amount) > 0.005;
}

function isPositiveDecimal(value: string) {
  return /^\d+(?:\.\d+)?$/.test(value.trim()) && Number(value) > 0;
}

function serializeForm(form: TradeForm) {
  return JSON.stringify(form);
}

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toTimeInput(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatDateTime(value: string, language: string) {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function createId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
