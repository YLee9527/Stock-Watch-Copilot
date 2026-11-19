import { Select } from "./Select";
import type { CSSProperties } from "react";
import type { MarketType, StockCard } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";

type AddLanePopoverProps = {
  open: boolean;
  name: string;
  onNameChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
};

type AddStockPopoverProps = {
  open: boolean;
  market: MarketType;
  symbol: string;
  laneName: string;
  anchor?: { x: number; y: number };
  onMarketChange: (value: MarketType) => void;
  onSymbolChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
};

type PriceDialogProps = {
  embedded?: boolean;
  open: boolean;
  title: string;
  card?: StockCard;
  value: string;
  onValueChange: (value: string) => void;
  onCancel: () => void;
  quantity: string;
  onQuantityChange: (value: string) => void;
  selling: boolean;
  holding?: string;
  busy: boolean;
  positionLoading: boolean;
  error: string;
  canClear: boolean;
  onClear: () => void;
  onSubmit: () => void;
};

type TextInputDialogProps = {
  open: boolean;
  title: string;
  label: string;
  value: string;
  placeholder?: string;
  submitText: string;
  onValueChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
};

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmText: string;
  destructive?: boolean;
  disabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

const markets: MarketType[] = ["SZ", "SH", "BJ", "HK", "US", "ETF", "FUTURES"];
const futuresInstruments = [{ symbol: "AU0", labelKey: "dialog.futuresGold" }] as const;

export function AddLanePopover({ open, name, onNameChange, onCancel, onSubmit }: AddLanePopoverProps) {
  const { t } = useI18n();

  if (!open) {
    return null;
  }

  return (
    <div className="popover lane-popover" role="dialog" aria-label={t("dialog.addLaneTitle")}>
      <h3>{t("dialog.addLaneTitle")}</h3>
      <label className="form-row">
        {t("dialog.laneName")}
        <input value={name} placeholder={t("dialog.laneNamePlaceholder")} onChange={(event) => onNameChange(event.target.value)} />
      </label>
      <div className="popover-actions">
        <button className="ghost-btn" type="button" onClick={onCancel}>
          {t("dialog.cancel")}
        </button>
        <button className="solid-btn" type="button" onClick={onSubmit}>
          {t("dialog.create")}
        </button>
      </div>
    </div>
  );
}

export function AddStockPopover({
  open,
  market,
  symbol,
  laneName,
  anchor,
  onMarketChange,
  onSymbolChange,
  onCancel,
  onSubmit
}: AddStockPopoverProps) {
  const { t } = useI18n();

  if (!open) {
    return null;
  }

  return (
    <div className="popover stock-popover" style={getAnchoredPopoverStyle(anchor)} role="dialog" aria-label={t("dialog.addStockTitle")}>
      <h3>{t("dialog.addStockTitle")}</h3>
      <p className="popover-note">{t("dialog.addTo", { lane: laneName })}</p>
      <label className="form-row">
        {t("dialog.market")}
        <Select value={market} onChange={(event) => onMarketChange(event.target.value as MarketType)}>
          {markets.map((item) => (
            <option key={item} value={item}>
              {item === "FUTURES" ? t("dialog.marketFutures") : item}
            </option>
          ))}
        </Select>
      </label>
      <label className="form-row">
        {t("dialog.symbol")}
        {market === "FUTURES" ? (
          <Select value={symbol || "AU0"} onChange={(event) => onSymbolChange(event.target.value)}>
            {futuresInstruments.map((item) => (
              <option key={item.symbol} value={item.symbol}>
                {t(item.labelKey)} ({item.symbol})
              </option>
            ))}
          </Select>
        ) : (
          <input value={symbol} placeholder={t("dialog.symbolPlaceholder")} onChange={(event) => onSymbolChange(event.target.value)} />
        )}
      </label>
      <div className="popover-actions">
        <button className="ghost-btn" type="button" onClick={onCancel}>
          {t("dialog.cancel")}
        </button>
        <button className="solid-btn" type="button" onClick={onSubmit}>
          {t("dialog.add")}
        </button>
      </div>
    </div>
  );
}

