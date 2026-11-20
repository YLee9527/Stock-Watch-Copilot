# Stock Watch Copilot API Source Integration Spec

> 适用状态：行情源架构规范，包含早期设计示例。当前行情/图表源拆分以 §1.1 为准；旧 `activeProviderId`、建议表结构和推荐目录不可直接当作现行契约。核对类型与实现入口见[文档索引](../README.md)。

版本：V1  
适用项目：Stock Watch Copilot Pro  
文档类型：行情 API 源调用与扩展设计文档  
当前支持源：Sina / Tencent / Eastmoney / Tonghuashun

目标：允许用户随时切换行情 API 源，并为未来扩展更多数据源预留统一架构。

---

## 1. 背景与目标

Stock Watch Copilot 是一款 macOS 股票盯盘工具。用户会按卡片栏管理不同股票类型，例如新能源、AI / 算力、ETF、港股、美股等。每个股票卡片需要实时展示股票名称、当前价格、涨跌幅、状态徽标等信息。

本项目不应把新浪或腾讯接口直接写死在 UI 页面中，而应通过统一的行情 Provider 架构接入。这样可以满足以下需求：

1. 用户可以在设置中随时切换行情 API 源。
2. 支持新浪、腾讯、东方财富和同花顺的网页行情接口，按数据类型和市场声明覆盖。
3. 可继续扩展其他行情源。
4. UI 层不关心具体 API 字段格式，只消费统一的 `NormalizedQuote`。
5. 当某个 API 源不可用时，可以自动降级到备用源或保留上一笔缓存。

### 1.1 当前实现扩展

- 实时行情与 K 线分别使用 `quoteProviderId`、`chartProviderId`，并各自维护备用源顺序和回退开关。卡片分时（`loadChart` 的 `intraday` 请求）跟随 `quoteProviderId`、行情备用源顺序及 `enableQuoteFallback`；不改变 K 线的选择与回退。
- Provider 使用类型化 `ProviderResult<T>` 与 `ProviderError`；是否继续回退由中央策略按错误码决定。
- 图表领域周期为 `5m / 15m / 30m / 60m / 1d / 1w / 1mo`，Provider adapter 负责转换供应商参数。周 K、月 K 按来源给出的周期日期展示，历史数据可超出技术提醒交易日历的覆盖年份。
- `NormalizedQuote` 记录 `quoteProviderId`，图表序列记录 `chartProviderId`，UI 不混淆两类实际来源。
- 腾讯 Provider 接入分时分钟序列；`IntradaySeries` 增加 `tradingDate`、`previousClose`，仅存供应商真实点，按市场时区归一化时间，按时间排序并去重。无效或缺失数据返回错误，不以 K 线或模拟数据代替。
- 看板卡片仅在可见时首次读取分时。共用 `CardIntradayCache`，同一证券请求合并、一般 30 秒缓存及失败退避，盘中卡片行情时间戳变化时绕过成功缓存、最多 3 个并发，缓存最多 500 只证券；开启自动刷新后每 30 秒检查，盘中跟随行情刷新，收盘后不完整的序列继续补取；完整收盘序列复用至本地交易日结束。周末/交易所假日及开盘前不发起分时请求，显示平线。以证券所属市场本地日期和交易日历判定，不以旧行情日期代替当日。未知或未覆盖日历不推断为非交易日。暂停自动刷新时不启动分时定时刷新；隐藏应用页面或进入完整研究工作台不再主动请求。行情源或回退设置变化时重建缓存，避免使用旧源响应。失败只保留当前交易日曲线，并在悬停提示中说明；没有保留数据时不标记为缓存，不显示前一交易日曲线。界面不常驻“缓存”字样。成功数据同时通过 Rust 写入应用数据目录的独立 `intraday-cache.sqlite3`，不进入业务数据库或完整备份。按市场、代码、来源、交易日隔离，事务内按分钟合并（同分钟新值覆盖旧值），新响应缺少较早分钟时不清空已有分钟。每个市场成功保存新交易日后清理其旧日数据，总量最多 500 条序列、单序列最多 1500 点及 256KiB。
- `load_card_intraday_cache(market,symbol,tradingDate,providers)` 仅读取当前允许来源的指定交易日；`save_card_intraday_cache(series)` 返回事务合并后的序列。启动或首次显示卡片先恢复当天已保存曲线，再联网更新；联网失败保留该曲线。来源切换不能读取已被禁止来源的数据。存储损坏或写入失败不阻断实时行情和当前内存曲线；从未成功获取的数据无法凭空恢复。

