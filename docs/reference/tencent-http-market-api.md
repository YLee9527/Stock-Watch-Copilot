# 腾讯 HTTP 行情接口可用性调研与 API 文档

> 适用状态：历史接口调研与接入参考。保留原更新时间及建议，不保证当前接口可用，也不代表所有示例均已接入；当前边界见[Provider 架构](../architecture/market-data-providers.md)。

> 项目：Stock Watch Copilot  
> 文档类型：行情数据源调研 / API 接入说明  
> 更新时间：2026-06-02  
> 结论等级：可作为 MVP 的非官方行情源候选；不建议作为唯一生产级数据源。

---

## 1. 调研结论

腾讯 HTTP 行情接口可以作为 Stock Watch Copilot 第一阶段的轻量行情数据源，用于获取 A 股、ETF、港股、美股等标的的实时或准实时快照数据。它的优势是请求简单、无需 API Key、支持批量查询、字段覆盖盯盘卡片所需的核心数据；缺点是它不是官方开放 API，字段定义依赖社区文档和逆向经验，接口稳定性、频率限制、授权边界都不可完全保证。

### 1.1 是否可用

| 维度 | 结论 |
|---|---|
| A 股实时行情 | 可用，常见格式为 `sh600000` / `sz000001` |
| ETF 行情 | 可用，场内 ETF 通常也走 `sh` / `sz` 前缀 |
| 港股行情 | 社区资料显示可用，常见格式包括 `hk00700` 或 `r_hk00700`，需实测确认最终采用格式 |
| 美股行情 | 社区资料较少，常见尝试格式包括 `usAAPL`，需实测确认 |
| 批量查询 | 可用，多个代码用英文逗号分隔 |
| 返回格式 | 非 JSON，返回 JavaScript 变量字符串，需要自行解析 |
| 编码 | 多数资料和示例建议按 GBK / GB2312 处理中文 |
| API Key | 不需要 |
| 官方稳定承诺 | 无 |
| 商业使用风险 | 存在，需要谨慎评估 |

### 1.2 对 Stock Watch Copilot 的建议

第一版可以接入腾讯接口作为 `TencentMarketProvider`，但架构上必须保留 Provider 抽象，不要把业务逻辑绑定死在腾讯接口字段上。

推荐数据源策略：

```text
开发 / MVP：TencentMarketProvider + MockMarketProvider
后续增强：SinaMarketProvider / YahooFinanceProvider / 付费行情源 Provider
生产发布：至少提供数据源切换与失败回退
```

---

## 2. 接口概览

腾讯行情接口常见基础地址有两个：

```text
https://qt.gtimg.cn/q=
https://sqt.gtimg.cn/q=
```

社区文档中也能看到 HTTP 版本：

```text
http://qt.gtimg.cn/q=
```

为了 macOS App 的网络安全和现代系统兼容性，建议优先使用 HTTPS：

```text
https://qt.gtimg.cn/q={query}
```

或：

```text
https://sqt.gtimg.cn/q={query}
```

---

## 3. 标的代码格式

### 3.1 A 股 / 场内 ETF

| 市场 | 前缀 | 示例 | 说明 |
|---|---:|---|---|
| 上海证券交易所 | `sh` | `sh600000` | 6 开头股票通常为上交所 |
| 深圳证券交易所 | `sz` | `sz000001` | 0 / 2 / 3 开头通常为深交所 |
| 上交所 ETF | `sh` | `sh510300` | 沪深 300 ETF 示例 |
| 深交所 ETF | `sz` | `sz159915` | 创业板 ETF 示例 |

### 3.2 港股

社区资料出现过两种格式：

```text
hk00700
r_hk00700
```

建议在实现时将港股格式做成可配置映射，并通过实际请求确认当前可用格式。

### 3.3 美股

社区资料中常见写法包括：

```text
usAAPL
usNVDA
usMSFT
```

美股字段可能与 A 股字段不完全一致，建议单独实现解析分支，避免直接复用 A 股字段表。

---

## 4. 请求方式

### 4.1 单只股票查询

```http
GET https://qt.gtimg.cn/q=sz002050
```

### 4.2 多只股票批量查询

```http
GET https://qt.gtimg.cn/q=sz002050,sh510300,sz300308
```

