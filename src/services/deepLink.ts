import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { getCurrentWindow } from "@tauri-apps/api/window";

export const WATCHLIST_DEEP_LINK = "stockwatch://watchlist";

export function isWatchlistDeepLink(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "stockwatch:"
      && url.hostname === "watchlist"
      && (url.pathname === "" || url.pathname === "/")
      && url.username === ""
      && url.password === ""
      && url.port === ""
      && url.search === ""
      && url.hash === "";
  } catch {
    return false;
  }
}

export async function installWatchlistDeepLinkHandler(onOpen: () => void): Promise<() => void> {
  const open = async (value: string) => {
    if (!isWatchlistDeepLink(value)) {
      return;
    }

    onOpen();
    const window = getCurrentWindow();
    await window.show();
    if (await window.isMinimized()) {
      await window.unminimize();
    }
    await window.setFocus();
  };

  const current = await getCurrent();
  await Promise.all((current ?? []).map(open));
  return onOpenUrl((urls) => {
    void Promise.all(urls.map(open));
  });
}
