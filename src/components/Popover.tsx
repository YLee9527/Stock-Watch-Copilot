import type { CSSProperties } from "react";
import type { MarketType, NormalizedQuote, StockCard, StockLane } from "../types/domain";
import { useI18n } from "../services/i18n/useI18n";
import { formatMarketProviderName } from "../services/market/providerDisplay";
import { formatChangePercent, formatPrice, formatTime } from "../utils/format";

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
  open: boolean;
  title: string;
  card?: StockCard;
  value: string;
  onValueChange: (value: string) => void;
  onCancel: () => void;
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
  onCancel: () => void;
  onConfirm: () => void;
};

type MoveLaneDialogProps = {
  open: boolean;
  card?: StockCard;
  lanes: StockLane[];
  selectedLaneId: string;
  onSelectedLaneIdChange: (laneId: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
};

type QuoteDetailsDialogProps = {
  open: boolean;
  card?: StockCard;
  quote?: NormalizedQuote;
  onClose: () => void;
};

const markets: MarketType[] = ["SZ", "SH", "HK", "US", "ETF", "FUTURES"];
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
        <select value={market} onChange={(event) => onMarketChange(event.target.value as MarketType)}>
          {markets.map((item) => (
            <option key={item} value={item}>
              {item === "FUTURES" ? t("dialog.marketFutures") : item}
            </option>
          ))}
        </select>
      </label>
      <label className="form-row">
        {t("dialog.symbol")}
        {market === "FUTURES" ? (
          <select value={symbol || "AU0"} onChange={(event) => onSymbolChange(event.target.value)}>
            {futuresInstruments.map((item) => (
              <option key={item.symbol} value={item.symbol}>
                {t(item.labelKey)} ({item.symbol})
              </option>
            ))}
          </select>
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

export function PriceDialog({ open, title, card, value, onValueChange, onCancel, onSubmit }: PriceDialogProps) {
  const { t } = useI18n();

  if (!open || !card) {
    return null;
  }

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        <p className="popover-note">
          {card.market} {card.symbol}
        </p>
        <label className="form-row">
          {t("dialog.priceLabel")}
          <input
            value={value}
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
        <div className="popover-actions">
          <button className="ghost-btn" type="button" onClick={onCancel}>
            {t("dialog.cancel")}
          </button>
          <button className="solid-btn" type="button" onClick={onSubmit}>
            {t("dialog.save")}
          </button>
        </div>
      </div>
    </div>
  );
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

export function ConfirmDialog({ open, title, message, confirmText, destructive = true, onCancel, onConfirm }: ConfirmDialogProps) {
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
          <button className="ghost-btn" type="button" onClick={onCancel}>
            {t("dialog.cancel")}
          </button>
          <button className={destructive ? "solid-btn destructive" : "solid-btn"} type="button" onClick={onConfirm}>
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

export function MoveLaneDialog({
  open,
  card,
  lanes,
  selectedLaneId,
  onSelectedLaneIdChange,
  onCancel,
  onSubmit
}: MoveLaneDialogProps) {
  const { t } = useI18n();

  if (!open || !card) {
    return null;
  }

  const targetLanes = lanes.filter((lane) => lane.id !== card.laneId);

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-label={t("dialog.moveLaneTitle")} onClick={(event) => event.stopPropagation()}>
        <h3>{t("dialog.moveLaneTitle")}</h3>
        <p className="popover-note">
          {card.market} {card.symbol}
        </p>
        <label className="form-row">
          {t("dialog.targetLane")}
          <select value={selectedLaneId} onChange={(event) => onSelectedLaneIdChange(event.target.value)}>
            {targetLanes.map((lane) => (
              <option key={lane.id} value={lane.id}>
                {lane.name}
              </option>
            ))}
          </select>
        </label>
        <div className="popover-actions">
          <button className="ghost-btn" type="button" onClick={onCancel}>
            {t("dialog.cancel")}
          </button>
          <button className="solid-btn" type="button" disabled={targetLanes.length === 0} onClick={onSubmit}>
            {t("dialog.move")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function QuoteDetailsDialog({ open, card, quote, onClose }: QuoteDetailsDialogProps) {
  const { t } = useI18n();

  if (!open || !card) {
    return null;
  }

  const rows = [
    [t("detail.name"), quote?.name ?? `${card.market} ${card.symbol}`],
    [t("detail.price"), formatPrice(quote?.price ?? null)],
    [t("detail.changePercent"), formatChangePercent(quote?.changePercent ?? null)],
    [t("detail.open"), formatPrice(quote?.open ?? null)],
    [t("detail.previousClose"), formatPrice(quote?.previousClose ?? null)],
    [t("detail.high"), formatPrice(quote?.high ?? null)],
    [t("detail.low"), formatPrice(quote?.low ?? null)],
    [t("detail.provider"), formatMarketProviderName(quote?.providerId)],
    [t("detail.status"), quote?.status ?? "stale"],
    [t("detail.updatedAt"), formatTime(quote?.updatedAt)]
  ];

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog detail-dialog" role="dialog" aria-label={t("dialog.detailsTitle")} onClick={(event) => event.stopPropagation()}>
        <h3>{t("dialog.detailsTitle")}</h3>
        <p className="popover-note">
          {card.market} {card.symbol}
        </p>
        <div className="detail-grid">
          {rows.map(([label, value]) => (
            <div className="detail-row" key={label}>
              <span>{label}</span>
              <b>{value}</b>
            </div>
          ))}
        </div>
        <div className="popover-actions">
          <button className="solid-btn" type="button" onClick={onClose}>
            {t("dialog.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
