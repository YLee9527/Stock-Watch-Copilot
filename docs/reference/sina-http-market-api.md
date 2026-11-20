# 新浪财经个股页可用接口文档

> 适用状态：接口调研与接入参考，含后续扩展章节。“已验证”仅指原始调研，未在本轮重新联网验证；当前接入边界见[Provider 架构](../architecture/market-data-providers.md)。

目标页面：

```text
https://finance.sina.com.cn/realstock/company/sh601318/nc.shtml
```

标的：

```text
中国平安 A 股
symbol = sh601318
stockid = 601318
date = 2026-05-22
```

本文档按一个可落地的数据闭环整理：标的解析、实时行情、K 线、成交明细、大单、分价、基础变量、相关业务页。接口均来自目标页面源码、目标页面加载脚本或其跳转页面。已验证接口会标注“已验证”。

## 1. 通用规则

### 1.1 市场代码

新浪 A 股行情接口使用带市场前缀的代码：

```text
上交所：sh + 6 位代码，例如 sh601318
深交所：sz + 6 位代码，例如 sz000001
```

部分公司资料页使用纯数字 `stockid`：

```text
601318
```

### 1.2 请求头

`hq.sinajs.cn` 对请求头较敏感，建议统一带上：

```bash
Referer: https://finance.sina.com.cn/
User-Agent: Mozilla/5.0
```

### 1.3 编码

部分接口返回 GBK/GB18030 文本，尤其是 `hq.sinajs.cn` 和老的 HTML 页面。命令行可这样转码：

```bash
iconv -f gb18030 -t utf-8
```

JSON 接口通常直接是 UTF-8 或 Unicode escape。

### 1.4 JSONP/JS 变量

新浪很多接口不是纯 JSON，而是 JS 变量：

```js
var hq_str_sh601318="...";
```

处理方式：

1. 按 `var hq_str_${symbol}="` 定位。
2. 去掉前缀和结尾 `";`。
3. 用英文逗号分割字段。
4. 按字段映射解析。

## 2. 闭环流程

推荐采集流程：

```text
输入股票代码/名称
  -> 生成 symbol，例如 sh601318
  -> 拉实时行情 hq.sinajs.cn
  -> 拉 K 线 CN_MarketData.getKLineData
  -> 拉成交明细分页 CN_Transactions.getAllPageTime
  -> 拉成交明细 HTML transHis.php 或页面表格
  -> 拉大单汇总/数量/列表 CN_Bill.*
  -> 拉分价统计 CN_PriceSummarize.getSummarize
  -> 拉 jsvar.js 补充股本、EPS、港股映射等基础变量
```

## 3. 实时行情

### 3.1 A 股实时行情

状态：已验证。

```text
https://hq.sinajs.cn/list=sh601318
```

curl：

```bash
curl -L \
  -H 'Referer: https://finance.sina.com.cn/' \
  -H 'User-Agent: Mozilla/5.0' \
  'https://hq.sinajs.cn/list=sh601318' \
  | iconv -f gb18030 -t utf-8
```

示例返回：

```js
var hq_str_sh601318="中国平安,54.110,53.760,53.680,54.200,53.470,53.680,53.690,66969933,3603724584.000,...,2026-05-22,15:00:03,00,";
```

常用字段映射：

| 下标 | 含义 |
| --- | --- |
| 0 | 股票名称 |
| 1 | 今日开盘价 |
| 2 | 昨日收盘价 |
| 3 | 当前价/最新价 |
| 4 | 今日最高价 |
| 5 | 今日最低价 |
| 6 | 竞买价/买价 |
| 7 | 竞卖价/卖价 |
| 8 | 成交量，单位股 |
| 9 | 成交额，单位元 |
| 10-19 | 买一到买五，量价交替 |
| 20-29 | 卖一到卖五，量价交替 |
| 30 | 日期 |
| 31 | 时间 |
| 32 | 状态码 |

注意：成交量是股，不是手；如果需要手，除以 100。

### 3.2 系统时间

状态：已验证。

```text
https://hq.sinajs.cn/?format=json&list=sys_time
```

curl：

```bash
curl -L \
  -H 'Referer: https://finance.sina.com.cn/' \
  -H 'User-Agent: Mozilla/5.0' \
  'https://hq.sinajs.cn/?format=json&list=sys_time' \
  | iconv -f gb18030 -t utf-8
```

