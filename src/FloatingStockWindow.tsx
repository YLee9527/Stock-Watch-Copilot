import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import type { FloatingStockSnapshot } from "./types/domain";
import type { SupportedLanguage } from "./services/i18n/I18nService";
import { useI18n } from "./services/i18n/useI18n";
import { applyThemePreference } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import {
  APP_DATA_IMPORTED_EVENT,
  FLOATING_STOCK_SNAPSHOTS_EVENT,
  StorageService,
  type BackupImportResult
} from "./services/storage/StorageService";
import { statusLabel } from "./services/status/stockStatus";
import { formatChangePercent, formatPrice } from "./utils/format";

import { connectFloatingSnapshots, floatingVisibilityGate } from "./services/storage/floatingConnection";
import { StockSparkline } from "./components/StockSparkline";
import { hangingLayout, type HangingPlacement } from "./utils/hangingLayout";

const storage = new StorageService();

export function FloatingStockWindow() {
  const uiPreferences = useUiPreferences(storage);
  const { language, t } = useI18n(uiPreferences);
  const [snapshots, setSnapshots] = useState<FloatingStockSnapshot[]>([]);
  const title = snapshots.length > 0 ? `${t("app.title")} · ${snapshots.length}` : "Stock Watch Floating Quotes";

  useEffect(() => applyThemePreference(uiPreferences.theme), [uiPreferences.theme]);

  useEffect(() => {
    document.title = title;
  }, [title]);

  useEffect(() => connectFloatingSnapshots(
    () => listen<FloatingStockSnapshot[]>(FLOATING_STOCK_SNAPSHOTS_EVENT, event => setSnapshots(event.payload)),
    () => storage.notifyFloatingStockWindowReady("shared"),
    error => console.error("failed to connect hanging cards", error)
  ), []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<BackupImportResult>(APP_DATA_IMPORTED_EVENT, (event) => {
      storage.saveUiPreferences(event.payload.uiPreferences);
      window.location.reload();
    }).then((handler) => {
      unlisten = handler;
    }).catch(() => {});
    return () => unlisten?.();
  }, []);

  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    const visibility = floatingVisibilityGate(setExpanded);
    const requestSnapshot = () => storage.notifyFloatingStockWindowReady("shared")
      .catch(error => console.error("failed to refresh hanging cards", error));
    void listen<boolean>("floating-edge-visibility", event => {
      visibility.event(event.payload);
      if (event.payload) void requestSnapshot();
    }).then(async handler => {
      if (!active) { handler(); return; }
      unlisten = handler;
      const open = await invoke<boolean>("floating_edge_expanded");
      visibility.initial(open);
      if (active && open) void requestSnapshot();
    }).catch(error => console.error("failed to sync hanging visibility", error));
    return () => { active = false; visibility.dispose(); unlisten?.(); };
  }, []);

  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [cardHeights, setCardHeights] = useState<Record<string, number>>({});
  const measureCard = useCallback((id: string, height: number) => {
    setCardHeights(previous => previous[id] === height ? previous : { ...previous, [id]: height });
  }, []);
  useEffect(() => {
    const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const layout = hangingLayout(viewport.width, viewport.height,
    snapshots.map(snapshot => cardHeights[snapshot.stockCardId] ?? 136));
  const ropeHeight = layout.sag * 2 + 2;

  return (
    <main className={`floating-window hanging-overlay ${expanded ? "expanded" : "retracted"}`} aria-label={title}>
      <svg className="hanging-rope" style={{ height: ropeHeight }} viewBox={`0 0 ${viewport.width} ${ropeHeight}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`M 0 0 Q ${viewport.width / 2} ${layout.sag * 2} ${viewport.width} 0`} />
      </svg>
      {snapshots.map((snapshot, index) => <FloatingStockRow key={snapshot.stockCardId}
        snapshot={snapshot} language={language} index={index}
        placement={layout.placements[index]} onMeasure={measureCard} />)}
    </main>
  );
}

function FloatingStockRow({ snapshot, language, index, placement, onMeasure }: {
  snapshot: FloatingStockSnapshot;
  language: SupportedLanguage;
  index: number;
  placement: HangingPlacement;
  onMeasure: (id: string, height: number) => void;
}) {
  const { left, top, width, scale, restAngle, ropeAngle } = placement;
  const cardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const observer = new ResizeObserver(() => onMeasure(snapshot.stockCardId, card.offsetHeight));
    observer.observe(card);
    return () => observer.disconnect();
  }, [snapshot.stockCardId, onMeasure]);
  const change = snapshot.quote?.changePercent ?? null;
  const direction = change === null || change === 0 ? "flat" : change > 0 ? "up" : "down";
  return <div className="hanger-drop" style={{ left, top, width, "--rest-angle": `${restAngle}deg`, "--rope-angle": `${ropeAngle}deg`, "--hanger-delay": `${Math.min(index, 6) * 35}ms`, "--wind-delay": `${-index * .47}s` } as CSSProperties}>
    <div className="hanger-scale" style={{ transform: `scale(${scale})` }}>
    <article ref={cardRef} className={`hanging-stock-card quote-${direction}`}>
      <span className="hanger-rope-front" aria-hidden="true" />
      <span className="hanger-eyelet" aria-hidden="true" />
      <div className="hanging-stock-name">{snapshot.quote?.name ?? snapshot.card.name}</div>
      <div className="hanging-stock-price">{formatPrice(snapshot.quote?.price ?? null)}</div>
      <div className={`hanging-stock-change ${direction}`}>{formatChangePercent(change)}</div>
      <div className="hanging-stock-trend"><StockSparkline stock={snapshot.card} quote={snapshot.quote} snapshotData={snapshot.intraday ?? null} /></div>
      <div className="hanging-stock-code">{snapshot.card.market} {snapshot.card.symbol}</div>
      {snapshot.status !== "watching" && <span className={`stock-status ${snapshot.status}`}>{statusLabel(snapshot.status, language)}</span>}
    </article>
    </div>
  </div>;
}
