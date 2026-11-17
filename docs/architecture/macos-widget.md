# macOS Widget V1

## Runtime contract

- Local macOS App Group: `53SR5957F4.stockwatch.copilot.pro`.
- Shared file: `widget-snapshot.json` in the App Group container.
- `WidgetSnapshot.version` is `1`; timestamps are Unix milliseconds.
- Rust writes at most three pinned stocks. `freshnessValidUntil` is derived from the quote update time plus `staleAfterMs`.
- The Widget reader rejects unknown versions and treats `stale == true` or an expired `freshnessValidUntil` as stale.
- The in-process Bridge only resolves the container, atomically replaces the file, and reloads `StockWatchWidget` after a successful write.

## Deep link

The static desktop scheme is `stockwatch`. The only accepted route is `stockwatch://watchlist`; startup uses `getCurrent()` and an already-running app uses `onOpenUrl()`.

## Build

1. Install full Xcode. Widget build/test scripts preserve an explicit `DEVELOPER_DIR`, otherwise use the active full Xcode, then try `/Applications/Xcode.app` and `/Applications/Xcode-beta.app` in that order. A global Command Line Tools selection therefore does not block an installed full Xcode. Selection is local to the script and does not change `xcode-select`. For a custom installation, set `DEVELOPER_DIR=/path/to/Xcode.app/Contents/Developer`. Xcode must have completed first-launch setup and accepted its license.
2. The local macOS App Group uses the development Team ID prefix and does not require Developer Portal registration. Switch to a registered `group.*` identifier before App Store or cross-platform distribution.
3. Run `pnpm tauri:build:widget` to build only, or `pnpm tauri:build:appstore` to build, safely replace the installed app, register the Widget extension, and launch it. Override `STOCKWATCH_DEVELOPMENT_TEAM` or `STOCKWATCH_CODE_SIGN_IDENTITY` when needed.

Run `pnpm test:widget` for Bridge and Widget Reader tests. Tests use local ad-hoc signing and do not require a Developer account.

The build embeds the framework and `.appex`, signs nested code, and signs the containing `.app` last. V1 supports `.systemMedium` with compact rows and `.systemLarge` with up to three main-window-style cards.
The containing Tauri app keeps a macOS 11 deployment target while the Widget Extension requires macOS 14. This avoids an Xcode 27 Beta linker defect affecting host proc-macro dylibs built with a macOS 14 deployment target, without changing Widget availability.