返回：

```js
var hq_json_sys_time=1779444288;
```

## 4. K 线

### 4.1 分钟 K 线

状态：已验证。

```text
https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh601318&scale=5&ma=no&datalen=5
```

参数：

| 参数 | 示例 | 说明 |
| --- | --- | --- |
| symbol | sh601318 | 股票代码 |
| scale | 5 | 分钟 K 用 5、15、30、60；日 K 用 240、周 K 用 1200、月 K 用 7200 |
| ma | no | 均线参数，页面使用 no |
| datalen | 5 | 返回条数 |

curl：

```bash
curl -L 'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh601318&scale=5&ma=no&datalen=5'
```

返回字段：

| 字段 | 含义 |
| --- | --- |
| day | K 线时间 |
| open | 开盘价 |
| high | 最高价 |
| low | 最低价 |
| close | 收盘价 |
| volume | 成交量 |

示例：

```json
[
  {
    "day": "2026-05-22 15:00:00",
    "open": "53.740",
    "high": "53.740",
    "low": "53.680",
    "close": "53.680",
    "volume": "2478900"
  }
]
```

## 5. 成交明细/逐笔

### 5.1 成交明细分页时间轴

状态：已验证。

```text
https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Transactions.getAllPageTime?symbol=sh601318&date=2026-05-22
```

参数：

| 参数 | 示例 | 说明 |
| --- | --- | --- |
| symbol | sh601318 | 股票代码 |
| date | 2026-05-22 | 交易日 |

curl：

```bash
curl -L 'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Transactions.getAllPageTime?symbol=sh601318&date=2026-05-22'
```

返回字段：

```json
{
  "detailPages": [
    {
      "page": 1,
      "begin_ts": "14:56:59",
      "end_ts": "15:00:03"
    }
  ]
}
```

用途：

1. 先取 `detailPages`。
2. 按 `page` 遍历成交明细页面。

### 5.2 成交明细 HTML 页面

状态：已验证为可访问 HTML 页面。

```text
http://market.finance.sina.com.cn/transHis.php?symbol=sh601318&date=2026-05-22&page=1
```

curl：

```bash
curl -L 'http://market.finance.sina.com.cn/transHis.php?symbol=sh601318&date=2026-05-22&page=1' \
  | iconv -f gb18030 -t utf-8
```

说明：

- 返回 HTML，不是 JSON。
- 页面中包含历史成交明细表格。
- 适合用 HTML parser 抽表格。

### 5.3 成交明细页面入口

```text
https://vip.stock.finance.sina.com.cn/quotes_service/view/vMS_tradedetail.php?symbol=sh601318
```

页面脚本：

```text
http://n.sinaimg.cn/finance/deal_detail_20161214/detail_a.js
```

该脚本使用：

```text
/quotes_service/api/json_v2.php/CN_Transactions.getAllPageTime
```

并跳转/拼接：

```text
http://market.finance.sina.com.cn/transHis.php?symbol={symbol}&date={date}&page={page}
```

注意：尝试过 `CN_Transactions.getAllPageDetail`，当前返回 `Service not found`，不作为可用接口。

## 6. 大单

大单页面入口：

```text
https://vip.stock.finance.sina.com.cn/quotes_service/view/cn_bill.php?symbol=sh601318
```

页面脚本：

```text
http://n.sinaimg.cn/finance/cn_bill/dadan20200520.js
```

脚本内服务基地址：

```text
https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php
```

页面默认过滤参数：

```json
{
  "symbol": "sh601318",
  "num": 60,
  "page": 1,
  "sort": "ticktime",
  "asc": 0,
  "volume": 40000,
  "amount": 0,
  "type": 0,
  "day": "2026-05-22"
}
```

### 6.1 大单汇总

状态：已验证。

```text
https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Bill.GetBillSum?symbol=sh601318&num=60&page=1&sort=ticktime&asc=0&volume=40000&amount=0&type=0&day=2026-05-22
```

curl：

```bash
curl -L 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Bill.GetBillSum?symbol=sh601318&num=60&page=1&sort=ticktime&asc=0&volume=40000&amount=0&type=0&day=2026-05-22'
```

返回字段示例：

