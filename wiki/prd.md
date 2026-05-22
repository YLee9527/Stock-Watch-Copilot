# Stock Watch Copilot 产品文档 v2.1

> v2.1 修订重点：产品不再使用 AKShare 作为 API 数据源；第一版真实行情统一基于新浪财经页面可用接口文档，并封装为 SinaFinanceProvider。

> 基于现有 UI 原型重新设计  
> 产品暂定名：**Stock Watch Copilot / AI 盯盘驾驶舱**  
> 产品类型：桌面端股票盯盘工具  
> 技术方向：Tauri + React + SQLite + SinaFinanceProvider + 可扩展 Provider + 多 AI Provider  
> 核心定位：不是荐股工具，而是帮助用户看懂盘面、盯住异动、执行交易计划、持续复盘成长的 AI 盯盘驾驶舱。

---

# 1. 产品重新定义

## 1.1 产品一句话

**Stock Watch Copilot 是一个面向主动盯盘用户的 AI 股票驾驶舱，通过实时状态灯、异动卡片、交易计划对照、AI 区间观察和盘后复盘，帮助用户降低盯盘噪音、减少情绪交易、提高交易纪律。**

## 1.2 设计驱动后的产品变化

已有 UI 原型明确了产品不应该走传统行情终端路线，而应该走 **驾驶舱式决策辅助工具** 路线。

因此产品文档从原来的“功能模块罗列”调整为：

```text
页面即产品能力
组件即业务对象
卡片即决策单元
时间轴即复盘资产
AI 解读即解释层
SQLite 即个人记忆层
```

## 1.3 产品不做什么

本产品不做：

```text
自动荐股
确定性买卖建议
涨跌预测承诺
自动下单
收益承诺
证券投顾替代品
高频交易工具
```

产品所有表达必须避免：

```text
建议买入
建议卖出
精准买点
稳赚
必涨
牛股
抄底
满仓
```

统一使用更安全、更产品化的表达：

```text
观察区
压力区
风险区
无优势区
计划参考
行情解读
风险提醒
复盘参考
不构成投资建议
```

---

# 2. 核心用户与使用场景

## 2.1 核心用户

### 用户 A：短线 / 波段盯盘用户

特征：

```text
每天看盘
有较多自选股
关注题材和板块联动
容易错过盘中异动
需要快速判断股票是否值得继续盯
```

核心诉求：

```text
今天看什么
哪只股票正在动
是真强还是冲高回落
有没有追高风险
```

### 用户 B：持仓管理用户

特征：

```text
已经持有股票
关心浮盈浮亏
容易不止损或不止盈
想减少情绪化操作
```

核心诉求：

```text
我的持仓有没有风险
是否接近止损
盈利是否大幅回撤
走势是否偏离原计划
```

### 用户 C：复盘成长用户

特征：

```text
希望记录交易理由
希望知道自己哪里做错
希望找到适合自己的交易模式
```

核心诉求：

```text
今天发生了什么
哪些提醒有效
哪些操作偏离计划
我最近常犯什么错
```

### 用户 D：高级开发者 / 数据源自定义用户

特征：

```text
希望可配置数据源
希望使用新浪财经页面可用接口 / 自定义 API / 未来授权数据源
希望接入 OpenAI / Anthropic / Codex CLI / Claude Code CLI
希望本地优先，可控可扩展
```

核心诉求：

```text
数据源可替换
AI Provider 可替换
本地数据可控
未来方便扩展
```

---

# 3. 产品核心闭环

Stock Watch Copilot 的主闭环不是“看行情”，而是：

```text
添加自选股
→ 实时盯盘
→ 发现异动
→ 生成异动卡片
→ 对照交易计划
→ 给出风险和观察点
→ 记录到时间轴
→ 收盘复盘
→ 用户反馈
→ 系统逐渐个性化
```

对应 UI 中的核心闭环：

```text
Dashboard 首页驾驶舱
→ Watchlist 自选股分组
→ Stock Detail 单股详情
→ AI Zone Analysis 区间观察
→ Holdings & Trade Plans 持仓计划
→ Review Timeline 复盘时间轴
→ Learning Profile 个性化学习
```

---

# 4. 信息架构

## 4.1 一级页面

已有 UI 原型锁定 7 个核心页面：

```text
1. Dashboard 首页驾驶舱
2. Watchlist 自选股
3. Stock Detail 单股详情
4. AI Zone Analysis AI 区间观察
5. Holdings & Trade Plans 持仓与交易计划
6. Review Timeline 复盘时间轴
7. Settings 设置
```

## 4.2 全局布局