#### 四个行情源的覆盖

| 功能 | 新浪 | 腾讯 | 东方财富 | 同花顺 |
| --- | --- | --- | --- | --- |
| 沪深京及场内 ETF 报价 | 批量 | 批量 | 批量 | 单证券接口，客户端最多 4 路并发 |
| 卡片日内分时 | 暂无带可核实交易日的接入 | 支持 | 支持 | 支持，限常规连续交易时段 |
| A 股不复权日 K | 支持 | 支持 | 支持 | 最近一段日线，样本 140 根 |
| A 股不复权周 K、月 K | 支持 | 支持 | 支持 | 支持 |
| 5/15/30/60 分钟 K | 支持 | 暂无 | 已接入相应请求参数，盘中待验收 | 暂无 |
| 稳定全市场快照、选股资料线索 | 现有新浪路径 | 未接入 | 未接入 | 未接入 |
| 股票详情的公司资讯、公告、研报 | 应用内列表，默认来源 | 应用内列表，沪深股票 | 应用内列表，沪深股票 | 应用内列表，沪深股票 |

在「设置 → 行情数据」分别选择实时行情和图表数据源。主源与备用源都使用带平台图标的下拉框。备用源支持多选，按勾选顺序尝试，主源不出现在对应备用源列表。以同一个来源读取报价和卡片分时，须优先选择兼有两项能力的来源。即使是同源，请求时点仍可能不同。默认继续使用新浪报价和 K 线，腾讯作为报价备用。缓存中记录实际响应的来源，东方财富与同花顺的分时缓存独立保存。现有港股、美股和期货沿用原有供给，新接入来源仅覆盖沪深京及场内 ETF。

东方财富和同花顺使用网页行情端点，缺少稳定 API 契约。2026-11-20 样本中，瑞丰新材两家报价、常规交易分时末点与不复权日 K 收盘一致。东方财富重复请求中出现过连接中断。同花顺日 K 使用不复权接口，分时保留常规连续交易时段。批量量级、全市场覆盖和盘中长时间运行有待验证。东方财富 Choice 与同花顺 iFinD 属于独立授权路径，随应用对外提供行情前需核对许可范围。

接口、字段和样本见[东方财富与同花顺网页行情](../reference/china-web-market-api.md)。

本节优先于下文仍使用旧 `activeProviderId` 示例的 V1 片段。

---

## 2. 当前 API 源可用性结论

### 2.1 Sina HTTP 行情源

新浪行情接口常见形式：

```text
https://hq.sinajs.cn/list=sh600000,sz000001
```

社区文档与示例显示，新浪接口以 JavaScript 变量字符串形式返回数据，例如：

```text
var hq_str_sh600000="浦发银行,...";
```

特点：

- 支持一次请求多个标的，多个代码用英文逗号分隔。
- 返回格式是逗号分隔字符串，不是 JSON。
- A 股字段较稳定，适合 MVP 实时盯盘。
- 部分环境可能需要设置 `Referer` 或相关请求头。
- 非官方稳定开放 API，存在访问策略变化、字段变化、限流或封禁风险。

### 2.2 Tencent HTTP 行情源

腾讯行情接口常见形式：

```text
https://qt.gtimg.cn/q=sh600000,sz000001
```

返回格式通常类似：

```text
v_sh600000="...~浦发银行~600000~...";
```

特点：

- 支持一次请求多个标的，多个代码用英文逗号分隔。
- 返回格式是 `~` 分隔字符串，不是 JSON。
- 社区使用广泛，A 股实时字段较容易解析。
- 支持不同前缀访问 A 股、港股、美股等数据，但不同市场字段格式可能不完全一致。
- 非官方稳定开放 API，字段含义依赖社区维护与实际测试。

### 2.3 结论

