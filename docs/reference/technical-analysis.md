# Technical Analysis Specification

## Boundaries

- Technical analysis consumes one normalized `KLineSeries` interval at a time.
- The detail coordinator currently requests up to 240 bars for warm-up and renders the latest 60. The engine accepts any number of bars and never truncates input.
- P1 and P2 are deterministic research aids. They do not predict probabilities or produce buy/sell recommendations.
- AI interpretation is optional, manually triggered, and cannot replace indicator calculation.

## Versioned rules

The internal `technical-rules-v1` configuration owns MA slope lookbacks, market-structure lookback, support/resistance thresholds, interpretation weights and state boundaries. Any behavioral threshold change must use a new rules version. These values are not user settings in the first release.

For MA period `N` and configured lookback `L`:

```text
currentMA = MA_N[t]
baseMA = MA_N[t-L]
percentPerBar = ((currentMA / baseMA) - 1) * 100 / L
atrPerBar = (currentMA - baseMA) / L / ATR14[t]
```

Slope lookbacks are MA5=3, MA10=5, MA20=5 and MA60=10. Classification uses ATR-normalized slope when available and percentage-per-bar otherwise.

Support/resistance candidates use confirmed two-bar pivots, range extremes and MA20/60. Candidate clustering and zone widths are ATR-aware with percentage fallbacks; the default rules return at most two zones per side.

## Fingerprints and history

- `sourceFingerprint` identifies canonical normalized OHLCV data only.
- `analysisInputFingerprint` adds technical rules, the current price used by P2 and planned prices.
- `aiInputFingerprint` adds the semantic quote snapshot, AI provider/model and AI contract version.

Technical AI reports store all three values. History is isolated by stock and interval and is marked stale when chart data, quote data, planned prices, technical rules, AI contract or AI provider configuration changes.

AI statements must cite known evidence IDs. Unknown evidence, certainty claims, probability language and direct trading recommendations are rejected.

The application language is captured when a report is generated and controls all user-facing AI text. Changing the application language does not translate existing reports or make them stale; regenerating uses the language active at that time.

Both standard AI analysis and technical AI interpretation support a stored system-prompt override. Clearing the override restores the application default; prompt changes apply only to reports generated afterwards.

## Technical alerts and review

- `KLinePoint.time` is the ISO UTC bar-end instant. Provider adapters own conversion from provider timestamps.
- K-line alerts evaluate only bars accepted by `CompletedBarResolver`. Existing planned-price proximity alerts remain quote-driven.
- A subscription points to an immutable revision that locks both the technical rules version and alert evaluator contract version. Version registries never silently substitute the current default.
- The persisted `armed/matched` edge state prevents repeated events while a condition remains true. Event idempotency is enforced by a database unique key containing subscription, revision, match key and completed bar time.
- Startup recovery evaluates at most 60 completed bars in order and records a recovery gap when older history cannot be checked.
- Timeline identity is `sourceType + sourceId`; ordering is `occurredAt`, fixed `sourceRank`, then `sourceId`, all descending.

## WeChat delivery

Subscribe specific technical conditions in the card context menu → Set alerts → Technical alerts; stock details links to the same dialog. The dialog also manages existing quote-driven buy/sell plans without changing either evaluator. Card icons summarize saved price plans and enabled technical conditions; their tooltips include the locked interval and condition parameters. Settings → Notifications controls independent WeChat routing, stock scope, cooldown and event delivery limits; it does not redefine the technical condition. The channel forwards persisted current-revision events and applies the existing completed-bar freshness window without changing system-notification receipts. See [WeChat channel](weixin-channel.md) for configuration ownership and validation limits.