桌面端采用三栏驾驶舱布局：

```text
Sidebar 左侧导航
TopBar 顶部状态栏
Main Content 主内容区
Insight Panel 右侧 AI 洞察面板
```

结构：

```text
┌──────────────────────────────────────────────────────────────┐
│ Top Bar: 市场状态 / 数据源 / 搜索 / 刷新 / AI Provider         │
├──────────────┬──────────────────────────────┬────────────────┤
│ Sidebar      │ Main Content                 │ Insight Panel  │
│              │                              │                │
│ Dashboard    │ 当前页面主内容               │ AI 解读         │
│ Watchlist    │                              │ 事件详情       │
│ Holdings     │                              │ 股票摘要       │
│ Review       │                              │ 风险提示       │
│ Settings     │                              │                │
└──────────────┴──────────────────────────────┴────────────────┘
```

## 4.3 页面优先级

MVP 必须完成：

```text
Dashboard
Watchlist
Stock Detail
Holdings
Settings
```

MVP 增强完成：

```text
AI Zone Analysis
Review Timeline
Insight Panel 完整交互
```

后续版本扩展：

```text
Market Radar 市场雷达
Learning Profile 我的交易画像
Rule Center 规则中心
Data Source Lab 数据源实验室
```

---

# 5. 全局产品原则

## 5.1 页面原则

```text
首页给结论
列表给状态
详情给依据
区间给计划参考
持仓给风险
时间轴给复盘
设置给控制权
```

## 5.2 信息层级原则

每个页面都要遵循：

```text
第一层：状态
第二层：原因
第三层：数据依据
第四层：用户可执行动作
第五层：历史记录
```

## 5.3 AI 使用原则

AI 不是实时每秒调用，而是：

```text
用户手动点击时调用
重要事件触发后可选调用
盘后复盘时调用
区间观察时调用
交易画像总结时调用
```

AI 的职责：

```text
解释行情现象
总结风险
生成观察点
整理复盘
个性化提醒
```

AI 不负责：

```text
凭空给买卖点
承诺收益
替用户下结论交易
```

---

# 6. Dashboard 首页驾驶舱

## 6.1 页面定位

Dashboard 是用户打开软件后的第一屏，目标是让用户在 10 秒内知道：

```text
今天市场状态如何
当前主线是什么
哪些股票正在异动
我的持仓是否有风险
今天应该重点盯什么
```

## 6.2 页面模块

Dashboard 包含 5 个核心模块：

```text
1. Market Temperature 市场温度
2. Active Themes 今日主线
3. Active Events 正在异动
4. Holding Risks 持仓风险
5. Watch Focus 今日重点观察
```

## 6.3 市场温度卡

### 目标

提供市场整体风险状态，不让用户在过热行情里盲目追高。

### 展示字段

```text
市场温度分数
状态：冷 / 中性 / 偏热 / 过热
赚钱效应
追高风险
主线清晰度
数据源更新时间
```

### 数据来源

MVP：

```text
自选股平均涨跌幅
自选股上涨数量 / 下跌数量
自选股异动数量
持仓风险数量
```

增强版：

```text
SinaFinanceProvider 个股集合数据
自选分组强弱聚合
成交额与涨跌幅排行（基于自选池）
大单 / 分价统计聚合
未来授权数据源补充的指数与市场宽度
```

## 6.4 今日主线卡

### 目标

让用户知道当前哪些方向在动。

### 展示字段

```text
主题名称
平均涨幅
组内上涨数量
最强股票
风险提示
```

### 示例

```text
AI 算力：偏强，组内 8/10 上涨
PCB：强势，沪电股份放量拉升
机器人：分化，早盘冲高后回落
```

## 6.5 正在异动

### 目标

展示当前最值得注意的股票事件。

### 异动卡片字段

```text
股票名称
涨跌幅
状态灯
事件标签
核心指标
AI 摘要
风险提示
时间
```

### 示例

```text
沪电股份 +4.8% 🟢 放量拉升 / 板块联动
5 分钟涨幅 +2.1%，成交额明显放大，接近日内高点。
```

## 6.6 持仓风险卡

### 目标

把用户自己的风险放到首页，而不是让用户只看市场热度。

### 风险类型

```text
接近止损
接近目标价
盈利回撤
计划偏离
持仓过重
题材集中度过高
```

## 6.7 今日重点观察

### 目标

给用户一个清晰的盯盘清单。

### 生成逻辑

来自：

```text
用户置顶股票
近期高频异动股票
持仓风险股票
AI 区间接近触发股票
板块强但个股滞涨股票
```

---

# 7. Watchlist 自选股页