Sina 和 Tencent 都可作为 MVP 行情源，但都不应被视为长期稳定的官方 API。项目必须通过 `MarketDataProvider` 抽象层隔离具体接口差异，并保留：

- 源切换
- 源健康检查
- 失败降级
- 字段解析容错
- 缓存兜底
- 未来扩展能力

---

## 3. 总体架构

建议采用如下调用链：

```text
UI Components
  ↓
Quote Store / React Hook
  ↓
Market Service
  ↓
MarketDataProvider Interface
  ↓
SinaProvider / TencentProvider / FutureProvider
  ↓
HTTP Client
  ↓
Remote API
```

### 3.1 核心原则

1. UI 不能直接请求新浪或腾讯接口。
2. 页面组件不能直接解析 API 返回字符串。
3. 所有行情源必须输出统一结构 `NormalizedQuote`。
4. 所有行情源必须实现统一接口 `MarketDataProvider`。
5. 用户选择的 API 源保存到本地配置。
6. Provider 失败时不清空旧行情，应返回错误并让 UI 标记 stale。
7. 不同 Provider 的字段差异在 Provider 内部消化。

---

## 4. API 源配置模型

### 4.1 Provider ID

```ts
export type MarketProviderId =
  | "mock"
  | "sina"
  | "tencent"
  | "eastmoney"
  | "yahoo"
  | "finnhub"
  | "polygon"
  | "akshare"
  | "custom";
```

当前 MVP 只实现：

```ts
"mock" | "sina" | "tencent"
```

### 4.2 用户设置

```ts
export type MarketProviderSettings = {
  activeProviderId: MarketProviderId;
  fallbackProviderIds: MarketProviderId[];
  refreshIntervalMs: number;
  requestTimeoutMs: number;
  maxBatchSize: number;
  enableFallback: boolean;
  enableCacheFallback: boolean;
  staleAfterMs: number;
};
```

默认值建议：

```ts
export const defaultMarketProviderSettings: MarketProviderSettings = {
  activeProviderId: "tencent",
  fallbackProviderIds: ["sina", "mock"],
  refreshIntervalMs: 3000,
  requestTimeoutMs: 5000,
  maxBatchSize: 50,
  enableFallback: true,
  enableCacheFallback: true,
  staleAfterMs: 15000,
};
```

说明：

- `activeProviderId`：用户当前选择的数据源。
- `fallbackProviderIds`：当前源失败时尝试的备用源顺序。
- `refreshIntervalMs`：盯盘刷新频率。
- `requestTimeoutMs`：单次 HTTP 请求超时时间。
- `maxBatchSize`：单次批量请求最大股票数。
- `enableFallback`：是否启用备用源。
- `enableCacheFallback`：是否在远端失败时保留上一笔缓存。
- `staleAfterMs`：超过该时间未成功更新则标记为 stale。

---

## 5. 市场与股票编码规范

### 5.1 App 内部市场类型

```ts
export type MarketType = "SZ" | "SH" | "HK" | "US" | "ETF";
```

### 5.2 股票卡片输入

新增股票时，用户只需要输入：

```ts
export type AddStockInput = {
  laneId: string;
  market: MarketType;
  symbol: string;
};
```

示例：

```json
{
  "laneId": "lane-ai",
  "market": "SZ",
  "symbol": "300308"
}
```

### 5.3 Provider 请求代码映射

内部输入与不同 Provider 的代码前缀可能不同，因此需要适配层。

```ts
export type ProviderSymbol = string;

export interface SymbolMapper {
  toProviderSymbol(input: StockIdentity, providerId: MarketProviderId): ProviderSymbol;
  fromProviderSymbol(providerSymbol: ProviderSymbol, providerId: MarketProviderId): StockIdentity;
}
```

### 5.4 StockIdentity

```ts
export type StockIdentity = {
  market: MarketType;
  symbol: string;
};
```

### 5.5 Sina 映射建议

| App Market | 用户输入 | Sina 请求代码 | 示例 |
|---|---:|---|---|
| SH | 600000 | sh600000 | sh600000 |
| SZ | 000001 | sz000001 | sz000001 |
| ETF | 510300 | sh510300 / sz159915 | sh510300 |
| HK | 00700 | hk00700 | hk00700 |
| US | AAPL | gb_aapl 或其他新浪美股格式 | gb_aapl |

