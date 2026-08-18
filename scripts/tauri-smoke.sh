#!/bin/sh
set -eu

pnpm typecheck
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build --debug --bundles app

printf '%s\n' \
  'Native macOS smoke build completed.' \
  'Manual release checks still required:' \
  '1. Launch the built .app and verify SQLite/IPC data round-trip.' \
  '2. Grant notification permission and trigger a technical notification.' \
  '3. Quit after an event is queued, relaunch, and verify Outbox recovery.' \
  '4. Sleep and wake macOS, then verify limited completed-bar catch-up.'