## 7.1 页面定位

Watchlist 是用户日内盯盘主工作区。它不是简单股票列表，而是 **分组战场地图**。

## 7.2 页面模块

```text
分组 Tabs
分组强弱摘要
股票表格
实时状态灯
事件标签
快捷操作
```

## 7.3 分组机制

支持用户自定义分组：

```text
AI 算力
PCB
半导体
机器人
证券
持仓
观察中
今日重点
```

分组本身也应该有状态：

```text
平均涨幅
上涨数量
下跌数量
异动数量
风险数量
最强股票
最弱股票
```

## 7.4 股票行 StockRow

每行展示：

```text
股票名称 / 代码
当前价
涨跌幅
状态灯
实时标签
成交额
更新时间
```

### 状态灯

```text
🟢 强势
🟡 观察
🔴 风险
⚪ 平静
```

### 实时标签

```text
放量拉升
快速跳水
冲高回落
接近日内高点
板块联动
接近止损
盈利回撤
```

## 7.5 交互

```text
点击股票：进入 Stock Detail
点击状态灯：查看状态依据
点击标签：筛选同类事件
右键股票：创建计划 / 录入持仓 / 移动分组 / 删除
拖拽：调整排序
Cmd/Ctrl + K：搜索股票
```

---

# 8. Stock Detail 单股详情页

## 8.1 页面定位

Stock Detail 的目标不是堆满指标，而是回答：

```text
这只股票现在处于什么状态？
刚才发生了什么？
风险在哪里？
是否符合我的计划？
```

## 8.2 页面模块顺序

```text
1. 价格状态 Header
2. AI 当前摘要
3. 关键指标
4. K 线 / 分时图
5. 今日事件时间轴
6. 五档盘口
7. 新闻 / 公告
8. 交易计划
9. 用户笔记
```

## 8.3 价格状态 Header

展示：

```text
股票名称
代码
当前价
涨跌幅
状态灯
实时标签
数据源
更新时间
```

## 8.4 AI 当前摘要

### 目标

把当前行情翻译成用户能理解的话。

### 内容结构

```text
当前发生了什么
为什么值得注意
风险是什么
接下来观察什么
```

### 约束

不得输出：

```text
建议买入
建议卖出
必涨
稳赚
```

## 8.5 今日时间轴

### 目标

让用户快速理解这只股票今天的盘中剧情。

### 示例

```text
09:35 快速拉升，5 分钟涨幅 +1.8%
10:12 成交额明显放大，接近日内高点
10:48 第一次冲高回落
13:20 板块回流，股价重新上攻
14:37 尾盘放量，收在高位
```

---

# 9. AI Zone Analysis AI 区间观察

## 9.1 页面定位

AI Zone Analysis 是产品的核心差异化功能之一。它不是给用户“买卖点”，而是给用户 **价格位置地图**。

## 9.2 四类区间

```text
观察区：可能值得关注的位置
压力区：上方可能出现分歧的位置
风险区：跌破后结构可能转弱的位置
无优势区：盈亏比不清晰，不适合冲动操作的位置
```

## 9.3 页面展示

```text
当前价
当前判断
价格区间带
观察区卡片
压力区卡片
风险区卡片
无优势区说明
依据与条件
免责声明
```

## 9.4 生成逻辑

不是 AI 直接拍脑袋生成。

流程：

```text
实时行情
→ K 线数据
→ 支撑压力算法
→ 成交量 / 成交额分析
→ 新闻 / 板块趋势
→ AI 解释
→ 区间卡片
```

## 9.5 区间依据

观察区可能依据：

```text
5 日线 / 10 日线 / 20 日线
前期突破位
前低 / 前高
成交密集区
平台上沿 / 下沿
整数关口
```

压力区可能依据：

```text
近期前高
成交密集区上沿
布林上轨
连续上涨后的高位区
涨停价附近
```

风险区可能依据：

```text
跌破 20 日线
跌破平台下沿
跌破用户止损价
放量跌破关键位
```

## 9.6 用户操作

```text
保存为交易计划
刷新分析
查看依据
反馈区间是否有效
```

---

# 10. Holdings & Trade Plans 持仓与交易计划

## 10.1 页面定位

该页面负责把市场行情和用户自己的交易计划绑定起来。

核心回答：

```text
我现在赚亏多少？
是否接近止损？
是否接近目标价？
当前走势是否偏离原计划？
```

## 10.2 持仓卡片

展示：

```text
股票名称
成本价
当前价
浮盈 / 浮亏
今日最高浮盈
盈利回撤
止损价
目标价
当前风险状态
AI 提醒
```

