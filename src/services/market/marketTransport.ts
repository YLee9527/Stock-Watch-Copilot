import { invoke, isTauri } from "@tauri-apps/api/core";

export type MarketTextHeader = {
  name: string;
  value: string;
};

export type MarketTextRequest = {
  url: string;
  headers: MarketTextHeader[];
  timeoutMs: number;
};

export type MarketTextResponse = {
  text: string;
  statusCode: number;
};

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  }
}

export function canUseTauriTransport(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}

export async function fetchMarketText(request: MarketTextRequest): Promise<MarketTextResponse> {
  if (!canUseTauriTransport()) {
    throw new Error("Real market data is available in the Tauri app. Browser dev mode will use fallback providers.");
  }

  return invoke<MarketTextResponse>("fetch_market_text", { request });
}
