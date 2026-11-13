import { useEffect, useRef, useState, type CSSProperties } from "react";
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

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<FloatingStockSnapshot[]>(FLOATING_STOCK_SNAPSHOTS_EVENT, (event) => {
      setSnapshots(event.payload);
    })
      .then((handler) => {
        unlisten = handler;
      })
      .catch(() => {});

    void storage.notifyFloatingStockWindowReady("shared").catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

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
    void listen<boolean>("floating-edge-visibility", event => setExpanded(event.payload))
      .then(async handler => {
        if (!active) { handler(); return; }
        unlisten = handler;
        const open = await invoke<boolean>("floating_edge_expanded");
        if (active) setExpanded(open);
      }).catch(() => {});
    return () => { active = false; unlisten?.(); };
  }, []);

  const [screenWidth, setScreenWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setScreenWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const count = Math.max(1, snapshots.length);
  const gap = Math.min(28, screenWidth / (count * 8));
  const cardWidth = Math.min(250, Math.max(1, (screenWidth - 80 - gap * (count - 1)) / count));
  const start = (screenWidth - (cardWidth * count + gap * (count - 1))) / 2;

  return (
    <main className={`floating-window hanging-overlay ${expanded ? "expanded" : "retracted"}`} aria-label={title}>
      <svg className="hanging-rope" viewBox={`0 0 ${screenWidth} 140`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`M 0 0 Q ${screenWidth / 2} 128 ${screenWidth} 0`} />
      </svg>
      {snapshots.map((snapshot, index) => {
        const left = start + index * (cardWidth + gap);
        const t = (left + cardWidth - 22) / screenWidth;
        // The hole and the rotation pivot share this exact point on the rope.
        const top = 4 * 64 * t * (1 - t) - 16;
        return <FloatingStockRow key={snapshot.stockCardId} snapshot={snapshot}
          language={language} index={index} left={left} top={top} width={cardWidth}
          ropeAngle={Math.atan(256 * (1 - 2 * t) / screenWidth) * 180 / Math.PI} />;
      })}
    </main>
  );
}

function FloatingStockRow({ snapshot, language, index, left, top, width, ropeAngle }: {
  snapshot: FloatingStockSnapshot;
  language: SupportedLanguage;
  index: number;
  left: number;
  top: number;
  width: number;
  ropeAngle: number;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(136);
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const observer = new ResizeObserver(() => setHeight(card.offsetHeight));
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  // Rotate a uniform card until its centre of mass sits directly below the hole.
  const restAngle = Math.atan2(22 - width / 2, height / 2 - 16) * 180 / Math.PI;
  const change = snapshot.quote?.changePercent ?? null;
  const direction = change === null || change === 0 ? "flat" : change > 0 ? "up" : "down";
  return <div className="hanger-drop" style={{ left, top, width, "--rest-angle": `${restAngle}deg`, "--rope-angle": `${ropeAngle}deg`, "--hanger-delay": `${Math.min(index, 6) * 35}ms`, "--wind-delay": `${-index * .47}s` } as CSSProperties}>
    <article ref={cardRef} className={`hanging-stock-card quote-${direction}`}>
      <span className="hanger-rope-front" aria-hidden="true" />
      <span className="hanger-eyelet" aria-hidden="true" />
      <div className="hanging-stock-name">{snapshot.quote?.name ?? snapshot.card.name}</div>
      <div className="hanging-stock-price">{formatPrice(snapshot.quote?.price ?? null)}</div>
      <div className={`hanging-stock-change ${direction}`}>{formatChangePercent(change)}</div>
      <div className="hanging-stock-code">{snapshot.card.market} {snapshot.card.symbol}</div>
      {snapshot.status !== "watching" && <span className={`stock-status ${snapshot.status}`}>{statusLabel(snapshot.status, language)}</span>}
    </article>
  </div>;
}
