import { useEffect, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import type { NormalizedQuote, StockCard as StockCardModel, StockLane, StockPositionSummary } from "../types/domain";
import type { DropPlacement } from "../services/board/reorder";
import { useI18n } from "../services/i18n/useI18n";
import { verticalOverlayScrollbarOptions } from "../services/scrollbars/overlayScrollbars";
import type { AiAnalysisCardState } from "./AiAnalysis";
import { StockCard } from "./StockCard";

type LaneProps = {
  lane: StockLane;
  cards: StockCardModel[];
  quotes: Map<string, NormalizedQuote>;
  positionSummaries: Map<string, StockPositionSummary>;
  selectedCardId?: string;
  fixedCardIds: Set<string>;
  aiAnalysisByCardId: Map<string, AiAnalysisCardState>;
  nearPriceThreshold: number;
  dragging: boolean;
  dropPlacement?: DropPlacement;
  cardDragDisabled: boolean;
  draggingCardId?: string;
  cardDropTargetId?: string;
  cardDropPlacement?: DropPlacement;
  cardDropOnEmpty: boolean;
  expandedCardId: string | null;
  onAddStock: (laneId: string, event?: React.MouseEvent) => void;
  onRenameLane: (laneId: string) => void;
  onDeleteLane: (laneId: string) => void;
  onCardClick: (cardId: string) => void;
  onCardDoubleClick: (cardId: string) => void;
  onCardContextMenu: (event: React.MouseEvent, cardId: string) => void;
  onRunAiAnalysis: (cardId: string, analysisType: AiAnalysisCardState["defaultAnalysisType"], analysisHorizon: AiAnalysisCardState["defaultAnalysisHorizon"]) => void;
  onOpenAiAnalysis: (cardId: string) => void;
  onOpenAiHistory: (cardId: string) => void;
  onLaneDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, laneId: string) => void;
  onCardDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, cardId: string) => void;
};

export function Lane({
  lane,
  cards,
  quotes,
  positionSummaries,
  selectedCardId,
  fixedCardIds,
  aiAnalysisByCardId,
  nearPriceThreshold,
  dragging,
  dropPlacement,
  cardDragDisabled,
  draggingCardId,
  cardDropTargetId,
  cardDropPlacement,
  cardDropOnEmpty,
  expandedCardId,
  onAddStock,
  onRenameLane,
  onDeleteLane,
  onCardClick,
  onCardDoubleClick,
  onCardContextMenu,
  onRunAiAnalysis,
  onOpenAiAnalysis,
  onOpenAiHistory,
  onLaneDragPointerDown,
  onCardDragPointerDown
}: LaneProps) {
  const { t } = useI18n();
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!menuPosition) {
      return;
    }

    function closeMenu() {
      setMenuPosition(null);
    }

    function closeMenuOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuPosition(null);
      }
    }

    document.addEventListener("click", closeMenu);
    document.addEventListener("keydown", closeMenuOnEscape);
    return () => {
      document.removeEventListener("click", closeMenu);
      document.removeEventListener("keydown", closeMenuOnEscape);
    };
  }, [menuPosition]);

  function openLaneMenu(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const width = 158;
    setMenuPosition({
      x: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 120))
    });
  }

  function closeMenuAndRun(callback: () => void) {
    setMenuPosition(null);
    callback();
  }

  return (
    <article
      className={`lane ${dragging ? "dragging" : ""} ${dropPlacement ? `drop-${dropPlacement}` : ""}`}
      data-lane-id={lane.id}
    >
      <div className="lane-header">
        <button
          className="drag-handle lane-drag-handle"
          type="button"
          aria-label={t("lane.drag", { value: lane.name })}
          onPointerDown={(event) => onLaneDragPointerDown(event, lane.id)}
        >
          ⋮⋮
        </button>
        <div className="lane-title">
          <span className="lane-name">{lane.name}</span>
          <span className="count">{cards.length}</span>
        </div>
        <button className="lane-action menu-trigger" type="button" aria-label={t("lane.menu", { value: lane.name })} onClick={openLaneMenu}>
          ⚙
        </button>
        {menuPosition ? (
          <div
            className="context-menu lane-action-menu"
            role="menu"
            aria-label={t("lane.menu", { value: lane.name })}
            style={{ left: menuPosition.x, top: menuPosition.y }}
            onClick={(event) => event.stopPropagation()}
          >
            <button className="menu-item" type="button" role="menuitem" onClick={() => closeMenuAndRun(() => onRenameLane(lane.id))}>
              {t("lane.editMenu")}
            </button>
            <button className="menu-item" type="button" role="menuitem" onClick={(event) => closeMenuAndRun(() => onAddStock(lane.id, event))}>
              {t("lane.addCardMenu")}
            </button>
            <div className="menu-separator" role="separator" />
            <button className="menu-item destructive" type="button" role="menuitem" onClick={() => closeMenuAndRun(() => onDeleteLane(lane.id))}>
              {t("lane.deleteMenu")}
            </button>
          </div>
        ) : null}
      </div>
      <OverlayScrollbarsComponent
        className={`lane-body ${cardDropOnEmpty ? "card-drop-empty" : ""}`}
        data-lane-body-id={lane.id}
        options={verticalOverlayScrollbarOptions}
        defer
      >
        {cards.map((card) => (
          <StockCard
            key={card.id}
            card={card}
            quote={quotes.get(`${card.market}:${card.symbol.toUpperCase()}`)}
            positionSummary={positionSummaries.get(card.id)}
            selected={selectedCardId === card.id}
            fixedToScreen={fixedCardIds.has(card.id)}
            nearPriceThreshold={nearPriceThreshold}
            dragging={draggingCardId === card.id}
            dragDisabled={cardDragDisabled}
            expanded={expandedCardId === card.id}
            aiAnalysis={expandedCardId === card.id ? aiAnalysisByCardId.get(card.id) : undefined}
            dropPlacement={cardDropTargetId === card.id ? cardDropPlacement : undefined}
            onClick={onCardClick}
            onDoubleClick={onCardDoubleClick}
            onContextMenu={onCardContextMenu}
            onDragPointerDown={onCardDragPointerDown}
            onRunAiAnalysis={onRunAiAnalysis}
            onOpenAiAnalysis={onOpenAiAnalysis}
            onOpenAiHistory={onOpenAiHistory}
          />
        ))}
        <button className="add-card" type="button" onClick={(event) => onAddStock(lane.id, event)}>
          {t("lane.addStock")}
        </button>
      </OverlayScrollbarsComponent>
    </article>
  );
}