注意：ETF 需要根据代码判断交易所。通常：

- `51xxxx` / `58xxxx` 多为 SH ETF。
- `15xxxx` / `16xxxx` 多为 SZ ETF。

### 5.6 Tencent 映射建议

| App Market | 用户输入 | Tencent 请求代码 | 示例 |
|---|---:|---|---|
| SH | 600000 | sh600000 | sh600000 |
| SZ | 000001 | sz000001 | sz000001 |
| ETF | 510300 | sh510300 / sz159915 | sh510300 |
| HK | 00700 | hk00700 或 r_hk00700 | hk00700 |
| US | AAPL | usAAPL / s_usAAPL 视接口类型而定 | usAAPL |

MVP 可优先完整支持 A 股与 ETF。港股、美股先预留类型与 UI，实际接入时按 Provider 能力逐步完善。

---

## 6. 统一行情数据模型

### 6.1 NormalizedQuote

UI 只消费该结构。

```ts
export type QuoteStatus = "ok" | "stale" | "not_found" | "error";

export type NormalizedQuote = {
  market: MarketType;
  symbol: string;
  providerSymbol: string;
  providerId: MarketProviderId;

  name: string;
  price: number | null;
  previousClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;

  changeAmount: number | null;
  changePercent: number | null;

  volume: number | null;
  turnoverAmount: number | null;

  currency?: string;
  tradingDate?: string;
  tradingTime?: string;
  updatedAt: string;

  status: QuoteStatus;
  raw?: string;
  errorMessage?: string;
};
```

### 6.2 字段说明

| 字段 | 类型 | 说明 |
|---|---|---|
| market | MarketType | App 内部市场类型 |
| symbol | string | 用户输入的股票代码 |
| providerSymbol | string | 实际请求 API 使用的代码 |
| providerId | MarketProviderId | 数据源 |
| name | string | 股票名称 |
| price | number \| null | 当前价 |
| previousClose | number \| null | 昨收 |
| open | number \| null | 今开 |
| high | number \| null | 最高 |
| low | number \| null | 最低 |
| changeAmount | number \| null | 涨跌额 |
| changePercent | number \| null | 涨跌幅，单位为百分比数字，例如 2.34 |
| volume | number \| null | 成交量 |
| turnoverAmount | number \| null | 成交额 |
| tradingDate | string \| undefined | API 返回的交易日期 |
| tradingTime | string \| undefined | API 返回的交易时间 |
| updatedAt | string | App 获取并解析成功的本地时间 |
| status | QuoteStatus | 行情状态 |
| raw | string \| undefined | 调试用原始返回片段，不进入普通 UI |
| errorMessage | string \| undefined | 错误说明 |

---

## 7. MarketDataProvider 接口

### 7.1 Provider 能力描述

```ts
export type ProviderCapability = {
  supportsBatch: boolean;
  supportsAStock: boolean;
  supportsETF: boolean;
  supportsHK: boolean;
  supportsUS: boolean;
  supportsIndex?: boolean;
  supportsRealtime: boolean;
  requiresApiKey: boolean;
  unofficial: boolean;
};
```

### 7.2 Provider 健康状态

```ts
export type ProviderHealthStatus = "healthy" | "degraded" | "offline" | "unknown";

export type ProviderHealth = {
  providerId: MarketProviderId;
  status: ProviderHealthStatus;
  latencyMs?: number;
  checkedAt: string;
  message?: string;
};
```

### 7.3 Provider 接口

```ts
export interface MarketDataProvider {
  id: MarketProviderId;
  name: string;
  capability: ProviderCapability;

  getQuote(input: StockIdentity): Promise<NormalizedQuote>;
  getQuotes(inputs: StockIdentity[]): Promise<NormalizedQuote[]>;
  healthCheck(): Promise<ProviderHealth>;
}
```

---

## 8. MarketService 设计

MarketService 是 UI 与 Provider 之间的唯一入口。

### 8.1 职责

