# 项目文档索引

从[项目入口](../README.md)进入；按任务读取下列资料。早期需求、设计示例和 Provider 调研均有适用状态提示，不作为当前功能完成清单。

## 主题导航

| 分类 | 文档 | 用途与状态 |
| --- | --- | --- |
| 产品 | [A Share Agent PRD](product/a-share-agent-v1.md) | 详细产品需求、25 项决策、UI 交互、状态及验收矩阵 |
| 产品 | [AI 选股 PRD](product/ai-stock-selection-prd.md) | v0.3 简洁版：现有数据 → AI 分析 → 候选列表；真实模型/原生验收待完成，专业策略/回测/前向评估留待后续 |
| 产品 | [内置模型](product/local-ai.md) | 本地模型下载、任务路由和真机验收 |
| 参考 | [A 股选股策略研究](reference/a-share-stock-selection-strategies.md) | v0.2 三类策略修订、六项新增研究队列及 PIT/AI 评价；旧参数仅作对照，未回测 |
| 产品 | [V1 产品需求](product/prd-v1.md) | MVP 需求基线、原始里程碑与规划 |
| 开发 | [iPhone 原生看板与主屏幕小组件](development/ios-watchboard.md) | Xcode 工程、前台 3 秒轮询、小组件安装、共享缓存与验收 |
| 产品 | [iPhone 看板交互 Demo](../ios/index.html) · [三屏预览](../ios/preview.png) · [小组件预览](../ios/widget-preview.png) | 单击自选股票查看行情和信息汇总。新闻、公告及研报共用桌面端同款四源选择器，默认新浪财经，选择保存在本机。行情在前台按 3 秒间隔回放示例，后台暂停。工具栏可预览小、中两种主屏幕小组件，展示快照时间并从个股进入看板详情。原生小组件刷新由系统调度，见 [WidgetKit 刷新规则](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date)。 |
| 产品 | [V1 UI 原型规格](product/ui-prototype-v1.md) | 看板、卡片、菜单与视觉设计基线 |
| 产品 | [应用名称与标识](product/app-brand.md) | 中英文名称与标语、Logo、系统图标、菜单栏模板与资源生成方式 |
| 架构 | [行情 Provider](architecture/market-data-providers.md) | 数据源隔离、切换、归一化、缓存与 stale；§1.1 优先于旧配置示例 |
| 架构 | [外部数据服务](architecture/external-data-service.md) | 冻结范围、数据来源、只读契约、资源预算与验收记录 |
| 用户 | [配置外部数据服务](user/external-data-service.md) | 监听地址、令牌权限、连接诊断和 ZIP 导出 |
| 参考 | [AI 接入开发包](reference/external-data-kit/README.md) | Provider manifest、生成的契约、示例与验收 |
| 架构 | [macOS Widget](architecture/macos-widget.md) | App Group、快照、深链接与原生构建 |
| 参考 | [新浪接口](reference/sina-http-market-api.md) | 接口调研、解析和市场/资讯扩展参考；历史验证 |
| 参考 | [腾讯接口](reference/tencent-http-market-api.md) | 接口调研、字段及示例；历史验证 |
| 参考 | [东方财富与同花顺网页行情](reference/china-web-market-api.md) | 报价、分时、日 K、字段与验证边界 |
| 参考 | [技术分析契约](reference/technical-analysis.md) | 版本化规则、指纹、收盘确认、提醒与复盘 |
| 用户 | [个股财务](user/stock-financials.md) | 东方财富报表、跨年趋势与 AI 解读 |
| 用户 | [数据与隐私说明](user/privacy.md) | 数据如何存储、何时发送及关闭入口 |
| 发布 | [开源首发检查](operations/open-source-release.md) | 审计范围、第三方权利与源码首发 |
| 发布 | [桌面自动发布](operations/desktop-release.md) | 本地版本同步与 deploy 脚本、Tag/main 门禁、平台产物与 GitHub Releases |
| 开发 | [开发指南](development/getting-started.md) | 环境、启动、检查、版本与构建命令 |
| 参考 | [选股观察协议与封存](reference/selection-observation-protocol.md) | 后续版本储备，简洁版不开放入口；保留底层与备份兼容，不等于收益或 AI 评价完成 |
| 参考 | [选股财务输入与诊断](reference/selection-financial-data-contract.md) | PIT 财务 Provider 契约、只读校验和公式金样本；未接真实源、不放行专业评分 |
| 参考 | [个人微信通信](reference/weixin-channel.md) | 扫码绑定、价格/技术微信通知、灵活任务与运行级结果发送、凭据及去重边界 |
| 参考 | [研究用量记录](reference/research-usage-accounting.md) | 主研究步骤 Token 记录、批次重试累计与缺失边界；实际金额仍未知 |
| 开发 | [AI 选股开发准备](development/ai-stock-selection-readiness.md) | 源码接入映射、数据与工作台差距、开发切片；不代表功能已实现 |
| 开发 | [Tauri 原生 Smoke](development/tauri-native-smoke.md) | 隔离选股产物、真实验收记录与发布前系统检查 |
| 开发 | [文档维护与迁移记录](development/documentation-maintenance.md) | 旧新路径映射、差异、核对范围与未解决项 |

## 权威来源与读取顺序

产品范围查 PRD，UI 行为查 UI 规格，行情架构查 Provider 规范；冲突优先级沿用 [AGENTS.md](../AGENTS.md)。专题覆盖的契约优先查专题，不从旧建议模型推导当前实现。实现与预期不符时记录差异，不通过改文档掩盖问题。

| 核对对象 | 实现或配置入口 |
| --- | --- |
| 命令、依赖、包管理器 | [package.json](../package.json) |
| Tag 发布检查与构建 | [release.yml](../.github/workflows/release.yml) |
| 版本主来源 | [version.properties](../version.properties)、[同步脚本](../scripts/sync-version.js) |
| 桌面构建目标与深链接注册 | [tauri.conf.json](../src-tauri/tauri.conf.json) |
| 领域字段与行情源协调 | [domain.ts](../src/types/domain.ts)、[MarketDataService.ts](../src/services/market/MarketDataService.ts) |
| 模型供应商、配置与钥匙串 | [models.rs](../src-tauri/src/models.rs)、[ModelProviderService.ts](../src/services/analysis/ModelProviderService.ts)；使用说明见 [模型设置](product/a-share-agent-v1.md#92-模型设置) |
| 研究组件下载、校验与更新 | [research_runtime.rs](../src-tauri/src/research_runtime.rs)、[ResearchRuntimeService.ts](../src/services/analysis/ResearchRuntimeService.ts)；使用说明见 [DSH 专用环境](product/a-share-agent-v1.md#91-dsh-专用环境) |
| Widget 构建与系统要求 | [project.yml](../src-tauri/macos/project.yml)、[构建脚本](../scripts/build-macos-widget.sh) |
| UI 原型 | [原型页面](../prototypes/ui/index.html)；设计参考，不等于当前应用 |

## 文档维护

涉及文档影响时读取[文档规范](../.agent-guides/documentation/GUIDE.md)，仅按需使用模板。本次不创建空分类，不将仍作为需求基线的旧稿冒充当前实现；未来被正式替代的文档进入 `archive/`，注明原因和替代入口。
