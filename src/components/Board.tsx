import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { OverlayScrollbarsComponent, type OverlayScrollbarsComponentRef } from "overlayscrollbars-react";
import type { NormalizedQuote, StockCard, StockLane, StockPositionSummary } from "../types/domain";
import type { DropPlacement } from "../services/board/reorder";
import type { AiAnalysisCardState } from "./AiAnalysis";
import { sortBySortOrder } from "../services/board/reorder";
import { useI18n } from "../services/i18n/useI18n";
import {
  getOverlayComponentScrollElement,
  getOverlayScrollElement,
  horizontalOverlayScrollbarOptions
} from "../services/scrollbars/overlayScrollbars";
import { Lane } from "./Lane";

type BoardProps = {
  lanes: StockLane[];
  cards: StockCard[];
  quotes: Map<string, NormalizedQuote>;
  positionSummaries: Map<string, StockPositionSummary>;
  selectedCardId?: string;
  fixedCardIds: Set<string>;
  expandedCardId: string | null;
  aiAnalysisByCardId: Map<string, AiAnalysisCardState>;
  nearPriceThreshold: number;
  query: string;
  onAddStock: (laneId: string, event?: React.MouseEvent) => void;
  onRenameLane: (laneId: string) => void;
  onDeleteLane: (laneId: string) => void;
  onCardClick: (cardId: string) => void;
  onCardDoubleClick: (cardId: string) => void;
  onCardContextMenu: (event: React.MouseEvent, cardId: string) => void;
  onRunAiAnalysis: (cardId: string, analysisType: AiAnalysisCardState["defaultAnalysisType"], analysisHorizon: AiAnalysisCardState["defaultAnalysisHorizon"]) => void;
  onOpenAiAnalysis: (cardId: string) => void;
  onOpenAiHistory: (cardId: string) => void;
  onReorderLanes: (activeLaneId: string, targetLaneId: string, placement: DropPlacement) => void;
  onReorderCard: (
    activeCardId: string,
    targetLaneId: string,
    targetCardId: string | undefined,
    placement: DropPlacement | undefined
  ) => void;
};

type DragSession =
  | {
      kind: "lane";
      activeId: string;
      pointerId: number;
      startX: number;
      startY: number;
      active: boolean;
      overLaneId?: string;
      placement?: DropPlacement;
    }
  | {
      kind: "card";
      activeId: string;
      pointerId: number;
      startX: number;
      startY: number;
      active: boolean;
      overLaneId?: string;
      overCardId?: string;
      placement?: DropPlacement;
    };

type DragRenderState = DragSession | null;

const DRAG_START_THRESHOLD_PX = 4;
const AUTO_SCROLL_EDGE_PX = 44;
const AUTO_SCROLL_MAX_STEP_PX = 22;