function getAnchoredPopoverStyle(anchor: AddStockPopoverProps["anchor"]): CSSProperties {
  if (!anchor || typeof window === "undefined") {
    return {
      position: "fixed",
      left: "50%",
      top: "50%",
      transform: "translate(-50%, -50%)"
    };
  }

  const width = 280;
  const estimatedHeight = 220;
  return {
    position: "fixed",
    left: Math.max(12, Math.min(anchor.x + 8, window.innerWidth - width - 12)),
    top: Math.max(12, Math.min(anchor.y + 8, window.innerHeight - estimatedHeight - 12))
  };
}

export function PriceDialog({ open, title, card, value, onValueChange, quantity, onQuantityChange, selling, holding, busy, positionLoading, error, canClear, onClear, onCancel, onSubmit, embedded = false }: PriceDialogProps) {
  const { t, language } = useI18n();
  const zh = language === "zh-CN";

  if (!open || !card) {
    return null;
  }

  const content = (
      <div className={embedded ? "price-plan-editor" : "dialog price-plan-dialog"} role={embedded ? undefined : "dialog"} aria-busy={busy || positionLoading} aria-label={title} onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        <p className="popover-note">
          {card.name} · {card.market} {card.symbol}
        </p>
        <label className="form-row">
          {t("dialog.priceLabel")}
          <input
            value={value}
            disabled={busy}
            inputMode="decimal"
            placeholder={t("dialog.pricePlaceholder")}
            onChange={(event) => onValueChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onSubmit();
              }
            }}
          />
        </label>
        <label className="form-row">
          {zh ? (selling ? "计划卖出股数" : "计划买入股数") : (selling ? "Shares to sell" : "Shares to buy")}
          <input value={quantity} inputMode="decimal" disabled={busy || positionLoading}
            placeholder={zh ? "输入股数" : "Share quantity"}
            onChange={event => onQuantityChange(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && !busy && !positionLoading) onSubmit(); }} />
        </label>
        {selling && <p className="popover-note">{positionLoading ? (zh ? "正在读取最新持仓…" : "Loading current position…")
          : holding !== undefined ? (zh ? `当前持仓 ${holding} 股，卖出股数不能超过持仓。` : `Current holding: ${holding} shares. Sell quantity cannot exceed it.`)
          : (zh ? "持仓不可用，请重新打开弹框。" : "Position unavailable. Reopen this dialog.")}</p>}
        {error && <p className="plan-error" role="alert">{error}</p>}
        <div className="popover-actions">
          {canClear && <button className="ghost-btn destructive" type="button" disabled={busy} onClick={onClear}>
            {zh ? (selling ? "撤销卖出计划" : "撤销买入计划") : "Remove plan"}
          </button>}
          {!embedded && <button className="ghost-btn" type="button" disabled={busy} onClick={onCancel}>
            {t("dialog.cancel")}
          </button>}
          <button className="solid-btn" type="button" disabled={busy || positionLoading} onClick={onSubmit}>
            {t("dialog.save")}
          </button>
        </div>
      </div>
  );
  return embedded ? content : <div className="dialog-backdrop" role="presentation" onClick={() => { if (!busy) onCancel(); }}>{content}</div>;
}

export function TextInputDialog({
  open,
  title,
  label,
  value,
  placeholder,
  submitText,
  onValueChange,
  onCancel,
  onSubmit
}: TextInputDialogProps) {
  const { t } = useI18n();

  if (!open) {
    return null;
  }

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        <label className="form-row">
          {label}
          <input
            value={value}
            placeholder={placeholder}
            onChange={(event) => onValueChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onSubmit();
              }
            }}
          />
        </label>
        <div className="popover-actions">
          <button className="ghost-btn" type="button" onClick={onCancel}>
            {t("dialog.cancel")}
          </button>
          <button className="solid-btn" type="button" onClick={onSubmit}>
            {submitText}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmText, destructive = true, disabled = false, onCancel, onConfirm }: ConfirmDialogProps) {
  const { t } = useI18n();

  if (!open) {
    return null;
  }

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onCancel}>
      <div className="dialog" role="alertdialog" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        <p className="popover-note">{message}</p>
        <div className="popover-actions">
          <button className="ghost-btn" type="button" onClick={onCancel} disabled={disabled}>
            {t("dialog.cancel")}
          </button>
          <button className={destructive ? "solid-btn destructive" : "solid-btn"} type="button" onClick={onConfirm} disabled={disabled}>
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
