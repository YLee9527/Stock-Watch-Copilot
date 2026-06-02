import type { ContextMenuState, StockCard } from "../types/domain";

type ContextMenuProps = {
  state: ContextMenuState;
  card: StockCard;
  onSetBuyPrice: () => void;
  onSetSellPrice: () => void;
  onTogglePinned: () => void;
  onMoveLane: () => void;
  onViewDetails: () => void;
  onDelete: () => void;
};

export function ContextMenu({
  state,
  card,
  onSetBuyPrice,
  onSetSellPrice,
  onTogglePinned,
  onMoveLane,
  onViewDetails,
  onDelete
}: ContextMenuProps) {
  return (
    <div
      className="context-menu"
      role="menu"
      aria-label={`${card.symbol}右键菜单`}
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
    >
      <button className="menu-item" type="button" role="menuitem" onClick={onSetBuyPrice}>
        设置计划买入价
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={onSetSellPrice}>
        设置计划卖出价
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={onTogglePinned}>
        标记为重点
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={onMoveLane}>
        移动到其他卡片栏
      </button>
      <button className="menu-item" type="button" role="menuitem" onClick={onViewDetails}>
        查看详情
      </button>
      <div className="menu-separator" role="separator" />
      <button className="menu-item destructive" type="button" role="menuitem" onClick={onDelete}>
        删除
      </button>
    </div>
  );
}
