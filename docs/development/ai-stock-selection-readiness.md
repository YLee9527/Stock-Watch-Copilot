# AI 选股开发准备：代码核对与接入差距

核对日期：2026-11-14。范围：当前分支的代码、契约和测试入口；未调用真实行情、模型或金融数据服务，未重新验证交易所规则、数据许可或策略有效性。

本文补充实现映射，不替代 [AI 选股 PRD](../product/ai-stock-selection-prd.md)、[策略研究](../reference/a-share-stock-selection-strategies.md)和 [Agent PRD](../product/a-share-agent-v1.md)。§1–4 保留开发前核对与接入建议；后续实际实现和变化以 §5 为准，不能将旧差距当成当前完成状态。

## 1. 整体实现与可复用边界

项目为 React 19 / TypeScript + Tauri 2 / Rust，业务数据使用 SQLite。主窗口以看板、研究工作台和市场中心组合；另有设置、浮窗、交易记录及 Widget 入口。现有持仓与交易记录不意味着提供券商交易执行能力；选股不扩大这部分范围。

| 领域 | 实现入口 | 对选股的意义 |
| --- | --- | --- |
| 主窗口与市场入口 | [App.tsx](../../src/App.tsx)、[main.tsx](../../src/main.tsx)、[MarketCenterWindow.tsx](../../src/MarketCenterWindow.tsx) | 市场中心支持嵌入主窗口，也保留 `#/market` 入口；当前内容是远端浏览与快照筛选，尚无 AI 选股视图 |
| 看板行情 | [MarketDataService.ts](../../src/services/market/MarketDataService.ts)、[Provider 接口](../../src/services/market/MarketDataProvider.ts) | 集中选择源、回退和 stale 处理；不能假定市场中心已经共用该链路 |
| 全市场数据 | [StorageService.ts](../../src/services/storage/StorageService.ts)、[market_intelligence.rs](../../src-tauri/src/market_intelligence.rs) | 新浪分页、证券身份映射、行情/成员 generation、完整快照提升、筛选和加入看板 |
| 领域类型 | [domain.ts](../../src/types/domain.ts) | `MarketScreenRow` / `MarketMetricValue` / `MarketSnapshotQuery` 可作为输入适配基础；没有选股运行与候选领域实体 |
| 技术计算 | [TechnicalAnalysisEngine.ts](../../src/services/technical/TechnicalAnalysisEngine.ts)、[CompletedBarResolver.ts](../../src/services/technical/CompletedBarResolver.ts) | 已有个股指标及已结束 K 线判定基础；不是全市场历史数据库或批量策略引擎 |
| AI 路径 | [AiAnalysisService.ts](../../src/services/analysis/AiAnalysisService.ts)、[TechnicalAiCopilotService.ts](../../src/services/technical/TechnicalAiCopilotService.ts)、[research/mod.rs](../../src-tauri/src/research/mod.rs) | 既有个股分析、技术 AI 和 DSH 工作台是不同路径；选股按 PRD 复用 DSH，不直接套用旧个股请求模型 |
| DSH 执行 | [runtime.rs](../../src-tauri/src/research/runtime.rs)、[research_runtime.rs](../../src-tauri/src/research_runtime.rs)、[research_plugins](../../src-tauri/src/research_plugins/mod.rs) | 已有安装校验、执行互斥、能力授权、超时、取消与使用记录；当前研究执行要求 DeepSeek 官方端点，不能从通用模型设置推断支持任意供应商 |
| 持久化与备份 | [storage.rs](../../src-tauri/src/storage.rs)、[research/schema.sql](../../src-tauri/src/research/schema.sql) | 已有研究任务、运行和事件表；选股 schema、迁移、保留与删除策略需另设计 |

## 2. 关键源码发现

### 2.1 市场中心的数据源是独立边界

`StorageService.loadMarketPage / refreshMarketSnapshot / loadMarketUniverse` 等调用当前显式传 `providerId: "sina"`。不能把看板设置里的新浪/腾讯切换视为全市场源切换，也不能只改这个字符串就认为已支持第二个全市场源。

建议新增全市场数据能力接口，将供应商选择集中到服务层，再给选股提供归一化快照读取。沿用 [Provider 架构](../architecture/market-data-providers.md)原则，但区分“逐股行情能力”和“证券池、全市场历史及财务能力”。

