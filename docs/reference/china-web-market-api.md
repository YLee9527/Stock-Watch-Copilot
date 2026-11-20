# 东方财富与同花顺网页行情

当前通过看板的行情 Provider 接入。全市场同步、稳定筛选、公告和研报列表仍使用已有来源。切换方式、能力和回退规则见[行情 Provider](../architecture/market-data-providers.md#11-当前实现扩展)。

## 东方财富

- 批量报价使用 `push2.eastmoney.com/api/qt/ulist.np/get`。证券标识示例为深市 `0.300910` 和沪市 `1.600519`，以回应中的 `f13.f12` 关联请求。现价 `f2`、昨收 `f18`、涨跌幅 `f3`、更新时间 `f124` 分别归一化。
- 分时使用 `push2his.eastmoney.com/api/qt/stock/trends2/get`。价格取第三列 `f53`，均价取 `f58`，昨收取 `preClose`。交易日必须匹配卡片当前交易日，只保留常规连续交易时段。
- K 线使用 `push2his.eastmoney.com/api/qt/stock/kline/get`，`fqt=0` 请求不复权。`klt=101 / 102 / 103` 分别为日 K、周 K、月 K，分钟周期用分钟数。A 股接口成交量以手转为股。

参考 [行情中心](https://quote.eastmoney.com/center/) 和 [个股图表脚本](https://emcharts.dftzj.com/ec/3.18.1/emcharts.min.js)。[Choice 数据量化接口](https://quantapi.eastmoney.com/)另行开通。

## 同花顺

- 报价使用 `d.10jqka.com.cn/v6/realhead/hs_<代码>/last.js`，取 `items` 内的代码、现价 `10`、昨收 `6`、涨跌幅 `199112` 和 `updateTime`。接口单次返回一个证券。
- 分时使用同域 `/v6/time/hs_<代码>/last.js`，以回传的交易日分辨当天曲线，读取 `pre` 昨收以及时间、价格、均价、成交量列。盘后固定价格成交不写入常规分时。
- 不复权日 K、周 K、月 K 分别使用同域 `/v6/line/hs_<代码>/00/last.js`、`10/last.js`、`20/last.js`。按日期、开、高、低、收和成交量解析历史区段。JSONP 仅拆封并作为 JSON 解析。

参考 [同花顺行情中心](https://q.10jqka.com.cn/) 和 [同花顺 iFinD HTTP 接口手册](https://quantapi.10jqka.com.cn/gwstatic/static/ds_web/quantapi-web/help-center/manual.html)。iFinD 是独立的授权接口，网页提供方不使用 iFinD 凭证。

## 验证记录

2026-11-20 的瑞丰新材样本，东方财富与同花顺常规分时末点和日 K 收盘均为 23.52 元，昨收 23.50 元。同花顺还抽测了沪市、北交所和 ETF 报价。东方财富首次读取后，部分复测连接直接中断。东财分钟 K、各市场的持续盘中覆盖和 App Store 分发授权仍待核验。腾讯不复权日 K 经同一标的样本验证。

## 供应商标识

设置页显示真实平台名，四家图标统一以 16px 显示。应用内置的 PNG 来自平台官网图标，供标识来源使用。

- [新浪财经](https://n0.sinaimg.cn/finance/c30320b4/20251210/logo.png)
- [腾讯财经行情中心](https://st.gtimg.com/quotes_center/favicon.ico)
- [东方财富行情中心](https://quote.eastmoney.com/favicon.ico)
- [同花顺财经](https://s.thsi.cn/cd/news-p-fe-app-news-flow-home/home/_next/static/media/favicon.14a881d7.ico)
