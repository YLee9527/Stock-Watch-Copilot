# Stock Watch Copilot

AI 盯盘驾驶舱 MVP，基于 Tauri + React + TypeScript + SQLite。

## Local Development

```bash
pnpm install
pnpm dev
pnpm tauri dev
```

## Validation

```bash
pnpm build
cd src-tauri && cargo check
```

`pnpm tauri build` may fail in the DMG bundling step depending on the local macOS packaging environment. In that case, use `pnpm build` plus `cargo check` to validate the MVP code paths.

## Architecture Notes

- React components consume normalized app models from service/provider layers.
- Real Sina requests are implemented only in the Tauri Rust boundary under `src-tauri/src/sina.rs`.
- SQLite is wired through the Tauri SQL plugin and initialized with migrations under `src-tauri/migrations/`.
- External AI providers are configuration placeholders in MVP. Runtime interpretation uses `TemplateProvider`.

所有 AI 解读、区间观察、持仓计划和复盘内容均应包含：

```text
仅供研究和复盘参考，不构成投资建议。
```
