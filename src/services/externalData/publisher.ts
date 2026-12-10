import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cumulativeProfit, portfolioProfit, positionProfit, profitCurrency } from "../board/portfolioProfit";
import { identityKey } from "../market/MarketDataService";
import { getLocalDate } from "../market/barTime";
import { TradingSessionCalendarRegistry } from "../market/TradingSessionCalendar";
import { isMarketTrading } from "../market/tradingHours";
import type { NormalizedQuote, QuoteRefreshResult, StockCard, StockPositionSummary, TechnicalAnalysisResult } from "../../types/domain";

export const externalDataChanged = "external-data-service-changed";

type Input = {
  state: "loading" | "ready" | "error";
  cards: StockCard[];
  quotes: ReadonlyMap<string, NormalizedQuote>;
  refresh: QuoteRefreshResult | null;
  positions: ReadonlyMap<string, StockPositionSummary>;
  technical: TechnicalAnalysisResult | null;
  marketMinute: number;
  active: boolean;
};

function exportQuote(quote: NormalizedQuote) {
  const {
    market, symbol, quoteProviderId, name, price, previousClose, open, high, low, changeAmount,
    changePercent, volume, turnoverAmount, currency, tradingDate, tradingTime, updatedAt, status
  } = quote;
  return {
    market, symbol, quoteProviderId, name, price, previousClose, open, high, low, changeAmount,
    changePercent, volume, turnoverAmount, currency, tradingDate, tradingTime, updatedAt, status
  };
}

function exportFrame(input: Input) {
  const { cards, quotes, refresh, positions, active, marketMinute, technical } = input;
  const date = new Date(marketMinute * 60_000);
  const observedAt = date.toISOString();
  const unique = new Map(cards.map(card => [identityKey(card), card]));
  const sessions = Array.from(unique.values(), ({ market, symbol }) => {
    const timeZone = TradingSessionCalendarRegistry.getTimeZone(market, symbol);
    const day = timeZone && TradingSessionCalendarRegistry.resolve(market, symbol, getLocalDate(date, timeZone));
    const open = isMarketTrading(market, date, symbol);
    return {
      market, symbol, observedAt, validity: "unavailable",
      trading: open || (day && (day.status === "open" || day.status === "closed")) ? open : null
    };
  });
  const profits = cards.flatMap(card => {
    const summary = positions.get(card.id);
    if (!summary?.hasTransactions) return [];
    const quote = quotes.get(identityKey(card));
    return [{
      stockCardId: card.id,
      currency: profitCurrency(card, quote),
      unrealizedProfit: positionProfit(summary, quote),
      cumulativeProfit: cumulativeProfit(summary, quote),
      quoteUpdatedAt: quote?.updatedAt ?? null,
      validity: "unavailable"
    }];
  });
  const totals = portfolioProfit(cards, positions, quotes).map(({ currency, cents }) => ({
    currency, cents: cents?.toString() ?? null, validity: "unavailable"
  }));
  const stats = refresh && {
    requestedQuoteProviderId: refresh.requestedQuoteProviderId,
    effectiveQuoteProviderId: refresh.effectiveQuoteProviderId,
    requested: refresh.requested, succeeded: refresh.succeeded, failed: refresh.failed,
    startedAt: refresh.startedAt, finishedAt: refresh.finishedAt
  };
  return {
    quotes: refresh ? Array.from(quotes.values(), exportQuote) : null,
    refresh: stats, sessions, active, profits, totals, technical
  };
}

export function useExternalDataPublisher(input: Input) {
  const [enabled, setEnabled] = useState(false);
  const session = useRef<string | null>(null);
  const revision = useRef(0);
  const connected = useRef(false);
  const handshake = useRef(0);

  const send = useEffectEvent(() => {
    if (!connected.current || !session.current || input.state !== "ready") return;
    const frame = { ...exportFrame(input), session: session.current, revision: ++revision.current };
    void invoke("external_data_frame", { frame }).catch(() => {
      // The native service records a bounded diagnostic. A later heartbeat can recover.
      connected.current = false;
    });
  });

  const beat = useEffectEvent(async () => {
    if (!session.current) return;
    const attempt = ++handshake.current;
    const heartbeat = {
      session: session.current, startedAt: Math.floor(performance.timeOrigin), state: input.state
    };
    try {
      const address = await invoke<string | null>("external_data_heartbeat", { heartbeat });
      if (attempt !== handshake.current) return;
      const wasConnected = connected.current;
      connected.current = address !== null;
      if (!wasConnected && connected.current) send();
    } catch {
      if (attempt === handshake.current) connected.current = false;
    }
  });

  useEffect(() => {
    if (!isTauri()) return;
    session.current ??= crypto.randomUUID();
    let mounted = true;
    let fromEvent = false;
    const stop = listen<boolean>(externalDataChanged, event => {
      if (!mounted) return;
      fromEvent = true;
      handshake.current++;
      connected.current = false;
      setEnabled(event.payload);
      if (event.payload) void beat();
    });
    void stop.then(() => invoke<{ listening: boolean }>("external_data_status")).then(result => {
      if (mounted && !fromEvent) setEnabled(result.listening);
    }).catch(() => {});
    return () => {
      mounted = false;
      handshake.current++;
      connected.current = false;
      void stop.then(unlisten => unlisten()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void beat();
    const timer = window.setInterval(() => void beat(), 5_000);
    return () => window.clearInterval(timer);
  }, [enabled, input.state]);

  const fingerprint = input.technical?.sourceFingerprint;
  useEffect(() => {
    if (enabled) send();
  }, [enabled, input.cards, input.quotes, input.refresh, input.positions, input.state, input.marketMinute, input.active, fingerprint]);
}