## 10.3 交易计划卡片

展示：

```text
买入逻辑
观察区
风险区
压力区
止损条件
目标条件
当前状态
是否偏离计划
```

## 10.4 计划偏离提醒

示例：

```text
你设定的是“回踩观察”，但当前价格已接近日内高点。
这属于追高风险场景，不符合原计划。
```

---

# 11. Review Timeline 复盘时间轴

## 11.1 页面定位

复盘时间轴是产品的长期价值资产。它记录的不只是行情，而是用户和市场互动的过程。

## 11.2 页面模块

```text
今日摘要
最强股票
最大风险
触发提醒
错过异动
持仓计划偏离
明日观察清单
事件时间轴
AI 复盘按钮
导出 Markdown
```

## 11.3 复盘内容

复盘不应该只是数据统计，而应该回答：

```text
今天哪些股票最值得注意？
哪些提醒是有效的？
哪些股票出现风险？
用户是否偏离计划？
明天应该重点观察什么？
```

## 11.4 复盘与学习闭环

复盘结果会进入：

```text
event_outcomes
user_feedback
ai_memory_summaries
user_trading_profile
```

用于后续个性化。

---

# 12. Settings 设置页

## 12.1 页面定位

Settings 是产品信任感的重要来源。用户需要清楚知道：

```text
数据从哪里来
AI 用哪个 Provider
哪些数据会保存
哪些数据会发送给 AI
如何关闭学习
如何删除本地数据
```

## 12.2 设置分区

```text
General
Market Data Providers
AI Providers
Notifications
Privacy & Learning
Storage
About
```

## 12.3 数据源设置

支持按能力选择 Provider：

```text
实时行情：SinaFinanceProvider
K 线数据：SinaFinanceProvider
成交明细：SinaFinanceProvider
大单数据：SinaFinanceProvider
分价统计：SinaFinanceProvider
基础变量：SinaFinanceProvider
新闻公告：SinaFinanceProvider 页面入口 / CustomProvider
板块概念：MVP 使用用户自定义分组聚合，未来接入 CustomProvider 或授权数据源
备用源：LocalCacheProvider / CustomProvider
```

### 数据源状态

展示：

```text
Provider 名称
健康状态
延迟
最近错误
能力声明
测试连接
```

## 12.4 AI Provider 设置

支持：

```text
TemplateProvider
OpenAI API Provider
Anthropic API Provider
Codex CLI Provider
Claude Code CLI Provider
未来支持 Ollama / LM Studio / Custom OpenAI-compatible Provider
```

每个 Provider 支持：

```text
启用 / 禁用
模型选择
API Key / CLI Path
超时时间
测试连接
输出格式校验
```

## 12.5 隐私与学习设置

必须支持：

```text
本地学习开启 / 关闭
保存 AI 输入开启 / 关闭
发送 AI 前预览数据
脱敏持仓金额
不发送交易笔记原文
一键清空学习数据
导出本地数据
删除所有本地数据
```

---

# 13. 核心组件即业务对象

现有 UI 原型中的组件应该直接映射为业务对象。

## 13.1 StatusPill 状态标签

业务含义：当前行情状态。

```text
Strong 强势
Watch 观察
Risk 风险
Calm 平静
```

输入：

```text
Quote
recent snapshots
events
holding risk
rule weights
```

## 13.2 EventCard 异动卡片

业务含义：一次可复盘的行情事件。

对应表：

```text
watch_events
ai_interpretations
user_feedback
event_outcomes
```

## 13.3 ZoneBand 区间带

业务含义：价格位置地图。

对应表：

```text
zone_analysis
trade_plans
watch_conditions
```

## 13.4 TimelineItem 时间轴项目

业务含义：盘中事件记录。

对应表：

```text
watch_events
notification_logs
daily_reviews
```

## 13.5 ProviderStatus 数据源状态

业务含义：数据源健康度和可用性。

对应表：

```text
provider_settings
api_request_logs
```

## 13.6 AiInsightCard AI 洞察卡

业务含义：AI 对事件、区间、复盘或持仓风险的解释结果。

对应表：

```text
ai_interpretations
ai_memory_summaries
user_feedback
```

---

# 14. 数据源架构

## 14.1 目标

第一版以新浪财经页面可用接口文档为唯一真实行情数据源，封装为 SinaFinanceProvider；同时保留 Provider 抽象，允许未来接入 CustomProvider 或正式授权数据源。

核心原则：

```text
UI 不直接调用数据源
业务不依赖具体 Provider
所有数据 normalize 成统一模型
每个 Provider 声明 capabilities
支持按能力路由
支持主源 + 备用源
```