1. 读取用户当前选择的 Provider。
2. 批量请求所有股票卡片行情。
3. 按 `maxBatchSize` 分批。
4. 处理 Provider 超时、失败、解析错误。
5. 根据设置尝试 fallback Provider。
6. 合并上一笔缓存，避免 UI 闪空。
7. 输出统一的 Quote Map 给 Quote Store。

### 8.2 接口设计

```ts
export interface MarketService {
  getActiveProvider(): MarketDataProvider;
  setActiveProvider(providerId: MarketProviderId): Promise<void>;
  listProviders(): MarketProviderDescriptor[];
  refreshQuotes(inputs: StockIdentity[]): Promise<QuoteRefreshResult>;
  healthCheck(providerId?: MarketProviderId): Promise<ProviderHealth[]>;
}
```

### 8.3 Provider 描述

```ts
export type MarketProviderDescriptor = {
  id: MarketProviderId;
  name: string;
  description: string;
  capability: ProviderCapability;
  enabled: boolean;
};
```

### 8.4 刷新结果

```ts
export type QuoteRefreshResult = {
  providerId: MarketProviderId;
  requested: number;
  succeeded: number;
  failed: number;
  quotes: NormalizedQuote[];
  errors: QuoteError[];
  startedAt: string;
  finishedAt: string;
};

export type QuoteError = {
  market: MarketType;
  symbol: string;
  providerId: MarketProviderId;
  code: "timeout" | "network" | "parse_error" | "not_found" | "unsupported_market" | "unknown";
  message: string;
};
```

---

## 9. Provider 切换逻辑

### 9.1 用户切换数据源

设置页应提供：

```text
行情数据源：
[ Tencent ] [ Sina ] [ Mock ]
```

切换后：

1. 保存 `activeProviderId` 到本地配置。
2. 立即触发一次 `refreshQuotes`。
3. 顶部栏和底部状态栏显示当前数据源。
4. 如果新数据源失败，显示错误状态，不自动改回旧源，除非用户启用 fallback。

### 9.2 自动 fallback

当 active provider 请求失败时：

```text
Tencent failed → try Sina → try Mock/cache
```

规则：

1. 只有 `enableFallback = true` 时启用。
2. fallback 成功时，Quote 的 `providerId` 应标记为实际来源。
3. 状态栏应显示：

```text
数据源：Tencent，备用源：Sina 生效
```

4. fallback 失败时，保留上一笔缓存并将卡片标记为 stale。

---

## 10. SinaProvider 设计

### 10.1 请求格式

```text
GET https://hq.sinajs.cn/list={symbols}
```

示例：

```text
https://hq.sinajs.cn/list=sh600000,sz000001,sh510300
```

### 10.2 请求头建议

部分环境可能需要：

```http
Referer: https://finance.sina.com.cn/
User-Agent: Mozilla/5.0
```

### 10.3 返回格式

```text
var hq_str_sh600000="股票名称,今日开盘价,昨日收盘价,当前价格,今日最高价,今日最低价,...,日期,时间,...";
```

### 10.4 A 股常用字段映射

| Index | 字段 | NormalizedQuote |
|---:|---|---|
| 0 | 股票名称 | name |
| 1 | 今开 | open |
| 2 | 昨收 | previousClose |
| 3 | 当前价 | price |
| 4 | 最高 | high |
| 5 | 最低 | low |
| 8 | 成交量 | volume |
| 9 | 成交额 | turnoverAmount |
| 30 | 日期 | tradingDate |
| 31 | 时间 | tradingTime |

涨跌额、涨跌幅可由 `price` 与 `previousClose` 计算：

```ts
changeAmount = price - previousClose;
changePercent = previousClose > 0 ? (changeAmount / previousClose) * 100 : null;
```

### 10.5 解析注意事项

1. 返回可能为空字符串。
2. 停牌或非交易时间价格可能不更新。
3. 不同市场字段长度可能不同。
4. 解析时必须检查字段数量。
5. 数字解析失败时返回 `null`，不要抛出导致整批失败。

---

## 11. TencentProvider 设计

### 11.1 请求格式

```text
GET https://qt.gtimg.cn/q={symbols}
```

示例：

```text
https://qt.gtimg.cn/q=sh600000,sz000001,sh510300
```

### 11.2 返回格式