### 2.2 完整 generation 尚不等于合格的收盘研究快照

`perform_snapshot_refresh` 按代码顺序拉取分页，检查刷新前后总数、唯一证券数与重复证券；`promote_market_generations` 在事务中提升行情和成员 generation。`query_market_snapshot` 只读取 complete 且 active/superseded 的配对版本，排序同值以 instrumentId 打破并列，可继续使用旧版本查询。

这些机制解决分页完整性和查询稳定性，没有证明逐行行情属于同一有效交易日或已收盘；逐页采集也不是远端原子时间快照。现有范围筛选不自动执行选股风险门禁。新增选股预检应分别记录完整性、交易日、截止时点、字段覆盖和风险状态，不能复用一个 `complete` 标志代替全部检查。

### 2.3 研究任务当前依赖看板卡片

`research_create` 要求 card 与市场/代码匹配现有 `stock_cards`；`ResearchWorkspace` 接收 cards，`ResearchTarget` 没有 selectionRunId 或冻结快照引用。`research/context.rs` 从最新 quote_cache 生成上下文，未读取选股冻结输入。

因此，“未加入看板的候选直接进入研究”与“保留原始选股上下文”都不能直接完成。建议增加显式证券研究目标及可选 selection 引用，公开候选不依赖卡片；私有计划/持仓仍必须有卡片及授权。继续兼容现有卡片任务、计划及删卡处理，不为 AI 核查偷偷新增看板卡片，也不把最新行情冒充原始选股输入。

### 2.4 去重语义需要单独落地

当前 `add_market_stock_to_lane` 只在同一栏内拒绝重复证券；测试 `watchlist_rejects_duplicates_only_within_the_same_lane` 明确允许跨栏重复。AI 选股 PRD 要求重复股票定位已有卡片，这是新行为，不能直接声称已有接口满足。

建议只在选股加入流程先按 instrumentId 查找全看板；有多个既有卡片时让用户选择定位目标。不要顺带改变其他入口的跨栏规则，已有计划、持仓和置顶不可被覆盖。

### 2.5 数据与运行记录仍有缺口

- 当前市场行含行情、金额、换手、市值、带状态及口径的 PE/PB；没有专业策略需要的完整财务、分红、上市日、历史风险与权益事件契约。名称或代码推断不能替代权威风险字段。
- 行业/概念节点与成员 generation 可复用，但不是具备历史有效区间的行业数据库。
- 前端交易日历文件当前声明覆盖 2026 年；正式选股仍需核对沪深北覆盖与截止时间规则，不能越界推算。
- DSH 已有共享运行时互斥与单子进程管理；候选批次必须加入统一调度约束，不能为提速独立并发启动并覆盖运行时配置。
- `BACKUP_TABLES` 当前不含研究任务/运行及市场 generation；SQLite 落盘不等于纳入用户备份。选股历史、冻结输入与证据如何备份、删除和保留引用，需显式确定。

## 3. 建议开发切片

遵循 PRD 的 M0→M1→M2→M3，不重新定义策略参数。

| 切片 | 建议代码边界 | 可验收交付 |
| --- | --- | --- |
| 数据预检 | 全市场 Provider 能力、字段字典、交易日与风险覆盖服务 | 固定样本报告；数据不足明确阻断或仅允许预览；记录供应商实测和许可结论 |
| 确定性内核 | 新增 `src-tauri/src/selection/`；前端只消费归一化结果 | 请求/策略版本、冻结输入、运行/候选/淘汰原因落盘；同输入顺序一致；零匹配是正常完成 |
| 市场中心 UI | 在现有市场中心增加选股内容，独立前端 SelectionService | 条件草案确认、就绪状态、结果与历史；自然语言不直接执行；不具备依赖的专业模板锁定 |
| DSH 核查 | 在现有执行与授权体系内增加选股任务类型/适配层 | 仅预算内候选；逐只结构化核查；模型失败保留规则结果；支持取消、重试与中断状态 |
| 工作台与看板 | 显式 selection 引用、证券目标与选股专用去重 | 未入看板也能公开研究；新研究保存原始引用；加入不覆盖个人数据 |
| 专业策略及验证 | 独立数据适配、公式版本和 PIT 样本 | 逐模板放行；完整历史及验证前不声明策略有效 |