```json
[
  {
    "symbol": "sh601318",
    "name": "中国平安",
    "opendate": "2026-05-22",
    "minvol": "40000",
    "totalvol": "24531318",
    "totalamt": "1319419552",
    "avgprice": "53.785",
    "kuvolume": "11276468",
    "kuamount": "606671706",
    "kdvolume": "12506750",
    "kdamount": "672445930",
    "stockvol": "66969933",
    "stockamt": "3603724584"
  }
]
```

常用字段：

| 字段 | 含义 |
| --- | --- |
| minvol | 大单阈值 |
| totalvol | 大单总成交量 |
| totalamt | 大单总成交额 |
| avgprice | 大单均价 |
| kuvolume/kuamount | 主动买入方向量/额 |
| kdvolume/kdamount | 主动卖出方向量/额 |
| stockvol/stockamt | 全市场成交量/额 |

### 6.2 大单数量

状态：已验证。

```text
https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Bill.GetBillListCount?symbol=sh601318&num=60&page=1&sort=ticktime&asc=0&volume=40000&amount=0&type=0&day=2026-05-22
```

返回：

```json
"296"
```

### 6.3 大单列表

页面脚本调用：

```text
https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Bill.GetBillList?symbol=sh601318&num=60&page=1&sort=ticktime&asc=0&volume=40000&amount=0&type=0&day=2026-05-22
```

说明：

- 页面脚本明确调用 `CN_Bill.GetBillList`。
- 当前测试参数下返回空数组 `[]`，而 `GetBillListCount` 可返回数量。
- 建议实际使用时按页面行为携带完整参数，并尝试调整 `volume`、`amount`、`type`、`day`。

### 6.4 大单下载页

页面脚本拼接下载地址：

```text
http://vip.stock.finance.sina.com.cn/quotes_service/view/cn_bill_download.php?symbol={symbol}&...
```

用途：

- 可作为 CSV/下载型补充入口。
- 参数由页面脚本根据当前过滤条件拼接。

## 7. 分价统计

页面入口：

```text
https://vip.stock.finance.sina.com.cn/quotes_service/view/cn_price.php?symbol=sh601318
```

### 7.1 分价统计 JSON

状态：已验证。

```text
https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_PriceSummarize.getSummarize?symbol=sh601318&type=0&dpc=1
```

curl：

```bash
curl -L 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_PriceSummarize.getSummarize?symbol=sh601318&type=0&dpc=1'
```

返回字段：

| 字段 | 含义 |
| --- | --- |
| trade | 成交价 |
| volume | 该价位成交量 |
| percent | 成交量占比 |

示例：

```json
[
  {
    "trade": "54.170",
    "volume": "290100",
    "percent": 0.44
  }
]
```

## 8. 个股基础变量

### 8.1 jsvar.js

状态：已验证。

```text
https://finance.sina.com.cn/realstock/company/sh601318/jsvar.js
```

curl：

```bash
curl -L 'https://finance.sina.com.cn/realstock/company/sh601318/jsvar.js' \
  | iconv -f gb18030 -t utf-8
```

返回 JS 变量，例如：

```js
var totalcapital = 1810764.199500; //总股本
var currcapital = 1066006.508300; //流通股本
var fourQ_mgsy = 7.3202; //最近四个季度每股收益和
var mgjzc = 56.235365; //最近报告的每股净资产
var stockType = 'A';
var stockname = '中国平安';
var corr_hkstock = '02318';
```

适合补充：

- 总股本
- 流通股本
- EPS
- 每股净资产
- 股票类型
- 股票名称
- 相关港股代码
- 若干历史参照价格

## 9. 图片/图表资源

### 9.1 小图

页面脚本使用：

```text
http://image.sinajs.cn/newchart/small/bsh601318.gif
```

带时间戳防缓存：

```text
http://image.sinajs.cn/newchart/small/bsh601318.gif?{timestamp}
```

用途：

- 轻量展示走势缩略图。
- 不是结构化数据接口。

## 10. 标的搜索/跳转

页面里使用的跳转入口：

```text
https://biz.finance.sina.com.cn/suggest/lookup_n.php?country=stock&q=sh601318
```

说明：

