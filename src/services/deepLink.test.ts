import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  current: null as string[] | null,
  listener: undefined as ((urls: string[]) => void) | undefined,
  show: vi.fn(async () => {}),
  isMinimized: vi.fn(async () => false),
  unminimize: vi.fn(async () => {}),
  setFocus: vi.fn(async () => {}),
  unlisten: vi.fn()
}));

vi.mock("@tauri-apps/plugin-deep-link", () => ({
  getCurrent: vi.fn(async () => mocks.current),
  onOpenUrl: vi.fn(async (listener: (urls: string[]) => void) => {
    mocks.listener = listener;
    return mocks.unlisten;
  })
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    show: mocks.show,
    isMinimized: mocks.isMinimized,
    unminimize: mocks.unminimize,
    setFocus: mocks.setFocus
  })
}));

import { installWatchlistDeepLinkHandler, isWatchlistDeepLink } from "./deepLink";

beforeEach(() => {
  mocks.current = null;
  mocks.listener = undefined;
  mocks.show.mockClear();
  mocks.isMinimized.mockClear();
  mocks.unminimize.mockClear();
  mocks.setFocus.mockClear();
  mocks.unlisten.mockClear();
});

describe("isWatchlistDeepLink", () => {
  it("accepts only the static watchlist route", () => {
    expect(isWatchlistDeepLink("stockwatch://watchlist")).toBe(true);
    expect(isWatchlistDeepLink("stockwatch://watchlist/")).toBe(true);
    expect(isWatchlistDeepLink("stockwatch://watchlist?source=widget")).toBe(false);
    expect(isWatchlistDeepLink("stockwatch://settings")).toBe(false);
    expect(isWatchlistDeepLink("https://watchlist")).toBe(false);
    expect(isWatchlistDeepLink("not-a-url")).toBe(false);
  });

  it("handles a cold-start URL from getCurrent", async () => {
    mocks.current = ["stockwatch://watchlist"];
    const onOpen = vi.fn();

    const unlisten = await installWatchlistDeepLinkHandler(onOpen);

    expect(onOpen).toHaveBeenCalledOnce();
    expect(mocks.show).toHaveBeenCalledOnce();
    expect(mocks.setFocus).toHaveBeenCalledOnce();
    expect(unlisten).toBe(mocks.unlisten);
  });

  it("handles onOpenUrl while running and ignores invalid routes", async () => {
    const onOpen = vi.fn();
    await installWatchlistDeepLinkHandler(onOpen);

    mocks.listener?.(["stockwatch://settings", "stockwatch://watchlist"]);
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledOnce());
    expect(mocks.show).toHaveBeenCalledOnce();
  });
});
