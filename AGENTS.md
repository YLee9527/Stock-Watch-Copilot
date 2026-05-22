# AGENTS.md

## Required reading

Before implementation, read only the files required for the current task.

Default references:

- `wiki/prd.md`
- `wiki/ui_prototype_spec.md`
- `wiki/api.md`
- `prototypes/ui/`

Use `prototypes/ui/` only as visual reference.

Do not read large documents repeatedly if they have not changed. Prefer targeted reads.

## Source of truth

- Product requirements are in `wiki/prd.md`.
- UI and visual rules are in `wiki/ui_prototype_spec.md`.
- Market data API rules and available interfaces are in `wiki/api.md`.
- HTML files under `prototypes/ui/` are prototypes only.
- Production code must live under `src/`.
- Do not modify `prototypes/ui/` unless explicitly asked.
- Do not invent a new product direction if the PRD / UI spec already defines it.
- Do not invent or guess market data APIs. Use `wiki/api.md` as the source of truth for API-related work.

Priority order:

1. Current user request
2. `wiki/prd.md`
3. `wiki/ui_prototype_spec.md`
4. `wiki/api.md`
5. `prototypes/ui/`
6. Existing production code under `src/`

If sources conflict, follow the latest explicit user request and mention the conflict briefly.

## Token and quota efficiency

- Minimize token usage.
- Do not read large files unless needed.
- Prefer targeted file reads over scanning the whole repository.
- Do not repeatedly re-read unchanged documents.
- Summarize findings briefly before editing.
- Make focused changes only for the requested task.
- Do not implement future scope early.
- Do not generate large reports unless explicitly requested.
- Avoid rewriting files that only need small edits.
- Reuse existing components, types, utilities, and styles whenever possible.
- Keep responses concise and include only changed files, key decisions, and verification results.

## Development rules

- Follow only the task requested by the user.
- Keep UI, market data, persistence, AI providers, and business logic separated.
- Do not couple UI directly to Sina, OpenAI, Anthropic, Codex CLI, Claude Code CLI, or any external provider.
- Do not introduce providers, APIs, services, or sidecars that are not defined in `wiki/prd.md` or `wiki/api.md` unless explicitly requested.
- Use mock data unless the user explicitly asks to connect real data.
- Do not add real network requests, SQLite, or AI calls unless explicitly requested.
- Do not change information architecture unless the task requires it.
- Do not modify generated prototype files unless explicitly requested.

## UI rules

- Follow `wiki/ui_prototype_spec.md` and the latest approved UI output.
- The app should feel like a macOS-native desktop application, not a generic web dashboard.
- Preserve the existing product structure and visual direction.
- Keep market data readable and dense enough for desktop use.
- Use loading, error, empty, stale, and cached-data states where applicable.
- Avoid decorative effects that reduce readability.
- Reuse existing design tokens and components before creating new ones.

## API and provider rules

- API-related implementation must reference `wiki/api.md`.
- Do not guess endpoint URLs, request parameters, response fields, encodings, or parsing rules.
- Do not duplicate large API documentation inside code comments or AGENTS.md.
- UI components must consume normalized app models, not raw provider responses.
- Provider-specific parsing must live in provider/service layers.
- Market data access must go through the project’s service/provider abstraction.
- Provider failures should not break the UI.
- Preserve previous usable data when refresh fails.
- Treat empty data, stale data, non-trading days, suspended stocks, and provider errors as expected states.
- Do not log secrets, API keys, cookies, brokerage credentials, or sensitive user notes.
- If `wiki/api.md` and implementation behavior conflict, update the implementation or report the mismatch before continuing.

## Compliance

Do not use investment-advice wording such as:

- 建议买入
- 建议卖出
- 精准买点
- 精准卖点
- 必涨
- 稳赚
- 抄底
- 满仓
- 牛股
- buy recommendation
- sell recommendation
- guaranteed profit
- exact entry point
- must rise

Use safer wording from `wiki/prd.md`, such as:

- 观察区
- 压力区
- 风险区
- 无优势区
- 计划参考
- 风险提醒
- 复盘参考
- 当前状态
- 状态依据
- 观察点
- 计划偏离

Any AI insight, zone analysis, trade plan, risk card, or review output must include an appropriate disclaimer:

> 仅供研究和复盘参考，不构成投资建议。

## AI provider rules

- AI features must be optional and provider-based.
- Do not call external AI providers unless explicitly requested.
- Keep a local/template fallback path when AI interpretation is involved.
- Do not send secrets, API keys, cookies, brokerage credentials, or unnecessary personal data to AI providers.
- Validate structured AI output before rendering it.
- AI output must focus on summary, reasons, risks, watch points, plan comparison, and review notes.
- AI output must not provide direct trading instructions.

## Persistence rules

- Do not add SQLite or persistence logic unless the task requires it.
- Inspect existing schema and migrations before changing persistence.
- Use migrations for schema changes.
- Do not perform destructive data operations unless explicitly requested.
- Keep repository APIs separate from UI components.

## Verification

Before running commands, inspect the existing package manager, lockfile, and `package.json` scripts.

After non-trivial changes, run available checks when practical:

- typecheck
- lint
- tests
- build

Do not claim a check passed unless it was actually run.

If a check cannot be run, say why.

## Final response format

Keep the final response concise.

Include:

- changed files
- key decisions
- verification results
- any known limitations or follow-up risks

Use Chinese for explanations unless code identifiers or technical names are clearer in English.