冻结输入需有独立生命周期；不能仅保存可能被未来清理的 generation ID。新选股表、备份、恢复和引用删除策略应同节点设计。大型迁移与行为改动分别验证并本地提交。

v0.2 开发门禁以 PRD §3.1/§8 为准：先完成覆盖漏斗、风险项目有效期、论点证据契约和收盘/晚间/盘中时点隔离；AI 评估另有模型未来知识污染门禁。新增实体须覆盖条件来源、可比池、逐项风险、证据转载链、变化归因、批次用量及缓存失效。先修订三套既有策略，再按六项新增队列逐个研究；旧参数仅保留实验对照，不作为修订版放行配置。

工作台需支持未入看板的公开证券目标及选股冻结引用；选股专用加入流程按全看板查询，多卡片时选择定位，保留其他入口跨栏规则。共享 DSH 的调度、批次预算和单只恢复应一起设计，不能独立并发启动第二套运行内核。

## 4. 验证入口与待决事项

已有可复用测试：`market_intelligence.rs` 的原子提升、稳定排序、身份映射、中断恢复和去重测试；[e2e/ui.spec.ts](../../e2e/ui.spec.ts) / [marketFixture.ts](../../e2e/marketFixture.ts) 的快照筛选及加入看板 fixture。它们不是选股验收证据。