## 14.2 Provider 类型

第一版：

```text
SinaFinanceProvider
LocalCacheProvider
```

未来：

```text
CustomHttpProvider
CsvProvider
OfficialLicensedProvider
EastMoneyProvider（仅作为未来评估项）
TencentProvider（仅作为未来评估项）
TushareProvider（仅作为未来评估项）
```

## 14.3 能力声明

```text
realtimeQuotes
batchQuotes
kline
intradayTrades
transactionList
intradayPageTimes
largeBillSummary
largeBillCount
largeBillList
priceDistribution
basicVariables
relatedBusinessPages
news
announcements
adjustmentFactor
```

## 14.4 推荐默认路由

```text
实时行情：SinaFinanceProvider
K 线：SinaFinanceProvider
成交明细：SinaFinanceProvider
大单汇总 / 数量：SinaFinanceProvider
分价统计：SinaFinanceProvider
基础变量：SinaFinanceProvider
板块 / 概念：MVP 使用用户自定义分组与自选池聚合，未来接入 CustomProvider 或授权数据源
新闻 / 公告：SinaFinanceProvider 相关业务页入口 / CustomProvider
备用源：LocalCacheProvider 优先回退，CustomProvider 作为用户自定义扩展
```

---

# 15. AI Provider 架构

## 15.1 目标

让用户可以按需要选择 AI 解读方式。

支持：

```text
TemplateProvider：默认本地模板
OpenAIProvider：API Key 模式
AnthropicProvider：API Key 模式
CodexCliProvider：本机 CLI 模式
ClaudeCodeCliProvider：本机 CLI 模式
```

## 15.2 AI 使用场景

```text
单个异动解释
AI 区间观察
持仓风险解释
盘后复盘
交易画像总结
规则优化建议
```

## 15.3 输出要求

所有 AI 输出必须结构化：

```text
title
summary
severity
reasons
risks
watchPoints
disclaimer
```

若 AI Provider 失败：

```text
回退 TemplateProvider
保留用户体验不中断
记录错误到 api_request_logs 或 ai_interpretations
```

## 15.4 CLI Provider 安全边界

Codex CLI / Claude Code CLI 必须：

```text
默认关闭
用户手动启用
限定 sandbox 工作目录
设置超时
不传 API Key / Cookie / 券商账号
默认脱敏持仓金额
输出必须 JSON 校验
失败后 fallback
```

---

# 16. SQLite 持久化策略

## 16.1 MVP 必做表

```text
watch_groups
watchlist_items
holdings
trade_plans
watch_conditions
quote_snapshots
watch_events
ai_interpretations
klines
provider_settings
```

## 16.2 UI 对应关系

```text
Dashboard → quote_snapshots / watch_events / holdings / daily_reviews
Watchlist → watch_groups / watchlist_items / quote_snapshots / watch_events
Stock Detail → quote_snapshots / klines / watch_events / ai_interpretations
AI Zone Analysis → zone_analysis / klines / news_items / sector_snapshots
Holdings → holdings / trade_plans / watch_conditions / watch_events
Review → watch_events / daily_reviews / ai_interpretations / event_outcomes
Settings → provider_settings / api_request_logs / user_trading_profile
```

## 16.3 强烈建议表

```text
zone_analysis
news_items
concepts
stock_concepts
sector_snapshots
daily_reviews
api_request_logs
notification_logs
```

## 16.4 学习系统表

```text
user_feedback
trade_actions
trade_outcomes
event_outcomes
rule_weights
ai_memory_summaries
user_trading_profile
```

## 16.5 保留策略

```text
用户配置：永久
持仓计划：永久
watch_events：6-12 个月
ai_interpretations：3-12 个月
zone_analysis：3-6 个月
quote_snapshots 高频快照：7-30 天
事件相关快照：6-12 个月
日 K：长期
分钟 K：30-90 天
新闻标题摘要：30-180 天
API 日志：7-30 天
raw_json：1-3 天或关闭
```

---

# 17. 越用越聪明：个性化学习系统

## 17.1 学习目标

让软件逐渐知道：

```text
用户关注哪些题材
用户适合什么交易节奏
用户容易在哪些场景亏损
哪些提醒对用户有效
哪些规则误报较多
哪些区间分析更准确
```

## 17.2 学习闭环

```text
事件触发
→ AI / 模板解读
→ 用户反馈
→ 自动事后验证
→ 事件命中率统计
→ 更新用户画像
→ 调整提醒权重
→ 下一次更个性化
```

## 17.3 用户反馈

