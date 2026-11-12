# 文档维护与迁移记录

## 维护入口

涉及文档影响时读取[项目文档规范](../../.agent-guides/documentation/GUIDE.md)，按任务选择[文档索引](../README.md)中的资料。需求与当前实现冲突时保留原意、记录证据和待确认项，不修改功能代码来消除差异。

## 2026-11-12 路径迁移

迁移保留原正文和元数据，只在标题后补充适用状态说明。旧路径不再维护；项目内引用同步到下列唯一入口。

| 旧路径 | 新入口 |
| --- | --- |
| `wiki/PRD_V1.md` | [product/prd-v1.md](../product/prd-v1.md) |
| `wiki/UI_Prototype_Spec_V1.md` | [product/ui-prototype-v1.md](../product/ui-prototype-v1.md) |
| `wiki/API_Source_Integration_Spec.md` | [architecture/market-data-providers.md](../architecture/market-data-providers.md) |
| `wiki/Sina_HTTP_Market_API.md` | [reference/sina-http-market-api.md](../reference/sina-http-market-api.md) |
| `wiki/Tencent_HTTP_Market_API.md` | [reference/tencent-http-market-api.md](../reference/tencent-http-market-api.md) |
| `wiki/Technical_Analysis_Spec.md` | [reference/technical-analysis.md](../reference/technical-analysis.md) |
| `wiki/MacOS_Widget_V1.md` | [architecture/macos-widget.md](../architecture/macos-widget.md) |
| `wiki/TAURI_NATIVE_SMOKE.md` | [development/tauri-native-smoke.md](../development/tauri-native-smoke.md) |

AGENTS.md 原先引用不存在的 `wiki/Stock Watch Copilot API Source Integration Spec.md`；已改为实际 API 集成规范的新入口。

## 差异与核对范围

以下为 2026-11-12 的静态源码核对，不代表运行验证或外部 API 可用性验证。

| 旧说法或差异 | 核对依据 | 当前入口与处理状态 |
| --- | --- | --- |
| Agent 中 API 集成规范路径不存在 | 迁移前实际文件为 `API_Source_Integration_Spec.md` | 已修复，见[行情 Provider 架构](../architecture/market-data-providers.md) |
| API 集成规范旧示例使用 `activeProviderId` | `src/types/domain.ts`、`src/services/market/MarketDataService.ts` 分别使用 `quoteProviderId` 和 `chartProviderId` | 原文 §1.1 已声明优先；保留旧示例，增加顶部适用提示 |
| PRD 目标平台 macOS 14+，主应用构建最低版本为 11.0 | `src-tauri/tauri.conf.json`；Widget 文档单独要求 macOS 14 | [Widget 架构](../architecture/macos-widget.md)解释构建目标；macOS 11–13 的产品支持范围仍待实机确认，未改写 PRD |
| 早期 PRD 的里程碑、规划、模型及 UI 原型建议可能被误当成当前完整实现 | 文档原始状态为 MVP 需求稿；当前已有技术分析、提醒、Widget 专题 | 保留为需求与设计基线；具体契约查专题及源码，不宣称全部需求已交付 |
| Provider 调研包含历史“已验证”和可用性结论 | 原文保留调研日期、样例日期；本轮未请求远端接口 | 在顶部明确历史验证范围；接入前需重新验证 |
| `tauri:build:appstore` 名称可能被理解为 App Store 上架 | `package.json` 实际调用 Widget 构建与本机安装脚本；Widget 文档仍要求分发前调整 App Group | [开发指南](getting-started.md)明确命令作用；未进行商店分发验证 |

检查范围：全部项目 Markdown 本地链接与锚点、迁移正文完整性、旧路径引用、项目清单中的命令。外部网页不做可用性检查，代码示例不执行，原生验收仍需按[Smoke 指南](tauri-native-smoke.md)执行。
