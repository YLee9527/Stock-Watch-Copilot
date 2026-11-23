# AGENTS.md

## Role
You are working on **观研 (Guanyan Desk)**, a macOS stock watchlist app.

This repository already contains product, UI, and API documentation under `docs/` (index: `docs/README.md`). Do **not** restate those documents in plans or answers. Read only the minimal parts needed for the current task.

## Token / Quota Discipline
Operate in extreme low-token mode.

- Do not scan the whole repository unless explicitly necessary.
- Prefer `rg`, `find`, `ls`, and targeted file reads.
- Before reading long files, search for the exact section or keyword first.
- Limit command output with `head`, `sed -n`, or `rg -n`.
- Do not paste large file contents into responses.
- Do not produce long explanations unless requested.
- Do not rewrite unrelated code.
- Do not refactor broadly without permission.
- Final replies should be short: `Changed`, `Validation`, `Notes`.

Recommended command patterns:

```bash
find . -maxdepth 3 -type f | sort
rg -n "keyword" docs src src-tauri prototypes package.json tauri.conf.json
sed -n '1,160p' path/to/file
```

Avoid:

```bash
cat large_file.md
find . -type f -exec cat {} \;
```

## Source of Truth
Use these docs only when relevant:

- `docs/product/a-share-agent-v1.md` — 本次看板与 Agent 升级的确认范围、开发现状及验收缺口；升级时优先于早期 PRD/UI 建议，完成状态须有验证证据。

- `docs/product/prd-v1.md` — product requirements.
- `docs/product/ui-prototype-v1.md` — UI behavior and prototype rules.
- `docs/reference/sina-http-market-api.md` — Sina HTTP market API notes.
- `docs/reference/tencent-http-market-api.md` — Tencent HTTP market API notes.
- `docs/architecture/market-data-providers.md` — API source switching, provider abstraction, normalized quote model, fallback/cache/stale rules.
- `prototypes/ui/index.html` — current UI demo.
- `prototypes/ui/critique.json` — UI critique if present.

When requirements conflict, use this priority:

1. User's latest message.
2. `AGENTS.md`.
3. `docs/architecture/market-data-providers.md` for API-source architecture.
4. `docs/product/ui-prototype-v1.md` for UI behavior.
5. `docs/product/prd-v1.md` for product scope.
6. Provider-specific docs for Sina / Tencent parsing.
7. Existing code.

## Product Boundaries
This is a watchlist and alert app, not a trading app.

Do not add:

- Buy / sell trading buttons.
- Broker login.
- Auto trading.
- Order placement.
- Brokerage account features.
- Heavy charting unless requested.

## Current UI Direction
The main UI is a compact Kanban-style stock watch board:

- Lanes are arranged horizontally.
- Each lane is a custom stock category.
- Stock cards inside a lane are arranged vertically.
- Too many lanes: horizontal scrolling.
- Too many cards in a lane: lane-level vertical scrolling.
- Default stock card shows only primary info:
  - stock name
  - current price
  - change percent
  - market + symbol
  - status badge

Status rules:

- `观察中`: gray badge.
- `接近买入价`: green badge.
- `接近卖出价`: red badge.
- China quote convention still applies to quote movement: red = up, green = down.
- Do not confuse movement color with plan-status color.

Stock card context menu:

- Right-click stock card opens native macOS-style context menu.
- Menu items:
  1. 设置提醒（统一配置买入/卖出价与技术条件）
  2. 标记为重点
  3. 移动到其他卡片栏
  4. 查看详情
  5. 删除
- `删除` must be the last item and destructive.
- Deleting removes the card from the lane.

## API Source Architecture
API source support must be generic and extensible.

Current sources:

- `sina`
- `tencent`

Future sources must be addable without changing UI components.

Required architecture:

- UI never parses provider-specific response formats.
- UI consumes only normalized quote data.
- Provider-specific code lives behind a shared provider interface.
- Source switching must be user-controlled from settings or equivalent config.
- Runtime source switching must not require app restart unless explicitly unavoidable.
- Persist selected source.
- Preserve stale cached quote data when refresh fails.
- Mark failed or old data as stale/error; do not silently clear cards.

Expected provider pattern:

```ts
interface MarketDataProvider {
  id: string
  name: string
  getQuote(input: QuoteRequest): Promise<NormalizedQuote>
  getQuotes(inputs: QuoteRequest[]): Promise<NormalizedQuote[]>
  getStatus(): Promise<ProviderStatus>
}
```

`SinaProvider` and `TencentProvider` must both map to the same normalized model. Do not leak Sina comma-separated strings or Tencent `~`-separated strings outside provider modules.

Provider selection should be centralized, for example:

```ts
MarketDataService
  -> ProviderRegistry
  -> selected MarketDataProvider
  -> NormalizedQuote
```

## Data / Persistence Rules
Persist user-owned data:

- lanes
- stock cards
- selected API source
- planned buy price
- planned sell price
- pinned state
- sort order
- alert/status metadata if implemented

Do not persist secrets unless explicitly needed. If API keys are introduced later, use secure storage guidance before implementation.

## Implementation Rules
- 每个开发节点完成后，同步受影响的文档，验证通过后单独提交该节点的改动。提交信息说明完成的内容；仅在本地提交，不自动推送。
- 每次提交前运行仓库的 [pre-commit 检查](docs/development/getting-started.md#提交前检查)。检查失败时先修复，再提交。
- Keep domain types explicit.
- Keep provider code isolated.
- Keep UI components dumb where possible.
- Put parsing and normalization in services/providers.
- Do not duplicate normalized quote calculation in components.
- Do not hardcode one API source into UI.
- Mock data must use the same normalized model as real providers.

## Validation
Run the smallest validation relevant to the change.

Prefer:

```bash
pnpm typecheck
pnpm build
pnpm test
cargo check
```

Only run commands that exist in the project.

If validation is skipped, state why briefly.

## Final Response Format
Use this format:

```md
Changed:
- ...

Validation:
- ...

Notes:
- ...
```

Keep it concise. Do not summarize unchanged docs or restate the whole project.

## 文档管理

项目文档使用 `project-docs` 维护，随应用变更在同一任务中更新并交付。涉及功能、接口、
配置、数据、架构或开发部署流程变更，以及创建或整理文档时，先读取
[项目文档规范](.agent-guides/documentation/GUIDE.md)，按需读取模板。
更新受影响的 `docs/` 文档；新增、移动或废弃文档时同步更新[文档索引](docs/README.md)。
交付前核对文档与实际行为，并说明更新了哪些文档；无文档影响时简述原因。