每张卡片底部提供：

```text
👍 有用
👎 没用
⏰ 太早
🐢 太晚
⚠️ 风险提醒准确
❌ 误报
```

## 17.4 自动事后验证

事件后自动评估：

```text
5m
15m
30m
1h
close
next_day
5d
```

记录：

```text
触发后涨跌幅
最大上涨
最大回撤
是否验证风险
是否误报
```

## 17.5 交易画像

生成：

```text
偏好题材
有效模式
常犯错误
提醒偏好
风险承受特征
适合的计划类型
```

示例：

```text
你最近 30 天在 AI 算力方向交易较多，偏好短线波段。
多次在放量拉升后追高，后续回撤较大。
较有效的交易来自“回踩 5 日线不破 + 板块仍强”的场景。
```

---

# 18. 核心业务流程

## 18.1 添加自选股流程

```text
用户添加股票
→ 选择分组
→ 保存 watchlist_items
→ 拉取实时 Quote
→ 写入 quote_snapshots
→ 展示 StockRow
```

## 18.2 异动检测流程

```text
定时刷新 Quote
→ 保存快照
→ 读取最近快照窗口
→ RuleEngine 判断事件
→ 写入 watch_events
→ 更新状态灯
→ 生成 EventCard
→ 根据等级通知
```

## 18.3 AI 解读流程

```text
用户点击 AI 解读
→ 构造标准化事件上下文
→ 选择 AI Provider
→ 调用并要求 JSON 输出
→ 校验结果
→ 写入 ai_interpretations
→ 展示 AiInsightCard
→ 用户反馈
```

## 18.4 区间观察流程

```text
用户点击 AI 区间观察
→ 拉取实时 Quote
→ 拉取 KLine
→ 拉取新闻 / 板块上下文
→ 本地算法计算区间
→ AI 解释区间
→ 写入 zone_analysis
→ 展示 ZoneBand
→ 可保存为 trade_plan
```

## 18.5 盘后复盘流程

```text
收盘后或用户手动触发
→ 聚合当天 watch_events
→ 聚合持仓风险
→ 聚合用户操作
→ 生成 daily_review
→ AI 总结
→ 用户反馈
→ 更新 ai_memory_summaries
```

---

# 19. MVP 开发范围

## 19.1 MVP 必须完成

```text
1. Tauri + React 静态 UI 壳
2. 页面路由与全局布局
3. Mock data 驱动 UI
4. SQLite 基础 schema
5. MarketDataProvider interface
6. SinaFinanceProvider 实时行情
7. SinaFinanceProvider K 线、成交明细、大单、分价与基础变量能力
8. quote_snapshots 持久化
9. watch_events 事件引擎基础版
10. 异动卡片
11. 持仓与交易计划基础版
12. TemplateProvider 本地解释
```

## 19.2 MVP 不做

```text
自动荐股
自动交易
复杂回测
全市场高频扫描
云同步
商业订阅
社区分享
训练大模型
```

---

# 20. 里程碑规划

## M0：产品与 UI 规格冻结

### 目标

基于现有 UI 原型冻结产品信息架构、页面范围、组件语义和 MVP 边界。

### 交付物

```text
产品文档 v2
UI 原型规范
页面清单
组件清单
MVP 范围
合规文案规范
```

### 验收标准

```text
页面范围清晰
每个页面目标明确
每个核心组件有业务含义
明确不做荐股和自动交易
```

---

## M1：React/Tauri 静态 UI 壳

### 目标

把已有 HTML UI 原型迁移成可运行的 Tauri + React + TypeScript 静态应用。

### 范围

```text
AppShell
Sidebar
TopBar
InsightPanel
DashboardPage
WatchlistPage
StockDetailPage
ZoneAnalysisPage
HoldingsPage
ReviewPage
SettingsPage
mock data
```

### 不做

```text
真实 API
SQLite
AI 调用
业务逻辑
```

### 验收标准

```text
npm run dev 可运行
tauri dev 可运行
页面可切换
视觉还原 UI 原型
所有数据来自 mock
无真实网络请求
无不合规投资建议文案
```

---

## M2：统一数据模型与 SQLite 基础层

### 目标

建立后续真实数据接入的模型和持久化基础。

### 范围

```text
UnifiedSymbol
Quote
KLine
WatchEvent
Holding
TradePlan
WatchCondition
AiInterpretation
ProviderSettings
SQLite schema
Repository 层
Migration 系统
```

### 验收标准

```text
mock data 可映射到真实类型
基础表可创建
Repository 可读写
UI 仍正常运行
```

---

## M3：MarketDataProvider 架构