```text
v_sh600000="...~股票名称~股票代码~当前价~昨收~今开~成交量~...";
```

腾讯接口通常使用 `~` 分隔字段。

### 11.3 A 股常用字段映射建议

常见社区映射如下，实际实现需结合当前返回样本校验：

| Index | 字段 | NormalizedQuote |
|---:|---|---|
| 1 | 股票名称 | name |
| 2 | 股票代码 | symbol |
| 3 | 当前价 | price |
| 4 | 昨收 | previousClose |
| 5 | 今开 | open |
| 30 | 时间戳/更新时间 | tradingDate/tradingTime 或 raw time |
| 31 | 涨跌额 | changeAmount |
| 32 | 涨跌幅 | changePercent |
| 33 | 最高 | high |
| 34 | 最低 | low |
| 36 | 成交量 | volume |
| 37 | 成交额 | turnoverAmount |

### 11.4 解析注意事项

1. 腾讯返回字段多，且部分字段含义依赖社区文档。
2. 不同市场、不同接口前缀字段可能不同。
3. 对核心字段建立单元测试样本。
4. 不要依赖所有字段都存在。
5. 解析失败时返回单只股票错误，不要影响整批股票。

---

## 12. MockProvider 设计

MockProvider 用于：

1. UI 原型开发。
2. API 源失败时兜底。
3. 离线开发。
4. 自动化测试。

### 12.1 要求

```ts
export class MockProvider implements MarketDataProvider {
  id = "mock" as const;
  name = "Mock";
  capability = {
    supportsBatch: true,
    supportsAStock: true,
    supportsETF: true,
    supportsHK: true,
    supportsUS: true,
    supportsRealtime: false,
    requiresApiKey: false,
    unofficial: false,
  };
}
```

### 12.2 Mock 数据规则

1. 价格可轻微随机波动。
2. 同一股票名称应稳定。
3. 生成的涨跌幅应符合红涨绿跌展示。
4. 保留三花智控、中国长城、纳指 ETF、中际旭创等示例数据。

---

## 13. 数据缓存与 stale 策略

### 13.1 缓存结构

```ts
export type QuoteCacheItem = {
  identity: StockIdentity;
  quote: NormalizedQuote;
  cachedAt: string;
};
```

### 13.2 缓存规则

1. 每次成功解析 quote 后更新内存缓存。
2. 可选：将最近一笔 quote 写入 SQLite。
3. API 失败时，优先展示上一笔缓存。
4. 如果缓存超过 `staleAfterMs`，卡片状态标记 stale。
5. stale 不等于删除，也不等于价格无效。

---

## 14. 股票卡片状态与计划价

### 14.1 卡片状态

```ts
export type StockCardComputedStatus =
  | "watching"
  | "near_buy_price"
  | "near_sell_price"
  | "stale"
  | "error";
```

### 14.2 状态显示规则

| 状态 | 文案 | 颜色 |
|---|---|---|
| watching | 观察中 | 灰色 |
| near_buy_price | 接近买入价 | 绿色 |
| near_sell_price | 接近卖出价 | 红色 |
| stale | 数据延迟 | 灰色/黄色 |
| error | 数据异常 | 灰色/红色 |

### 14.3 接近计划价计算

```ts
export function isNearPrice(currentPrice: number, targetPrice: number, threshold = 0.01) {
  return Math.abs(currentPrice - targetPrice) / targetPrice <= threshold;
}
```

默认阈值：1%。

优先级：

```text
error > stale > near_sell_price > near_buy_price > watching
```

说明：

- 涨跌颜色：仍使用中国习惯，红涨绿跌。
- 状态徽标颜色：接近卖出价红色，接近买入价绿色，观察中灰色。
- 计划买入 / 计划卖出只是个人提醒价，不是交易指令。

---

## 15. 错误处理规范

### 15.1 错误分类

```ts
export type MarketDataErrorCode =
  | "timeout"
  | "network"
  | "http_error"
  | "empty_response"
  | "parse_error"
  | "not_found"
  | "unsupported_market"
  | "rate_limited"
  | "unknown";
```

### 15.2 UI 表现