- 这是页面跳转/lookup 入口，不是稳定 JSON 数据接口。
- 输入代码时可用它打开对应新浪财经标的页。
- 数据采集建议直接规范化代码为 `sh601318` 或 `sz000001`，再进入行情接口。

## 11. 相关业务页面入口

这些入口来自目标页链接，多数返回 HTML，适合页面解析或人工跳转，不按稳定 API 处理。

### 11.1 融资融券

```text
https://vip.stock.finance.sina.com.cn/q/go.php/vInvestConsult/kind/rzrq/index.phtml?symbol=sh601318&bdate=2026-01-01&edate=2026-05-22
```

### 11.2 大宗交易

```text
https://vip.stock.finance.sina.com.cn/q/go.php/vInvestConsult/kind/dzjy/index.phtml?symbol=sh601318&bdate=2026-01-01&edate=2026-05-22
```

### 11.3 内部交易

```text
https://vip.stock.finance.sina.com.cn/q/go.php/vInvestConsult/kind/nbjy/index.phtml?symbol=sh601318&bdate=2026-01-01&edate=2026-05-22
```

### 11.4 龙虎榜

```text
https://vip.stock.finance.sina.com.cn/q/go.php/vInvestConsult/kind/lhbstock/index.phtml?symbol=sh601318&bdate=2026-01-01&edate=2026-05-22
```

### 11.5 限售解禁

```text
https://vip.stock.finance.sina.com.cn/q/go.php/vInvestConsult/kind/xsjj/index.phtml?symbol=sh601318
```

### 11.6 公告

```text
https://vip.stock.finance.sina.com.cn/corp/view/vCB_AllMemordDetail.php?stockid=601318
```

年报/半年报/季报入口：

```text
https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_Bulletin/stockid/601318/page_type/ndbg.phtml
https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_Bulletin/stockid/601318/page_type/zqbg.phtml
https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_Bulletin/stockid/601318/page_type/yjdbg.phtml
https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_Bulletin/stockid/601318/page_type/sjdbg.phtml
```

### 11.7 研究报告

```text
https://vip.stock.finance.sina.com.cn/q/go.php/vReport_List/kind/search/index.phtml?symbol=601318&t1=all
```

## 12. 最小实现示例

### 12.1 拉实时行情并解析

