import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { FloatingStockSnapshot } from "./types/domain";
import { useI18n } from "./services/i18n/useI18n";
import { applyThemePreference } from "./services/preferences/UiPreferences";
import { useUiPreferences } from "./services/preferences/useUiPreferences";
import {
  FLOATING_STOCK_SNAPSHOTS_EVENT,
  StorageService
} from "./services/storage/StorageService";
import { statusLabel } from "./services/status/stockStatus";
import { formatChangePercent, formatPrice } from "./utils/format";

const storage = new StorageService();

export function FloatingStockWindow() {
  const stockCardId = getFloatingStockCardId();
  const uiPreferences = useUiPreferences(storage);
  const { language, t } = useI18n(uiPreferences);
  const [snapshot, setSnapshot] = useState<FloatingStockSnapshot | null>(null);
  const displayName = snapshot?.quote?.name ?? snapshot?.card.name ?? "";
  const changePercent = snapshot?.quote?.changePercent ?? null;
  const changeClass = changePercent === null ? "" : changePercent >= 0 ? "up" : "down";

  useEffect(() => applyThemePreference(uiPreferences.theme), [uiPreferences.theme]);

  useEffect(() => {
    document.title = displayName ? `${displayName} · Stock Watch` : "Stock Watch Floating Quote";
  }, [displayName]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<FloatingStockSnapshot[]>(FLOATING_STOCK_SNAPSHOTS_EVENT, (event) => {
      const next = event.payload.find((item) => item.stockCardId === stockCardId) ?? null;
      setSnapshot(next);
    })
      .then((handler) => {
        unlisten = handler;
      })
      .catch(() => {});

    void storage.notifyFloatingStockWindowReady(stockCardId).catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [stockCardId]);

  useEffect(() => {
    let unlistenMove: (() => void) | undefined;
    let unlistenResize: (() => void) | undefined;
    const current = getCurrentWindow();
    const persist = debounce(() => {
      void persistGeometry(stockCardId).catch(() => {});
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
  }, [stockCardId]);

  const statusText = useMemo(
    () => (snapshot ? statusLabel(snapshot.status, language) : t("floating.loading")),
    [language, snapshot, t]
  );

  function startDragging(event: React.MouseEvent<HTMLElement>) {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    void getCurrentWindow().startDragging().catch(() => {});
  }

  async function closeFloatingWindow() {
    await persistGeometry(stockCardId).catch(() => {});
    await storage.closeFloatingStockWindow(stockCardId).catch(() => {});
  }

  return (
    <main className="floating-window">
      <header className="floating-drag" aria-label={t("floating.drag")} onMouseDown={startDragging}>
        <span className="floating-name">{displayName || t("floating.loading")}</span>
        <button
          className="floating-close"
          type="button"
          aria-label={t("floating.close")}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={() => void closeFloatingWindow()}
        >
          ×
        </button>
      </header>
      <section className="floating-body">
        <div className="floating-price-row">
          <span className="floating-price">{formatPrice(snapshot?.quote?.price ?? null)}</span>
          <span className={`floating-change ${changeClass}`}>{formatChangePercent(changePercent)}</span>
        </div>
        <div className="floating-meta">
          <span>
            {snapshot?.card.market ?? "--"} {snapshot?.card.symbol ?? "--"}
          </span>
          <span className={`badge ${snapshot?.status ?? "stale"}`}>{statusText}</span>
        </div>
      </section>
    </main>
  );
}

function getFloatingStockCardId(): string {
  const prefix = "#/floating/";
  return window.location.hash.startsWith(prefix) ? decodeURIComponent(window.location.hash.slice(prefix.length)) : "";
}

async function persistGeometry(stockCardId: string) {
  if (!stockCardId) {
    return;
  }

  const window = getCurrentWindow();
  const [position, size] = await Promise.all([window.outerPosition(), window.innerSize()]);
  await storage.saveFloatingStockWindowGeometry({
    stockCardId,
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