首批新增验证应聚焦：混合交易日拒绝、关键风险未知、缺失/负数/过期区分、冻结输入重放、AI 部分失败与预算、取消后不再派发、无卡片研究和跨栏重复定位。之后按 [SEL 验收矩阵](../product/ai-stock-selection-prd.md#8-验收矩阵)补齐原生及真实服务验收。

开工前需确认的数据源/许可、策略放行范围、数据保留和真实 DSH 验收见 [PRD 待决事项](../product/ai-stock-selection-prd.md#9-开发前待决事项)。本轮没有替用户选择付费服务或连接外部账号；交易规则与供应商条款须在接入时重新核实。

前轮源码调研验证：`cargo test --offline --manifest-path src-tauri/Cargo.toml market_intelligence::tests -- --nocapture`，11 项通过；当轮文档本地链接目标存在性与 `git diff --check` 通过。本轮仅同步 v0.2 需求及文档，不重跑应用测试；文档检查以本轮交付说明为准。未安装前端依赖或运行前端构建。上述结果不代表应用实机、真实模型或策略回测通过。

## 5. 开发进度与验证

### 节点 1：选股内核与独立历史

- 已实现 [selection](../../src-tauri/src/selection/mod.rs)：归一化全市场 Provider 边界、10 项模板目录（9 项锁定）、已确认条件执行、确定性行业内排序及身份打破并列、缺失/负数区分、六项风险检查有效期、正式与预览分离、可对账漏斗及行业/市场/规模缺数分布。
- 新浪适配只读取重新校验完整性/计数/哈希的完整 generation，冻结实际输入。源未提供的身份/风险/交易日、许可及收盘校验均保持未知；未知范围只可明确预览，已知不合范围或风险排除对象不进入预览候选。
- `selection_runs` 保存请求、冻结输入、结果和完整性哈希；重复请求键复用已提交运行，不同请求复用键报错。可读取、命名、删除，当前最多 100 次/256 MiB，超过限制须手动清理；无静默裁剪。
- 完整备份升级 v2，包含选股运行及输入/结果校验；v1 仍可导入，选股历史恢复为空，导入确认文案明确提示并沿用原有恢复备份。新增研究引用后的保护尚待后续节点。
- 验证：`cargo test --offline --manifest-path src-tauri/Cargo.toml --lib`：123 项通过、1 项既有忽略；覆盖选股重放、缺失、风险失效、非法条件、预览门禁、重复点击、篡改、generation 损坏、v2 备份往返及 v1 兼容。`pnpm typecheck` 通过。
- 下一节点：市场中心界面、条件草案及配置持久化、历史比较与看板/研究衔接；随后接入预算化 DSH 核查和真实数据/策略验证。当前不声明 SEL 全部通过，也不声明功能开发完成。

### 节点 2：市场中心条件与历史界面

- 已接入 [SelectionWorkspace](../../src/components/selection/SelectionWorkspace.tsx) 与类型化 SelectionService：源/模板就绪状态、范围及数值确认、已知不合范围排除、明确预览、正式候选分组、缺数漏斗、逐项风险与四项详情、50 条分页、运行命名/删除/重开、两次冻结来源值对比。
- `selection_configs` 保存数据源及条件，确认状态永不持久化为已确认；新快照/源/条件变化取消确认。v2 完整备份覆盖默认配置，v1 恢复为空。界面复用主题、下拉及语义行情颜色；窄窗详情抽屉可键盘访问，关闭后焦点回股票按钮。
- 验证：前端 57 文件/221 项单测通过，`pnpm build` 通过；新增选股 Playwright 3 项通过，覆盖确认、预览语义、详情、历史/配置恢复、二次删除、浅色窄窗与焦点返回，并检查深浅主题截图。Rust 全量 124 项通过/1 既有忽略；配置加入备份后的往返测试另行通过。
- 修正 Vitest 误收集 Node 发布测试：发布测试仍由 `pnpm test:release` 执行，16 项通过，未删除任何测试。
- 用户已指定复用卡片详情的公司资讯/公告/研报列表；下一节点优先复用 [SinaCompanyInformationService](../../src/services/information/SinaCompanyInformationService.ts)，将列表保留为有抓取状态和发布时点的线索，再接工作台及有预算的 DSH 核查。结构化财务及历史风险覆盖仍未核实，不以列表取代专业策略输入。

### 节点 3：复用卡片公司列表与线索存档

- 看板详情和选股候选共享同一个 SinaCompanyInformationService 实例，沿用三类列表解析、15 分钟缓存与失败回退；只在用户选择获取/刷新时联网，不抓取全市场公司资料。
- 新增 [company_leads.rs](../../src-tauri/src/selection/company_leads.rs) 与 [CompanyLeads](../../src/components/selection/CompanyLeads.tsx)：核对证券身份、分类、来源 URL/状态、列表大小及抓取时点；相同链接去重但不宣称不同链接来源独立。全部保留为未核查线索，研报观点不作为原始事实。
- 发布时间按北京时间与原截止时间比较；同日只有日期不推算成盘前，后续资料不回填原运行。名单获取不改变规则结果、风险或 `notReviewed` 状态。
- `selection_company_leads` 独立存档，最多 1000 份/128 MiB、单份 128 KiB；内容去重复用，v2 备份校验关联及派生时点，v1 恢复为空；删除父运行时事务内删除其线索。
- 验证：Rust 126 项通过/1 既有忽略，覆盖时点、身份、非法链接、重复存档及包含线索的备份往返；前端 221 项通过，构建通过；选股 Playwright 4 项通过，新增三类列表获取/展示/重开和刷新失败保留缓存场景。
- 真实接口只读试验：使用同一服务及解析器读取一个沪市样本，三类源各成功解析 10 条。该试验不使用模型、不涉及私人数据，不代表全市场覆盖、原文证据或专业财务数据已验收。DSH 核查与工作台/看板衔接仍需继续开发。

### 节点 4：看板去重、加入与定位

- 新增 [watchboard.rs](../../src-tauri/src/selection/watchboard.rs) 与 [SelectionBoardAction](../../src/components/selection/SelectionBoardAction.tsx)。按冻结候选验证证券身份并查找全看板，包括没有 instrumentId 的旧卡片；重复时只返回定位目标，有多个时必须选择，不新增重复卡片或改写私有字段。
- 未重复时选择已有分类栏加入，沿用既有卡片创建事件；恢复的冻结运行可补回最小证券身份记录，但上市状态保持未知。已知排除或不满足预览资格的对象不能经此入口加入。
- 定位命令验证卡片存在，回到主看板、清空搜索并滚动/聚焦对应卡片。原有手动跨栏重复规则保留。
- 验证：Rust 定向测试通过，覆盖旧卡片/跨栏查重、计划价与置顶原值保留、手动跨栏能力保持；选股 Playwright 5 项通过，新增加入一次后仅定位的流程；前端构建通过。原生窗口切换仍待实机验收，研究工作台转交与 DSH 核查尚待完成。

### 节点 5：无卡片公开研究草案与引用保护

- 新增 [handoff.rs](../../src-tauri/src/selection/handoff.rs)。用户输入问题和选择研究能力后创建不含卡片/私有范围的工作台草案；保存不创建研究运行、不调用模型。股票身份从已存运行核对，不信任传入的名称或私人字段。
- 任务保存所选证券的原始行情、规则、来源版本、风险、截止时间及已存公司线索，执行器直接读取该独立上下文，不以最新 quote_cache 替换。工作台事件打开任务并预填问题；实际发送沿用现有 DSH 运行时、权限及记录。公开候选任务当前不提供定时设置。
- 删除原选股历史前展示研究引用数量，确认数量不一致时拒绝删除；确认后断开原链接并保留任务独立上下文。引用可用性同时核对 runId 和输入哈希，恢复不匹配时不把同 ID 当成相同历史。
- 验证：Rust 全量 129 项通过/1 既有忽略，另有定向任务列表/删除引用测试通过；覆盖无卡片/无私有字段/无隐式队列、最新行情不替换原输入、工作进程读取冻结上下文及引用保护。前端 221 项通过，选股 Playwright 6 项通过，构建通过。
- 尚未验收真实模型调用和原生窗口跳转；既有工作台任务/报告未纳入 v2 手工备份，此范围须在预算化核查节点补齐，不能声称全部数据恢复完成。后续仍需自然语言草案、批次 AI、专业策略数据与验证设施。

### 节点 6：研究数据备份与恢复时禁止自动重发

- 新增 [research/backup.rs](../../src-tauri/src/research/backup.rs)，当前备份 v3 包含任务、运行/报告、工具事件及移除卡片档案；验证证券/任务/运行/事件关联、公开选股范围、JSON、调度形状、唯一在途请求和记录上限。
- v1/v2 仍可导入，未包含的研究数据恢复为空；v1 选股部分为空，早期 v2 缺配置/线索也可恢复。导入确认展示研究任务/运行数及数据清空、暂停和中断语义。
- 导入先取得共享运行锁，再取得数据库锁；已有研究或组件操作未结束时拒绝导入。事务内暂停全部计划并清空 next_due，将 queued/running 标 interrupted，保留完成报告和未确认工具状态。输入哈希不匹配的选股引用断开，不自动补跑或重发。
- 验证：Rust 备份相关 4 项通过，扩展往返样本覆盖公开任务上下文、移除档案、报告、在途请求、计划暂停、错误引用/私有范围拒绝、早期 v2/v1 兼容及失败回滚；存储/i18n 前端 12 项通过、类型检查通过。真实模型调用、原生进程中的恢复及大规模历史恢复仍未验收。

### 节点 7：自然语言条件草案与原文追溯

- 新增 [drafts.rs](../../src-tauri/src/selection/drafts.rs) 和 [NaturalConditionDraft](../../src/components/selection/NaturalConditionDraft.tsx)。独立确认后启动共享 DSH 草案任务，不读取看板/私人资料，禁用联网和所有扩展，最长 120 秒、不自动重试；取消检查只关联本草案状态，不调用全局终止来误伤其他研究。
- 强类型只接受八个行情字段、明确单位、范围/定义及逐段原文引用；检查字段重复、边界、单位、原文覆盖、索引和不支持条件被错误执行。模糊要求保留澄清，财务/历史语义不能换成即时涨跌。原文覆盖和关键词检查不是完整语义证明，用户必须逐项审核。
- 审核后仅应用已支持条件，不自动运行，并重置筛选确认。原文、模型、定义版本、支持/不支持/澄清段落嵌入选股请求，后续用户修改与原始映射分开；旧请求没有草案字段时保留原序列化和哈希形状。
- 草案历史持久化，最多 1000 份、单份完成载荷 160 KiB，展示最近 30 份，可查看/删除终态。版本 v4 备份覆盖草案，兼容 v1–v3；恢复时在途草案标中断，删除独立历史不破坏已应用运行里的副本。实际 token/费用未知，应用任务数量和超时不代表供应商内部调用次数或货币上限。
- 验证：Rust 全量 133 项通过/1 既有忽略，之后草案溯源定向 5 项通过；前端 58 文件/222 项通过、构建通过；选股 Playwright 7 项通过，新增模型确认/原文保留/不支持财务条件/单位换算/应用不运行场景。备份样本覆盖 v4 草案、在途恢复及 v3 缺表仍保留运行内副本。真实 DSH 生成、取消与费用观测仍待联调；批次核查及专业策略尚未完成。