| 错误 | UI 行为 |
|---|---|
| timeout | 保留旧价格，显示数据延迟 |
| network | 保留旧价格，状态栏显示网络异常 |
| parse_error | 单卡显示数据异常，不影响其他卡 |
| not_found | 显示未找到，可提示检查市场类型和代码 |
| unsupported_market | 提示当前数据源暂不支持该市场 |
| rate_limited | 降低刷新频率或切换备用源 |

---

## 16. 设置页需求

设置页需要提供 API 源切换能力。

### 16.1 行情数据源设置

```text
行情数据源
当前数据源：[Tencent v]
备用数据源：[Sina, Mock]
启用备用源：[开]
请求超时：[5000 ms]
刷新频率：[3s]
单批最大请求数量：[50]
数据过期阈值：[15s]
```

### 16.2 Provider 状态展示

```text
Tencent    healthy    128ms    支持 A股 / ETF / 港股 / 美股
Sina       healthy    180ms    支持 A股 / ETF / 港股 / 美股
Mock       healthy    0ms      离线模拟源
```

---

## 17. SQLite 建议表结构

### 17.1 market_provider_settings

```sql
CREATE TABLE IF NOT EXISTS market_provider_settings (
  id TEXT PRIMARY KEY,
  active_provider_id TEXT NOT NULL,
  fallback_provider_ids TEXT NOT NULL,
  refresh_interval_ms INTEGER NOT NULL,
  request_timeout_ms INTEGER NOT NULL,
  max_batch_size INTEGER NOT NULL,
  enable_fallback INTEGER NOT NULL,
  enable_cache_fallback INTEGER NOT NULL,
  stale_after_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
```

### 17.2 quote_cache

```sql
CREATE TABLE IF NOT EXISTS quote_cache (
  id TEXT PRIMARY KEY,
  market TEXT NOT NULL,
  symbol TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  quote_json TEXT NOT NULL,
  cached_at TEXT NOT NULL,
  UNIQUE(market, symbol, provider_id)
);
```

---

## 18. 扩展新 Provider 的流程

未来新增 API 源时，只需完成以下步骤：

1. 新增 Provider ID。
2. 实现 `MarketDataProvider`。
3. 实现 SymbolMapper 映射。
4. 实现原始响应 parser。
5. 输出 `NormalizedQuote`。
6. 增加 provider healthCheck。
7. 在 provider registry 注册。
8. 增加最小单元测试样本。
9. 在设置页开放选择。

### 18.1 Provider Registry

```ts
export const marketProviderRegistry: Record<MarketProviderId, MarketDataProvider> = {
  mock: new MockProvider(),
  sina: new SinaProvider(),
  tencent: new TencentProvider(),
};
```

后续扩展：

```ts
marketProviderRegistry.eastmoney = new EastMoneyProvider();
marketProviderRegistry.yahoo = new YahooProvider();
```

---

## 19. 推荐文件结构

```text
src/
  services/
    marketData/
      index.ts
      types.ts
      MarketService.ts
      MarketPollingService.ts
      ProviderRegistry.ts
      SymbolMapper.ts
      cache/
        QuoteCache.ts
      providers/
        MockProvider.ts
        SinaProvider.ts
        TencentProvider.ts
      parsers/
        parseSinaQuote.ts
        parseTencentQuote.ts
      tests/
        sinaParser.test.ts
        tencentParser.test.ts
```

---

## 20. MVP 实现优先级

### P0

1. `MarketDataProvider` interface。
2. `NormalizedQuote` 数据模型。
3. `MockProvider`。
4. `TencentProvider`。
5. `SinaProvider`。
6. 用户可切换 `activeProviderId`。
7. Quote 刷新失败时保留缓存并显示 stale。

### P1

1. Provider 健康检查。
2. 自动 fallback。
3. 设置页 provider 状态展示。
4. 单批最大请求数量控制。

### P2

1. 港股 / 美股字段专项适配。
2. 自定义 API 源。
3. 付费 API Key Provider。
4. 历史 K 线或分时数据。

---

## 21. 安全与合规说明