返回结果通常是多段 JavaScript 变量声明：

```javascript
v_sz002050="...";
v_sh510300="...";
v_sz300308="...";
```

### 4.3 简要行情查询

简要行情可在代码前加 `s_`：

```http
GET https://qt.gtimg.cn/q=s_sz002050
```

简要行情字段少，适合只展示名称、价格、涨跌额、涨跌幅、成交量、成交额等核心数据。

### 4.4 盘口 / 资金流等扩展接口

社区资料中还有：

```text
ff_sz000858    资金流向
s_pksz000858   盘口分析
```

Stock Watch Copilot 第一版不建议接入这些扩展接口，避免增加解析复杂度。

---

## 5. 请求头建议

虽然该接口多数情况下可以直接访问，但为了提升稳定性，建议模拟腾讯财经页面来源。

```http
User-Agent: Mozilla/5.0
Referer: https://stockapp.finance.qq.com/
Accept: */*
```

在 Tauri / Rust 中请求时建议设置：

```rust
let client = reqwest::Client::builder()
    .user_agent("Mozilla/5.0")
    .build()?;

let response = client
    .get(url)
    .header("Referer", "https://stockapp.finance.qq.com/")
    .send()
    .await?;
```

---

## 6. 返回格式

### 6.1 完整行情格式

完整行情返回值通常是：

```javascript
v_sz002050="51~三花智控~002050~44.57~43.55~43.60~...";
```

解析步骤：

1. 按 `;` 拆分多只股票。
2. 对每一段提取 `"..."` 中的内容。
3. 使用 `~` 分割字段。
4. 按字段下标映射为统一 Quote 模型。

### 6.2 简要行情格式

简要接口示例格式：

```javascript
v_s_sz000858="51~五粮液~000858~27.78~0.18~0.65~417909~116339~~1054.52";
```

常见字段：

| 下标 | 字段 | 说明 |
|---:|---|---|
| 0 | unknown | 未知 / 类型标识 |
| 1 | name | 股票名称 |
| 2 | code | 股票代码 |
| 3 | price | 当前价格 |
| 4 | change_amount | 涨跌额 |
| 5 | change_percent | 涨跌幅百分比 |
| 6 | volume_lot | 成交量，单位：手 |
| 7 | amount_wan | 成交额，单位：万元 |
| 8 | empty | 空字段 |
| 9 | market_cap | 总市值，社区资料字段含义 |

---

## 7. 完整行情字段映射：A 股常用字段

完整接口返回字段较多，以下为 Stock Watch Copilot MVP 建议使用的核心字段。

| 下标 | 字段名 | 说明 | App 用途 |
|---:|---|---|---|
| 1 | name | 股票名称 | 股票卡片标题 |
| 2 | code | 股票代码 | 股票卡片副标题 |
| 3 | price | 当前价 | 主价格 |
| 4 | previous_close | 昨收 | 涨跌计算 / 展开详情 |
| 5 | open | 今开 | 展开详情 |
| 6 | volume_lot | 成交量，单位：手 | 可选展示 |
| 30 | datetime | 行情时间 | 更新时间 |
| 31 | change_amount | 涨跌额 | 卡片颜色 / 展开详情 |
| 32 | change_percent | 涨跌幅百分比 | 默认卡片主字段 |
| 33 | high | 今日最高 | 展开详情 |
| 34 | low | 今日最低 | 展开详情 |
| 36 | volume_lot_2 | 成交量，单位：手 | 与字段 6 可能重复，需实测取舍 |
| 37 | amount_wan | 成交额，单位：万元 | 展开详情 / 卡片扩展 |
| 38 | turnover_rate | 换手率 | 展开详情 |
| 39 | pe | 市盈率 | 可选 |
| 43 | amplitude | 振幅 | 可选 |
| 44 | circulating_market_cap | 流通市值 | 可选 |
| 45 | total_market_cap | 总市值 | 可选 |
| 46 | pb | 市净率 | 可选 |
| 47 | limit_up | 涨停价 | 可选 |
| 48 | limit_down | 跌停价 | 可选 |

> 注意：字段表来自社区文档和历史样例，腾讯没有提供正式稳定契约。实现时必须容忍字段缺失、字段为空、字段数量变化。

---