### 目标

实现通用数据源接口，避免业务层直接绑定新浪财经具体接口格式。

### 范围

```text
MarketDataProvider interface
ProviderCapabilities
ProviderRegistry
ProviderRouter
MarketService
Provider health check
Settings 中显示 Provider 状态
```

### 验收标准

```text
UI 通过 MarketService 获取数据
Provider 可启用/禁用
按能力选择 Provider
支持主源 + 备用源
```

---

## M4：SinaFinanceProvider 实时行情与 K 线

### 目标

基于新浪财经页面可用接口文档，接入 SinaFinanceProvider 作为第一版唯一真实行情数据源，完成实时行情与分钟 K 线能力。

### 范围

```text
A 股 symbol 规范化：sh/sz + 6 位代码
hq.sinajs.cn 实时行情
系统时间接口
CN_MarketData.getKLineData 分钟 K 线
GBK / GB18030 编码处理
JS 变量 / JSONP 解析
字段 normalize
错误处理
请求超时、重试、限流
quote_snapshots 写入
klines 写入
Watchlist 使用真实实时数据
Stock Detail 使用真实 K 线数据
```

### 验收标准

```text
自选股可刷新实时价格
单股详情可读取分钟 K 线
quote_snapshots 可写入
klines 可写入
失败时保留缓存数据
不影响 UI 主流程
Settings 可检测 SinaFinanceProvider 状态
```

---

## M5：SinaFinanceProvider 盘中明细与资金行为数据

### 目标

继续基于新浪财经页面可用接口文档，接入成交明细、大单、分价统计和基础变量，让软件具备盘中行为分析能力。

### 范围

```text
CN_Transactions.getAllPageTime 成交明细分页时间轴
transHis.php 成交明细 HTML 表格解析
CN_Bill.GetBillSum 大单汇总
CN_Bill.GetBillListCount 大单数量
CN_Bill.GetBillList 大单列表，允许空数组降级
CN_PriceSummarize.getSummarize 分价统计
realstock/company/{symbol}/jsvar.js 基础变量
成交明细 / 大单 / 分价 / 基础变量 normalize
HTML 结构变更容错
交易日、停牌、休市、空数组处理
原始响应样本保存，便于接口回归
```

### 验收标准

```text
Stock Detail 可展示成交明细摘要
Dashboard / Stock Detail 可使用大单汇总生成事件依据
AI 区间观察可使用 K 线、分价和基础变量作为依据
大单列表为空时不阻塞页面，自动降级到大单汇总与数量
Settings 可查看 SinaFinanceProvider 各能力健康状态
```

---

## M6：事件引擎与状态灯

### 目标

让软件从行情显示升级为盯盘助手。

### 范围

```text
rapid_rise
rapid_drop
volume_spike
amount_spike
high_fallback
near_day_high
near_day_low
near_limit_up
near_limit_down
holding_risk 基础
状态灯计算
事件去重
watch_events 写入
```

### 验收标准

```text
行情变化能生成事件
Watchlist 显示状态灯
Dashboard 显示正在异动
Stock Detail 显示时间轴
```

---

## M7：异动卡片与通知

### 目标

把事件转化为用户能理解的卡片。

### 范围

```text
EventCard
事件详情
通知分级
桌面通知
已读/未读
错过提醒
```

### 验收标准

```text
事件可形成卡片
重要事件可通知
低级事件只入时间轴
用户可标记已读
```

---

## M8：持仓与交易计划

### 目标

让行情与用户计划绑定。

### 范围

```text
holdings CRUD
trade_plans CRUD
watch_conditions CRUD
浮盈浮亏计算
止损/目标价提醒
盈利回撤提醒
计划偏离提醒
```

### 验收标准

```text
用户可录入持仓
持仓卡片实时更新
计划条件触发事件
Dashboard 显示持仓风险
```

---

## M9：AI Provider v1

### 目标

实现可替换 AI 解读层。

### 范围

```text
TemplateProvider
OpenAIProvider
AnthropicProvider
CodexCliProvider
ClaudeCodeCliProvider
AI Provider 设置
JSON 输出校验
fallback
ai_interpretations 持久化
```

### 验收标准

```text
用户可选择 AI Provider
事件可手动生成 AI 解读
结果可保存和回看
AI 失败不阻塞主流程
```

---

## M10：AI 区间观察

### 目标

实现观察区、压力区、风险区、无优势区。

### 范围

```text
支撑压力算法
均线计算
近期高低点分析
成交量分析
ZoneBand UI
AI 解释
zone_analysis 持久化
保存为交易计划
```

### 验收标准