```js
async function fetchSinaQuote(symbol) {
  const url = `https://hq.sinajs.cn/list=${symbol}`;
  const res = await fetch(url, {
    headers: {
      Referer: "https://finance.sina.com.cn/",
      "User-Agent": "Mozilla/5.0"
    }
  });
  const text = await res.text();
  const matched = text.match(/="(.*)";/);
  if (!matched) throw new Error(`Invalid hq response: ${text.slice(0, 100)}`);

  const fields = matched[1].split(",");
  return {
    symbol,
    name: fields[0],
    open: Number(fields[1]),
    prevClose: Number(fields[2]),
    price: Number(fields[3]),
    high: Number(fields[4]),
    low: Number(fields[5]),
    volumeShares: Number(fields[8]),
    amount: Number(fields[9]),
    date: fields[30],
    time: fields[31],
    raw: fields
  };
}
```

注意：Node.js 原生 `fetch` 不会自动处理 GBK。如果返回中文乱码，需要用 `iconv-lite` 或其它编码处理方式。浏览器环境通常也可能需要按返回头和实际编码处理。

### 12.2 拉 5 分钟 K 线

```js
async function fetchKLine(symbol, scale = 5, datalen = 100) {
  const url = new URL("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData");
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("scale", String(scale));
  url.searchParams.set("ma", "no");
  url.searchParams.set("datalen", String(datalen));

  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
```

### 12.3 拉大单汇总

```js
async function fetchBillSum(symbol, day) {
  const url = new URL("https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_Bill.GetBillSum");
  Object.entries({
    symbol,
    num: 60,
    page: 1,
    sort: "ticktime",
    asc: 0,
    volume: 40000,
    amount: 0,
    type: 0,
    day
  }).forEach(([key, value]) => url.searchParams.set(key, String(value)));

  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
```

## 13. 稳定性与风控

这些不是新浪公开承诺的正式开放 API，生产使用时建议：

1. 所有接口加超时、重试和降级。
2. 对 JS 变量返回做格式校验。
3. 对 HTML 页面解析做结构变更容错。
4. 不要高频并发请求同一域名。
5. 对交易日、停牌、休市、空数组做正常分支处理。
6. 保存原始响应样本，便于接口变更时回归。
7. `date` 使用真实交易日；非交易日可能返回空数据或上一交易日数据。

## 14. 已验证清单

| 类别 | 接口 | 状态 |
| --- | --- | --- |
| 实时行情 | `hq.sinajs.cn/list=sh601318` | 已验证 |
| 系统时间 | `hq.sinajs.cn/?format=json&list=sys_time` | 已验证 |
| K 线 | `CN_MarketData.getKLineData` | 已验证 |
| 成交明细分页 | `CN_Transactions.getAllPageTime` | 已验证 |
| 成交明细 HTML | `market.finance.sina.com.cn/transHis.php` | 已验证 |
| 大单汇总 | `CN_Bill.GetBillSum` | 已验证 |
| 大单数量 | `CN_Bill.GetBillListCount` | 已验证 |
| 大单列表 | `CN_Bill.GetBillList` | 页面调用存在，当前参数返回空数组 |
| 分价统计 | `CN_PriceSummarize.getSummarize` | 已验证 |
| 基础变量 | `realstock/company/sh601318/jsvar.js` | 已验证 |
| 图表小图 | `image.sinajs.cn/newchart/small/bsh601318.gif` | 页面引用 |

## 15. 公司资讯、公告与研究报告

状态：已验证。三个入口均为旧版 HTML 页面，不是正式开放 API；页面可能返回 GBK/GB18030，统一通过应用的 Tauri 文本传输层解码。

### 15.1 公司资讯

```text
https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_AllNewsStock/symbol/{sh|sz}{symbol}.phtml
```

分页页面使用 `vCB_AllNewsStock.php?symbol={sh|sz}{symbol}&Page={page}`。列表可解析发布时间、标题和原文链接。

### 15.2 公司公告

```text
https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_AllBulletin/stockid/{symbol}.phtml
```

分页页面使用 `vCB_AllBulletin.php?stockid={symbol}&Page={page}`。列表可解析公告日期、标题和公告详情链接。

### 15.3 研究报告

```text
https://stock.finance.sina.com.cn/stock/go.php/vReport_List/kind/search/index.phtml?symbol={symbol}&t1=all
```

列表字段为标题、报告类型、发布日期、研究机构、研究员和报告详情链接。没有研报时页面返回正常空列表，不应作为接口错误。

### 15.4 接入约束

1. 首期仅请求沪深 A 股；资讯使用市场前缀，公告和研报使用六位纯代码。
2. 每类只取第一页最新 10 条，不抓取正文。
3. 缓存键为 `market + symbol + informationKind`，有效期 15 分钟；刷新失败可回退最后有效缓存并标记 `cached`。
4. 公司信息由独立服务获取，不属于实时行情 `MarketDataProvider`。
5. 所有解析出的外链必须规范化为 HTTPS，并限制在明确允许的新浪主机后才能交给系统浏览器。

## 16. A 股 Market Universe 与完整快照

状态：实验性。以下网页接口非正式开放 API，无 SLA，必须通过 Provider Adapter、统一限速、字段校验和 Fixture 测试接入。

```text
Market_Center.getHQNodes
Market_Center.getHQNodeStockCount?node={nodeId}
Market_Center.getHQNodeData?node={nodeId}&sort={field}&asc={0|1}&page={page}&num={1..100}
```

- 节点树缓存 24 小时，远程页缓存 60 秒；单页最多 100 条，新浪 Provider 全局每秒最多 2 次请求。
- Remote Page 仅为 `bestEffort` 临时预览，不是持久真相，也不得用于市场宽度。
- 完整同步前后分别读取 Source Count，并校验实际数、唯一证券数及抓取/Quote/Membership 三侧 SHA-256 `codeSetHash`。
- Quote 与 Membership 使用共享 `syncRunId` 的独立 Generation，只有两者在同一事务中 Atomic Promote 后才可供稳定 Scanner 使用。
- HTTP 200 但关键字段缺失或类型变化必须返回 `SchemaMismatch`，不得吞成空数组。
- `sourceUpdatedAt` 没有可信来源时保持空值；Freshness 退化为基于 `fetchedAt` 计算。