## 8. Stock Watch Copilot 内部统一数据模型

建议不要在 UI 层直接使用腾讯字段下标，而是解析为统一模型。

```ts
export type MarketType = "SZ" | "SH" | "HK" | "US" | "ETF";

export type StockQuote = {
  provider: "tencent";
  market: MarketType;
  symbol: string;
  providerSymbol: string;

  name: string;
  price: number | null;
  changeAmount: number | null;
  changePercent: number | null;

  previousClose?: number | null;
  open?: number | null;
  high?: number | null;
  low?: number | null;

  volumeLot?: number | null;
  amountWan?: number | null;
  turnoverRate?: number | null;
  amplitude?: number | null;

  quoteTime?: string | null;
  receivedAt: string;

  isStale: boolean;
  raw?: string;
};
```

---

## 9. Provider 设计

### 9.1 接口定义

```ts
export interface MarketDataProvider {
  id: string;
  name: string;

  getQuote(input: QuoteRequest): Promise<StockQuote>;
  getQuotes(inputs: QuoteRequest[]): Promise<StockQuote[]>;
  getProviderStatus(): Promise<ProviderStatus>;
}

export type QuoteRequest = {
  market: "SZ" | "SH" | "HK" | "US" | "ETF";
  symbol: string;
};

export type ProviderStatus = {
  available: boolean;
  latencyMs?: number;
  lastCheckedAt: string;
  message?: string;
};
```

### 9.2 腾讯 Provider 编码映射

```ts
function toTencentSymbol(market: MarketType, symbol: string): string {
  switch (market) {
    case "SH":
      return `sh${symbol}`;
    case "SZ":
      return `sz${symbol}`;
    case "ETF":
      // ETF 建议在新增股票时要求用户选择 SH / SZ，或根据代码前缀推断。
      return inferEtfTencentSymbol(symbol);
    case "HK":
      return `hk${symbol.padStart(5, "0")}`;
    case "US":
      return `us${symbol.toUpperCase()}`;
  }
}
```

ETF 推断建议：

```ts
function inferEtfTencentSymbol(symbol: string): string {
  if (symbol.startsWith("5")) return `sh${symbol}`;
  if (symbol.startsWith("1")) return `sz${symbol}`;
  return `sh${symbol}`;
}
```

---

## 10. 解析逻辑示例

### 10.1 TypeScript 解析示例

```ts
export function parseTencentQuote(rawLine: string): StockQuote | null {
  const match = rawLine.match(/^v_([^=]+)="(.*)";?$/);
  if (!match) return null;

  const providerSymbol = match[1];
  const payload = match[2];
  const parts = payload.split("~");

  if (parts.length < 6) return null;

  return {
    provider: "tencent",
    market: inferMarketFromProviderSymbol(providerSymbol),
    symbol: parts[2] ?? "",
    providerSymbol,
    name: parts[1] ?? "",
    price: toNumber(parts[3]),
    previousClose: toNumber(parts[4]),
    open: toNumber(parts[5]),
    volumeLot: toNumber(parts[6]),
    quoteTime: parts[30] ?? null,
    changeAmount: toNumber(parts[31]),
    changePercent: toNumber(parts[32]),
    high: toNumber(parts[33]),
    low: toNumber(parts[34]),
    amountWan: toNumber(parts[37]),
    turnoverRate: toNumber(parts[38]),
    amplitude: toNumber(parts[43]),
    receivedAt: new Date().toISOString(),
    isStale: false,
    raw: payload,
  };
}

function toNumber(value: string | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
```

### 10.2 Rust 请求示例

```rust
use reqwest::header::{HeaderMap, HeaderValue, REFERER, USER_AGENT};

pub async fn fetch_tencent_quotes(symbols: Vec<String>) -> anyhow::Result<String> {
    let query = symbols.join(",");
    let url = format!("https://qt.gtimg.cn/q={}", query);

    let mut headers = HeaderMap::new();
    headers.insert(USER_AGENT, HeaderValue::from_static("Mozilla/5.0"));
    headers.insert(REFERER, HeaderValue::from_static("https://stockapp.finance.qq.com/"));

    let client = reqwest::Client::new();
    let bytes = client
        .get(url)
        .headers(headers)
        .send()
        .await?
        .bytes()
        .await?;

    // 中文字段通常需要按 GBK 解码；Rust 可使用 encoding_rs。
    let (text, _, _) = encoding_rs::GBK.decode(&bytes);
    Ok(text.into_owned())
}
```

