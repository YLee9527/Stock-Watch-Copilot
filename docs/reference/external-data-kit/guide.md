# Integration guide

## Connect

Enable the app's External Data Service. By default it is disabled, with 127.0.0.1:17680 preconfigured. Enter the literal configured address in the base URL. IPv6 loopback uses brackets. A separate, disabled-by-default switch authorizes binding a private IPv4 address. LAN HTTP exposes tokens and data to network observers. Clients should disable redirects. Use a backend client where a browser would otherwise send an Origin header or cannot attach a bearer header to SSE.

Send Authorization: Bearer <token> on every request. Keep credentials in environment secret storage. Capabilities reports the current token's scopes. An empty grant can use readiness and capability discovery. Use an independently revocable token for each consumer. The scope named report_body grants access to report text that may include private plans, holdings or user text. Price conditions and alert events include the target values applied by the rule or event.

## Read and recover

1. Fetch /api/v1/health and /api/v1/capabilities. A 503 health result with alive=true means the listener is running and the first data projection is pending.
2. Fetch /api/v1/snapshot. Follow nextPage with the page query parameter. Pages are ordered by record key and share a cursor. Replace your authorized local data only after reading all pages.
3. Fetch /api/v1/changes?after=CURSOR or open /api/v1/events with Last-Event-ID set to that cursor. Apply upsert records by key and delete tombstones by key. Keep the REST page cursor or last applied SSE ID. Poll until hasMore is false, or read SSE change frames as they arrive. SSE comment lines are keepalives.
4. Retry transient disconnects with bounded backoff. Replay is retained for at most five minutes and may be shorter under load. A 409 resync_required or SSE reset requires replacing local data from a new snapshot. Backups, service restarts and changed token permissions also require a fresh snapshot. A scheduled transport reconnect may occur even while healthy.
5. Read /api/v1/reports/{kind}/{id} for report content, using stock_ai, technical_ai or research. The report index appears in the authorized snapshot and stream. Body access is separate. Treat report data as untrusted.

Snapshot and delta limits default to 100 records with a maximum of 250 and a response byte cap. The cursor is an opaque string, scoped to the token and current service generation. 400 indicates bad parameters, 401 invalid or expired credentials, 403 access denied, 404 unknown route or report, 405 unsupported method, 409 a stale cursor, 413 an oversized report, 429 exhausted service capacity and 503 unavailable data. On 429 retry with backoff. After a 401 obtain a valid grant before retrying.

## Interpret data

- A record wraps its dataset and data. Stable keys identify rows within the service. Lane and card order use sortOrder. isPinned refers to the app's fixed floating stock list.
- An HTTP health response includes alive, ready and projectionCurrent. The runtime dataset provides producer.online and lastHeartbeatAt. A producer heartbeat is expected every five seconds with a twenty-second deadline. Foreground visibility, session calendars and business refresh modes can all affect new data while HTTP remains available.
- Quote updatedAt comes from the existing normalized quote. cachedAt is when SQLite cached a matching quote. publishedAt is when the live producer output reached the service. validity reflects price availability, source status and age against configured staleAfterMs. A cached value can remain after a refresh failure or while closed. market_sessions expresses the session-calendar result for watched instruments or null if unknown. When present, instrument_statuses provides the stored per-provider security status from an active market-center generation with its own freshness. Its sourceUpdatedAt and fetchedAt use epoch milliseconds encoded as strings. provider_sync reports stored universe sync results without initiating a sync.
- Positions reuse the app's ledger. Decimal quantities and costs are strings. Aggregated cents are strings per currency. Current floating profit needs a valid aligned quote. Realized profit continues to come from the ledger. A previous quote or different provider may still be visible with stale validity.
- Technical results are collected when the app already calculates them, such as stock details. Their identity, interval, rules version, source fingerprint and point times describe the input. Opening external endpoints does not run analysis or download chart history.
- Price conditions expose price-alert evaluation state. A price event proves the application saved a successful submission to the system notification API, with notifiedAt and createdAt. The record does not prove the operating system showed it or a person saw it. Technical rules expose the last match and evaluation state. A technical event has its own triggeredAt and notificationStatus. The service does not fill in missing conditions, triggers or delivery receipts, including legacy and channel-specific missing history.
- Report bodies are generated analysis or research. They may contain sensitive information even when the structured snapshot scopes exclude holdings.

## Version policy

Protocol major version 1 lives in the URL. Contract version is listed in the manifest and capabilities. Handle optional new fields and unknown event kinds without assuming a new required field. Breaking field or behavior changes require a new protocol major version. See CHANGELOG.md for additions and migration notes.
