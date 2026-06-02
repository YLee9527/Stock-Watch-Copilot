import type { MarketType, NormalizedQuote, StockCard, StockLane } from "../types/domain";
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

const markets: MarketType[] = ["SZ", "SH", "HK", "US", "ETF"];

export function AddLanePopover({ open, name, onNameChange, onCancel, onSubmit }: AddLanePopoverProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="popover lane-popover" role="dialog" aria-label="新增卡片栏">
      <h3>新增卡片栏</h3>
      <label className="form-row">
        卡片栏名称
        <input value={name} placeholder="请输入卡片栏名称" onChange={(event) => onNameChange(event.target.value)} />
      </label>
      <div className="popover-actions">
        <button className="ghost-btn" type="button" onClick={onCancel}>
          取消
        </button>
        <button className="solid-btn" type="button" onClick={onSubmit}>
          创建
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
  onMarketChange,
  onSymbolChange,
  onCancel,
  onSubmit
}: AddStockPopoverProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="popover stock-popover" role="dialog" aria-label="新增股票">
      <h3>新增股票</h3>
      <p className="popover-note">添加到：{laneName}</p>
      <label className="form-row">
        market
        <select value={market} onChange={(event) => onMarketChange(event.target.value as MarketType)}>
          {markets.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label className="form-row">
        symbol
        <input value={symbol} placeholder="例如 002050" onChange={(event) => onSymbolChange(event.target.value)} />
      </label>
      <div className="popover-actions">
        <button className="ghost-btn" type="button" onClick={onCancel}>
          取消
        </button>
        <button className="solid-btn" type="button" onClick={onSubmit}>
          添加
        </button>
      </div>
    </div>
  );
}

export function PriceDialog({ open, title, card, value, onValueChange, onCancel, onSubmit }: PriceDialogProps) {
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
          计划价格
          <input
            value={value}
            inputMode="decimal"
            placeholder="例如 45.00"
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
            取消
          </button>
          <button className="solid-btn" type="button" onClick={onSubmit}>
            保存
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
            取消
          </button>
          <button className="solid-btn" type="button" onClick={onSubmit}>
            {submitText}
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
  if (!open || !card) {
    return null;
  }

  const targetLanes = lanes.filter((lane) => lane.id !== card.laneId);

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-label="移动到其他卡片栏" onClick={(event) => event.stopPropagation()}>
        <h3>移动到其他卡片栏</h3>
        <p className="popover-note">
          {card.market} {card.symbol}
        </p>
        <label className="form-row">
          目标卡片栏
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
            取消
          </button>
          <button className="solid-btn" type="button" disabled={targetLanes.length === 0} onClick={onSubmit}>
            移动
          </button>
        </div>
      </div>
    </div>
  );
}

export function QuoteDetailsDialog({ open, card, quote, onClose }: QuoteDetailsDialogProps) {
  if (!open || !card) {
    return null;
  }

  const rows = [
    ["名称", quote?.name ?? `${card.market} ${card.symbol}`],
    ["价格", formatPrice(quote?.price ?? null)],
    ["涨跌幅", formatChangePercent(quote?.changePercent ?? null)],
    ["今开", formatPrice(quote?.open ?? null)],
    ["昨收", formatPrice(quote?.previousClose ?? null)],
    ["最高", formatPrice(quote?.high ?? null)],
    ["最低", formatPrice(quote?.low ?? null)],
    ["数据源", quote?.providerId ?? "--"],
    ["状态", quote?.status ?? "stale"],
    ["更新时间", formatTime(quote?.updatedAt)]
  ];

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog detail-dialog" role="dialog" aria-label="查看详情" onClick={(event) => event.stopPropagation()}>
        <h3>查看详情</h3>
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
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