---

## 11. 刷新频率与限流建议

腾讯接口没有公开正式限流规则。社区经验通常建议不要高频无限制请求，否则可能触发 IP 限制。

对 Stock Watch Copilot 的建议：

| 场景 | 建议 |
|---|---|
| 默认刷新频率 | 3 秒 |
| 最低刷新间隔 | 不低于 1 秒 |
| 单次批量数量 | 20～50 只为宜；上限可配置为 100 |
| 失败重试 | 指数退避，避免连续轰炸 |
| 非交易时段 | 自动降频到 30～60 秒，或暂停 |
| App 后台 / 窗口隐藏 | 自动降频 |

建议实现批量请求队列：

```text
所有股票卡片 → 按 providerSymbol 分组 → 每批最多 50 个 → 间隔请求 → 合并结果
```

---

## 12. 错误处理

### 12.1 常见错误

| 错误 | 可能原因 | 处理方式 |
|---|---|---|
| DNS / 网络失败 | 用户网络异常 | 使用上一次缓存，标记 `stale` |
| HTTP 非 200 | 接口临时不可用 | 重试 + 降频 |
| 返回空字符串 | 代码错误 / 市场前缀错误 | 标记 `symbol_not_found` |
| 字段数量不足 | 接口格式变化 | 标记 `parse_error` |
| 中文乱码 | 编码处理错误 | 使用 GBK / GB18030 解码 |
| 涨跌字段为空 | 非交易时段或标的停牌 | 保留价格，状态显示数据延迟 |

### 12.2 UI 状态映射

| Provider 状态 | 股票卡片状态 |
|---|---|
| 正常返回 | 正常计算状态 |
| 当前价格接近计划买入价 | 接近买入价，绿色 badge |
| 当前价格接近计划卖出价 | 接近卖出价，红色 badge |
| 数据过期 | 数据延迟，灰色 badge |
| 解析失败 | 数据异常，灰色 / 警告 badge |

---

## 13. 计划价格状态计算

Stock Watch Copilot 中，计划买入价 / 计划卖出价只是提醒价格，不是交易动作。

```ts
export type StockCardStatus =
  | "watching"
  | "near_buy_price"
  | "near_sell_price"
  | "stale"
  | "error";

export function getStockCardStatus(params: {
  currentPrice: number | null;
  plannedBuyPrice?: number | null;
  plannedSellPrice?: number | null;
  thresholdPercent?: number;
}): StockCardStatus {
  const {
    currentPrice,
    plannedBuyPrice,
    plannedSellPrice,
    thresholdPercent = 1,
  } = params;

  if (!currentPrice) return "stale";

  const threshold = thresholdPercent / 100;

  if (
    plannedBuyPrice &&
    Math.abs(currentPrice - plannedBuyPrice) / plannedBuyPrice <= threshold
  ) {
    return "near_buy_price";
  }

  if (
    plannedSellPrice &&
    Math.abs(currentPrice - plannedSellPrice) / plannedSellPrice <= threshold
  ) {
    return "near_sell_price";
  }

  return "watching";
}
```

颜色规则：

| 状态 | 文案 | 颜色 |
|---|---|---|
| `watching` | 观察中 | 灰色 |
| `near_buy_price` | 接近买入价 | 绿色 |
| `near_sell_price` | 接近卖出价 | 红色 |
| `stale` | 数据延迟 | 灰色 |
| `error` | 数据异常 | 灰色 / 橙色 |

注意：涨跌幅颜色仍按中国习惯：红涨绿跌；计划价状态颜色按提醒语义：接近买入价绿色，接近卖出价红色。

---

## 14. 合规与风险说明

腾讯行情接口属于非官方公开 HTTP 接口，使用时需要注意：

1. 没有正式 SLA。
2. 字段结构可能变化。
3. 可能存在访问频率限制。
4. 商业发布前需要评估数据授权问题。
5. 不应在产品文案中宣称“官方腾讯行情源”。
6. 不应将其作为唯一数据源。
7. 应在设置中显示数据源说明与免责声明。