export function Board({
  lanes,
  cards,
  quotes,
  positionSummaries,
  selectedCardId,
  fixedCardIds,
  expandedCardId,
  aiAnalysisByCardId,
  nearPriceThreshold,
  query,
  onAddStock,
  onRenameLane,
  onDeleteLane,
  onCardClick,
  onCardDoubleClick,
  onCardContextMenu,
  onRunAiAnalysis,
  onOpenAiAnalysis,
  onOpenAiHistory,
  onReorderLanes,
  onReorderCard
}: BoardProps) {
  const { t } = useI18n();
  const normalizedQuery = query.trim().toLowerCase();
  const boardRef = useRef<OverlayScrollbarsComponentRef<"div"> | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const [dragState, setDragState] = useState<DragRenderState>(null);
  const cardDragDisabled = normalizedQuery.length > 0;

  useEffect(() => {
    return () => removeDragListeners();
  }, []);

  function handleLaneDragPointerDown(event: ReactPointerEvent<HTMLButtonElement>, laneId: string) {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    startDrag({
      kind: "lane",
      activeId: laneId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false
    });
  }

  function handleCardDragPointerDown(event: ReactPointerEvent<HTMLButtonElement>, cardId: string) {
    if (event.button !== 0 || cardDragDisabled) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    startDrag({
      kind: "card",
      activeId: cardId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false
    });
  }

  function startDrag(session: DragSession) {
    removeDragListeners();
    dragRef.current = session;
    setDragState(session);
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerCancel);
  }

  function handleWindowPointerMove(event: PointerEvent) {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }

    const hasMoved =
      Math.abs(event.clientX - session.startX) >= DRAG_START_THRESHOLD_PX ||
      Math.abs(event.clientY - session.startY) >= DRAG_START_THRESHOLD_PX;
    if (!session.active && !hasMoved) {
      return;
    }

    event.preventDefault();
    const nextSession = { ...session, active: true };
    autoScrollBoard(event.clientX);

    if (nextSession.kind === "lane") {
      const drop = getLaneDrop(event.clientX);
      nextSession.overLaneId = drop?.overLaneId;
      nextSession.placement = drop?.placement;
    } else {
      const drop = getCardDrop(event.clientX, event.clientY, nextSession.activeId);
      nextSession.overLaneId = drop?.overLaneId;
      nextSession.overCardId = drop?.overCardId;
      nextSession.placement = drop?.placement;
      if (drop?.overLaneId) {
        autoScrollLane(drop.overLaneId, event.clientY);
      }
    }

    dragRef.current = nextSession;
    setDragState(nextSession);
  }

  function handleWindowPointerUp(event: PointerEvent) {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }

    if (session.active) {
      if (
        session.kind === "lane" &&
        session.overLaneId &&
        session.placement &&
        session.overLaneId !== session.activeId
      ) {
        onReorderLanes(session.activeId, session.overLaneId, session.placement);
      }

      if (session.kind === "card" && session.overLaneId) {
        onReorderCard(session.activeId, session.overLaneId, session.overCardId, session.placement);
      }
    }

    endDrag();
  }

  function handleWindowPointerCancel(event: PointerEvent) {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }

    endDrag();
  }

  function endDrag() {
    dragRef.current = null;
    setDragState(null);
    removeDragListeners();
  }

  function removeDragListeners() {
    window.removeEventListener("pointermove", handleWindowPointerMove);
    window.removeEventListener("pointerup", handleWindowPointerUp);
    window.removeEventListener("pointercancel", handleWindowPointerCancel);
  }

  function getLaneDrop(clientX: number): { overLaneId: string; placement: DropPlacement } | null {
    const laneElements = getLaneElements();
    if (laneElements.length === 0) {
      return null;
    }

    const match =
      laneElements.find((element) => {
        const rect = element.getBoundingClientRect();
        return clientX >= rect.left && clientX <= rect.right;
      }) ?? getNearestLaneElement(laneElements, clientX);

    const laneId = match.dataset.laneId;
    if (!laneId) {
      return null;
    }

    const rect = match.getBoundingClientRect();
    return {
      overLaneId: laneId,
      placement: clientX < rect.left + rect.width / 2 ? "before" : "after"
    };
  }

  function getCardDrop(
    clientX: number,
    clientY: number,
    activeCardId: string
  ): { overLaneId: string; overCardId?: string; placement?: DropPlacement } | null {
    const laneElement = getLaneElements().find((element) => {
      const rect = element.getBoundingClientRect();
      return clientX >= rect.left && clientX <= rect.right;
    });
    const overLaneId = laneElement?.dataset.laneId;
    if (!laneElement || !overLaneId) {
      return null;
    }

    const body = laneElement.querySelector<HTMLElement>("[data-lane-body-id]");
    const cardElements = Array.from(body?.querySelectorAll<HTMLElement>("[data-card-id]") ?? []).filter(
      (element) => element.dataset.cardId !== activeCardId
    );
    if (cardElements.length === 0) {
      return { overLaneId };
    }

    const match =
      cardElements.find((element) => {
        const rect = element.getBoundingClientRect();
        return clientY >= rect.top && clientY <= rect.bottom;
      }) ?? getNearestCardElement(cardElements, clientY);
    const overCardId = match.dataset.cardId;
    if (!overCardId) {
      return { overLaneId };
    }

    const rect = match.getBoundingClientRect();
    return {
      overLaneId,
      overCardId,
      placement: clientY < rect.top + rect.height / 2 ? "before" : "after"
    };
  }

  function getLaneElements(): HTMLElement[] {
    return Array.from(boardRef.current?.getElement()?.querySelectorAll<HTMLElement>("[data-lane-id]") ?? []);
  }

  function autoScrollBoard(clientX: number) {
    const board = boardRef.current?.getElement();
    if (!board) {
      return;
    }

    const rect = board.getBoundingClientRect();
    if (clientX < rect.left + AUTO_SCROLL_EDGE_PX) {
      const scrollElement = getOverlayComponentScrollElement(boardRef.current);
      if (!scrollElement) {
        return;
      }
      scrollElement.scrollLeft -= scrollStep(rect.left + AUTO_SCROLL_EDGE_PX - clientX);
    } else if (clientX > rect.right - AUTO_SCROLL_EDGE_PX) {
      const scrollElement = getOverlayComponentScrollElement(boardRef.current);
      if (!scrollElement) {
        return;
      }
      scrollElement.scrollLeft += scrollStep(clientX - (rect.right - AUTO_SCROLL_EDGE_PX));
    }
  }

  function autoScrollLane(laneId: string, clientY: number) {
    const body = boardRef.current?.getElement()?.querySelector<HTMLElement>(`[data-lane-body-id="${laneId}"]`);
    if (!body) {
      return;
    }

    const rect = body.getBoundingClientRect();
    if (clientY < rect.top + AUTO_SCROLL_EDGE_PX) {
      const scrollElement = getOverlayScrollElement(body);
      if (!scrollElement) {
        return;
      }
      scrollElement.scrollTop -= scrollStep(rect.top + AUTO_SCROLL_EDGE_PX - clientY);
    } else if (clientY > rect.bottom - AUTO_SCROLL_EDGE_PX) {
      const scrollElement = getOverlayScrollElement(body);
      if (!scrollElement) {
        return;
      }
      scrollElement.scrollTop += scrollStep(clientY - (rect.bottom - AUTO_SCROLL_EDGE_PX));
    }
  }

  return (
    <OverlayScrollbarsComponent
      ref={boardRef}
      className={`board ${dragState?.active ? "dragging" : ""}`}
      aria-label={t("board.aria")}
      options={horizontalOverlayScrollbarOptions}
      defer
    >
      {sortBySortOrder(lanes)
        .map((lane) => {
          const laneCards = cards
            .filter((card) => card.laneId === lane.id)
            .filter((card) => matchesQuery(card, quotes, normalizedQuery))
            .sort((a, b) => a.sortOrder - b.sortOrder);
          const laneDropPlacement =
            dragState?.kind === "lane" &&
            dragState.active &&
            dragState.overLaneId === lane.id &&
            dragState.activeId !== lane.id
              ? dragState.placement
              : undefined;
          const cardDropState =
            dragState?.kind === "card" && dragState.active && dragState.overLaneId === lane.id
              ? dragState
              : undefined;

          return (
            <Lane
              key={lane.id}
              lane={lane}
              cards={laneCards}
              quotes={quotes}
              positionSummaries={positionSummaries}
              selectedCardId={selectedCardId}
              fixedCardIds={fixedCardIds}
              aiAnalysisByCardId={aiAnalysisByCardId}
              nearPriceThreshold={nearPriceThreshold}
              dragging={dragState?.kind === "lane" && dragState.active && dragState.activeId === lane.id}
              dropPlacement={laneDropPlacement}
              cardDragDisabled={cardDragDisabled}
              expandedCardId={expandedCardId}
              draggingCardId={dragState?.kind === "card" && dragState.active ? dragState.activeId : undefined}
              cardDropTargetId={cardDropState?.overCardId}
              cardDropPlacement={cardDropState?.placement}
              cardDropOnEmpty={Boolean(cardDropState && !cardDropState.overCardId)}
              onAddStock={onAddStock}
              onRenameLane={onRenameLane}
              onDeleteLane={onDeleteLane}
              onCardClick={onCardClick}
              onCardDoubleClick={onCardDoubleClick}
              onCardContextMenu={onCardContextMenu}
              onRunAiAnalysis={onRunAiAnalysis}
              onOpenAiAnalysis={onOpenAiAnalysis}
              onOpenAiHistory={onOpenAiHistory}
              onLaneDragPointerDown={handleLaneDragPointerDown}
              onCardDragPointerDown={handleCardDragPointerDown}
            />
          );
        })}
    </OverlayScrollbarsComponent>
  );
}