```text
用户可生成区间观察
区间有依据和条件
不出现买卖建议文案
结果可保存为计划
```

---

## M11：盘后复盘

### 目标

把当天事件转化为复盘资产。

### 范围

```text
daily_reviews
当天事件聚合
持仓风险总结
明日观察清单
AI 复盘
Markdown 导出
```

### 验收标准

```text
用户可生成当天复盘
复盘引用事件依据
可导出 Markdown
```

---

## M12：学习闭环 v1

### 目标

让软件开始“越用越聪明”。

### 范围

```text
user_feedback
event_outcomes
事件事后评估
提醒有效率统计
AI 解读反馈
```

### 验收标准

```text
用户可反馈卡片是否有用
系统可自动评估事件后续表现
可看到某类提醒有效率
```

---

## M13：个人交易画像

### 目标

形成用户个人化盯盘助手。

### 范围

```text
user_trading_profile
ai_memory_summaries
偏好题材
常犯错误
有效模式
个性化 AI 解读
画像页面
重置学习数据
```

### 验收标准

```text
系统可总结用户画像
AI 解读能引用画像
用户可查看、编辑、删除画像
```

---

## M14：规则权重与降噪

### 目标

根据用户反馈和事件结果调整提醒。

### 范围

```text
rule_weights
按股票波动率调整阈值
按分组调整提醒敏感度
误报降权
有效提醒升权
提醒频率控制
```

### 验收标准

```text
提醒越来越贴近用户需求
误报逐渐减少
重点持仓提醒更敏感
非重点分组提醒更克制
```

---

## M15：插件化数据源与 AI 扩展

### 目标

为高级用户开放自定义能力。

### 范围

```text
CustomHttpProvider
CsvProvider
OpenAI-compatible Provider
Custom AI endpoint
Provider 配置导入导出
```

### 验收标准

```text
用户可添加自定义行情 API
用户可添加自定义 AI API
所有数据仍 normalize 成统一模型
```

---

## M16：商业化与发布准备

### 目标

为公开发布做合规、隐私、稳定性准备。

### 范围

```text
数据源授权评估
免责声明
隐私策略
本地数据导出/删除
错误诊断
崩溃日志
正式授权数据源预研
```

### 验收标准

```text
明确数据授权边界
用户可删除本地数据
AI 调用透明
非授权数据源不作为商业核心依赖
```

---

# 21. 开发顺序建议

当前已有：

```text
产品方向
UI HTML 原型
UI 设计规范
```

下一步严格按以下顺序：

```text
第 1 步：M1 React/Tauri 静态 UI 壳
第 2 步：M2 SQLite schema + Repository
第 3 步：M3 MarketDataProvider 架构
第 4 步：M4 SinaFinanceProvider 实时行情
第 5 步：M5 SinaFinanceProvider 成交明细 / 大单 / 分价 / 基础变量
第 6 步：M6 事件引擎
第 7 步：M8 持仓与交易计划
第 8 步：M9 AI Provider
第 9 步：M10 AI 区间观察
第 10 步：M12 学习闭环
```

不要在 M1 阶段提前接真实 API、SQLite 或 AI，避免 UI、数据源和业务逻辑耦合。

---

# 22. 成功标准

## 22.1 MVP 成功标准

```text
用户能添加自选股
用户能实时看到行情状态
用户能看到异动卡片
用户能录入持仓和计划
用户能收到风险提醒
用户能查看今日时间轴
用户能手动生成 AI 解读
```

## 22.2 产品成功标准

```text
用户每天愿意打开 Dashboard
用户点击异动卡片查看原因
用户愿意录入交易计划
用户愿意盘后复盘
用户反馈提醒是否有用
用户感到软件越来越懂自己
```

## 22.3 长期指标

```text
每日打开率
自选股数量
事件卡片点击率
AI 解读使用率
计划创建率
复盘完成率
反馈率
提醒有效率
误报下降率
用户画像确认率
```

---

# 23. 总结

基于已有 UI 原型，Stock Watch Copilot 的产品形态已经明确：

```text
它不是一个传统行情终端，
也不是一个 AI 荐股工具，
而是一个以用户计划和风险为中心的 AI 盯盘驾驶舱。
```

它的核心护城河不是某个行情接口，而是：

```text
驾驶舱式 UI
统一数据源 Provider
本地事件引擎
AI 解释层
交易计划对照
盘后复盘资产
用户反馈与个性化学习闭环
```

最终目标：

> 帮助用户更快发现异动，更清楚理解风险，更稳定执行计划，并在长期复盘中逐渐形成适合自己的交易纪律。