建议 App 内说明：

```text
行情数据仅用于个人盯盘参考，不构成投资建议。数据可能延迟、缺失或出现错误，请以交易所、券商或正式授权行情源为准。
```

---

## 15. 推荐接入方案

### 15.1 MVP 接入范围

第一阶段只接：

- A 股个股
- 场内 ETF
- 简单港股 / 美股实验支持，标记 beta

第一阶段只使用字段：

- 名称
- 代码
- 当前价
- 涨跌额
- 涨跌幅
- 更新时间

### 15.2 第二阶段再扩展

- 今开
- 昨收
- 最高
- 最低
- 成交额
- 成交量
- 换手率
- 振幅

### 15.3 不建议第一阶段接入

- 五档盘口
- 逐笔成交
- 资金流向
- K 线
- 财务指标
- 自动交易

---

## 16. 参考资料

1. GitHub: Flying9001/stock-alert, `stock_api_tencent.md`，包含 `sqt.gtimg.cn/q=`、批量查询和常用字段下标说明。  
   https://github.com/Flying9001/stock-alert/blob/master/doc/stock_api_tencent.md

2. 码农网技术杂谈：腾讯行情接口字段说明，包含完整行情字段、资金流向、盘口分析、简要接口字段。  
   https://www.itsvse.com/thread-10914-1-1.html

3. 腾讯证券行情中心，社区文档建议作为 Referer。  
   https://stockapp.finance.qq.com/

4. 知乎专栏：腾讯 HTTP 股票行情接口调研文章，提示高频请求可能被封 IP，应控制调用频率。  
   https://zhuanlan.zhihu.com/p/1938025669129929523

---

## 17. 最终建议

对 Stock Watch Copilot 来说，腾讯 HTTP 行情接口适合做 MVP 的默认行情源之一，但必须满足以下工程约束：

1. 通过 `MarketDataProvider` 抽象接入。
2. 所有字段解析集中在 `TencentMarketProvider` 内。
3. UI 只使用统一 `StockQuote` 模型。
4. 请求失败时保留缓存并标记数据延迟。
5. 默认 3 秒刷新，失败后自动降频。
6. 支持切换 Mock / Tencent / Sina / 其他 Provider。
7. App 内明确提示行情仅供参考。

结论：

```text
腾讯 HTTP 行情接口：可用于 MVP，谨慎用于正式产品；适合轻量盯盘，不适合高可靠交易级行情。
```


## 卡片分时分钟序列（实现扩展）

首先请求 `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=<providerSymbol>`；分钟响应缺失、日期非当天或收盘数据未完整时，尝试同源 `/appstock/app/day/query?code=<providerSymbol>`，通过 Rust 通用行情传输发起；符号沿用腾讯 Provider 映射。日内备用接口允许 `data[providerSymbol].data` 为按日期组织的数组，优先选择当前市场本地交易日记录。适配器预期 `code=0`，读取 `data[providerSymbol].data.date`（`YYYYMMDD` 或 `YYYY-MM-DD`）和 `.data.data` 的 `HHmm price volume` 字符串数组；昨收读取 `data[providerSymbol].qt[providerSymbol][4]`，缺失时保留为空。成交量保留供应商值，不另行推断其累计/增量口径。

解析器校验日期、时间与正价格，将市场本地时间转为 UTC，并对重复分钟保留最后一个点；不填补未来数据。请求可使用沪深北、ETF、港股和美股符号，具体标的是否返回有效分时由上游决定。当前验证依据是固定响应样本和模拟传输测试，尚未完成这些市场的真实联网验收；该接口属于非官方稳定开放 API，不保证可用性或字段稳定。

## 不复权日 K、周 K 和月 K（已接入）

A 股和场内 ETF 的 K 线请求使用 `https://web.ifzq.gtimg.cn/appstock/app/kline/kline`，例如参数 `param=sz300910,day,,,3`。周 K 用 `week`，月 K 用 `month`。读取 `data.<证券代码>.<周期>` 中的日期、开盘、收盘、最高、最低、成交量，成交量从手转为股。瑞丰新材用于日 K 与分时样本验证，沪电股份用于周 K 与月 K 样本验证。选择腾讯作为 K 线源时，可配置新浪或东方财富作为分钟周期备用来源。