function matchesQuery(card: StockCard, quotes: Map<string, NormalizedQuote>, query: string): boolean {
  if (!query) {
    return true;
  }

  const quote = quotes.get(`${card.market}:${card.symbol.toUpperCase()}`);
  const haystack = `${card.market} ${card.symbol} ${quote?.name ?? ""}`.toLowerCase();
  return haystack.includes(query);
}

function getNearestLaneElement(elements: HTMLElement[], clientX: number): HTMLElement {
  return elements.reduce((nearest, element) => {
    const nearestRect = nearest.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const nearestDistance = Math.abs(clientX - (nearestRect.left + nearestRect.width / 2));
    const distance = Math.abs(clientX - (rect.left + rect.width / 2));
    return distance < nearestDistance ? element : nearest;
  });
}

function getNearestCardElement(elements: HTMLElement[], clientY: number): HTMLElement {
  return elements.reduce((nearest, element) => {
    const nearestRect = nearest.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const nearestDistance = Math.abs(clientY - (nearestRect.top + nearestRect.height / 2));
    const distance = Math.abs(clientY - (rect.top + rect.height / 2));
    return distance < nearestDistance ? element : nearest;
  });
}

function scrollStep(distance: number): number {
  return Math.min(AUTO_SCROLL_MAX_STEP_PX, Math.max(4, Math.round(distance / 2)));
}