1. Sina / Tencent 行情接口属于公开网页行情接口的非官方调用方式，不保证长期稳定。
2. 本项目不应承诺数据准确性、连续性或实时性。
3. 本项目不提供交易、自动下单或券商接入能力。
4. API 失败、延迟或字段变化时，必须清楚标记数据状态。
5. UI 中应避免暗示这是官方行情终端或交易终端。

---

## 22. 参考资料

- 新浪财经行情中心：https://gu.sina.cn/
- 新浪财经实时报价接口社区说明：https://github.com/HarrisonXi/AStock/blob/master/%E5%AE%9E%E6%97%B6%E8%A1%8C%E6%83%85API.md
- 腾讯证券行情中心：https://stockapp.finance.qq.com/
- 腾讯 HTTP 行情接口社区示例：https://qt.gtimg.cn/q=sh600000
- 腾讯字段社区说明示例：https://xueqiu.com/8419566813/129726623
- AKShare 股票数据文档：https://akshare.akfamily.xyz/data/stock/stock.html

---

## 23. 给 Codex 的实现提醒

实现时不要把 Sina/Tencent 字段解析逻辑写进 React 页面。

必须遵守：

```text
UI → QuoteStore → MarketService → MarketDataProvider → Provider Parser
```

不要为了快而直接在卡片组件里 fetch 行情。否则未来无法扩展 API 源，也无法做失败降级。

## 24. 公司信息数据源边界

公司资讯、公司公告和研究报告不属于实时行情或图表能力，不扩展 `MarketDataProvider`。应使用独立的公司信息服务，并转换为 Provider 无关的领域快照：

```text
CompanyInformationService
  -> provider-specific HTML or JSON parser
  -> per-provider/per-symbol/per-kind cache
  -> CompanyInformationSnapshot
  -> Company information page
  -> AiNewsSnapshot (Sina)
```

从股票卡片右键菜单选择「信息汇总」，进入主窗口独立页。顶部数据源可选新浪财经、东方财富、腾讯财经或同花顺，三类列表一起切换，选择记在本机。进入页面读取一次数据。页面可见且全局自动刷新开启时按全局间隔更新；关闭自动刷新时使用页内「刷新」。页面退出即停止定时刷新。每列按发布日期从新到旧最多显示 20 条，底部「查看全部」打开当前来源的列表页。选股资料和 AI 输入继续使用新浪路径，每类最多 10 条。

- 东方财富读取个股页使用的 `np-listapi.eastmoney.com` 资讯、`np-anotice-stock.eastmoney.com` 公告及 `reportapi.eastmoney.com` 研报接口，研报查询近一年，每类最多 20 条。
- 腾讯财经读取 `gu.qq.com` 个股页使用的 `proxy.finance.qq.com` 端点，资讯和公告通过 `news/info/search` 的不同类型请求，研报通过 `app/investRate/getReport` 获取。每类最多 20 条，详情链接沿用该平台个股页的路由。
- 同花顺资讯读取 `news.10jqka.com.cn/timeline_web/web/v1/news/list/`，公告和研报分别读取 `stockpage.10jqka.com.cn/stock_page/api/v1/stockpage/notices` 和 `/stock_page/api/v1/stockpage/reports`。采用沪市 `marketId=17`、深市 `marketId=33`，公告使用全类别 `noticeCategory=all`，各列表最多 20 条。发布日期按中国标准时间展示。
- 2026-11-20 以沪电股份验证了东方财富、腾讯财经与同花顺的三类响应及各类首条详情链接返回 HTTP 200。

缓存按来源、市场、代码和资料类别隔离。每类快照独立记录 `state`、`fetchedAt` 和错误。强制刷新失败时显示该来源的最后有效缓存，并在生成 AI 输入时冻结 `cached` 状态。新版分析报告以请求侧持久化的快照为权威，模型输出不得覆盖；旧报告仅在持久化快照缺失或损坏时使用模型快照兼容回退。

「AI 标记」使用股票分析模块当前解析出的模型，按批提交股票市场和代码、资料类型、标题及摘要。标记及理由按股票和条目保存在应用本地数据库中，旧版页面缓存会在首次打开该股票的信息汇总时导入，刷新和切换来源后复用可匹配的成功结果。模型返回 JSON 空值 `null` 或字符串 `"null"` 时，该条目保留空心圆，同批有效标记照常保存。
