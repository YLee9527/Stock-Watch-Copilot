import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import type { FloatingStockSnapshot } from "./types/domain";
import type { SupportedLanguage, Translate } from "./services/i18n/I18nService";
import { useI18n } from "./services/i18n/useI18n";
import { applyThemePreference } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import {
  APP_DATA_IMPORTED_EVENT,
  FLOATING_STOCK_SNAPSHOTS_EVENT,
  StorageService,
  type BackupImportResult
} from "./services/storage/StorageService";
import { verticalOverlayScrollbarOptions } from "./services/scrollbars/overlayScrollbars";
import { statusLabel } from "./services/status/stockStatus";
import { formatChangePercent, formatPrice } from "./utils/format";
import { quoteCornerGradientColor } from "./services/board/cardQuoteGradient";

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

  useEffect(() => {
    let unlistenMove: (() => void) | undefined;
    let unlistenResize: (() => void) | undefined;
    const current = getCurrentWindow();
    const persist = debounce(() => {
      void persistGeometry().catch(() => {});
    }, 350);

    void current.onMoved(() => persist()).then((handler) => {
      unlistenMove = handler;
    });
    void current.onResized(() => persist()).then((handler) => {
      unlistenResize = handler;
    });

    return () => {
      unlistenMove?.();
      unlistenResize?.();
      persist.cancel();
    };
  }, []);

  function startDragging(event: React.MouseEvent<HTMLElement>) {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    void getCurrentWindow().startDragging().catch(() => {});
  }

  async function hideFloatingWindow() {
    await persistGeometry().catch(() => {});
    await storage.hideFloatingStockWindow().catch(() => {});
  }

  async function unpinStock(stockCardId: string) {
    await storage.closeFloatingStockWindow(stockCardId).catch(() => {});
    setSnapshots((current) => current.filter((snapshot) => snapshot.stockCardId !== stockCardId));
  }

  return (
    <main className="floating-window shared-floating-window">
      <header className="floating-drag" aria-label={t("floating.drag")} onMouseDown={startDragging}>
        <span className="floating-title">
          <span className="app-logo floating-logo" aria-hidden="true"></span>
          <span className="floating-name">{t("app.title")}</span>
        </span>
        <button
          className="floating-close"
          type="button"
          aria-label={t("floating.hide")}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={() => void hideFloatingWindow()}
        >
          ×
        </button>
      </header>
      <OverlayScrollbarsComponent className="floating-list" options={verticalOverlayScrollbarOptions} defer>
        {snapshots.length === 0 ? (
          <div className="floating-empty">{t("floating.loading")}</div>
        ) : (
          snapshots.map((snapshot) => (
            <FloatingStockRow
              key={snapshot.stockCardId}
              snapshot={snapshot}
              language={language}
              t={t}
              onUnpin={() => void unpinStock(snapshot.stockCardId)}
            />
          ))
        )}
      </OverlayScrollbarsComponent>
    </main>
  );
}

function FloatingStockRow({
  snapshot,
  language,
  t,
  onUnpin
}: {
  snapshot: FloatingStockSnapshot;
  language: SupportedLanguage;
  t: Translate;
  onUnpin: () => void;
}) {
  const displayName = snapshot.quote?.name ?? snapshot.card.name;
  const changePercent = snapshot.quote?.changePercent ?? null;
  const changeClass = changePercent === null ? "flat" : changePercent > 0 ? "up" : changePercent < 0 ? "down" : "flat";
  const quoteCornerColor = quoteCornerGradientColor(changePercent);
  const statusText = useMemo(
    () => statusLabel(snapshot.status, language),
    [language, snapshot.status]
  );

  return (
    <article className={`stock-card floating-stock-card quote-${changeClass}`} style={quoteCornerColor ? { "--quote-corner-color": quoteCornerColor } as CSSProperties : undefined}>
      {quoteCornerColor ? <span className="quote-corner-gradient" aria-hidden="true" /> : null}
      <button className="floating-row-close" type="button" aria-label={t("floating.close")} onClick={onUnpin}>
        ×
      </button>
      <div className="stock-top">
        <span className="stock-name">{displayName}</span>
      </div>
      <div className="stock-value">
        <span className="price">{formatPrice(snapshot.quote?.price ?? null)}</span>
        <span className={`change ${changeClass}`}>{formatChangePercent(changePercent)}</span>
      </div>
      <div className="stock-meta">
        <span className="symbol">
          {snapshot.card.market} {snapshot.card.symbol}
        </span>
        <span className={`badge ${snapshot.status}`}>{statusText}</span>
      </div>
    </article>
  );
}

async function persistGeometry() {
  const window = getCurrentWindow();
  const [position, size] = await Promise.all([window.outerPosition(), window.innerSize()]);
  await storage.saveFloatingStockWindowGeometry({
    stockCardId: "shared",
    x: position.x,
    y: position.y,
    width: size.width,
    height: size.height
  });
}

function debounce(callback: () => void, delayMs: number): (() => void) & { cancel: () => void } {
  let timer: number | undefined;
  const run = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
    }
    timer = window.setTimeout(callback, delayMs);
  };
  run.cancel = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
    }
  };
  return run;
}
