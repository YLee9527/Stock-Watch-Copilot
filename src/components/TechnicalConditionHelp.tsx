import type { ChartInterval, TechnicalAlertCondition } from "../types/domain";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import { technicalConditionName, technicalIntervalName } from "../services/technical/TechnicalAlertPresenter";

export function TechnicalConditionHelp({ condition, interval, language }: { condition: TechnicalAlertCondition; interval: ChartInterval; language: SupportedLanguage }) {
  const zh = language === "zh-CN", l = (cn: string, en: string) => zh ? cn : en;
  const directionNames = { golden: l("金叉", "Golden cross"), death: l("死叉", "Death cross"), both: l("双向", "Both") };
  const crossOptions = "direction" in condition ? [
    [l("当前方向", "Selected direction"), `${directionNames[condition.direction]} · ${condition.direction === "golden" ? l("只提醒从下方向上穿越。", "Only notify upward crossings.") : condition.direction === "death" ? l("只提醒从上方向下穿越。", "Only notify downward crossings.") : l("向上、向下交叉都提醒；不是要求同时发生。", "Notify either upward or downward crossings; they need not happen together.")}`],
    [l("金叉 / 死叉 / 双向", "Golden / death / both"), l("金叉：前一根快线 ≤ 慢线，当前快线 > 慢线；死叉：前一根快线 ≥ 慢线，当前快线 < 慢线。仅仅一直处于上方或下方不会触发新的交叉。", "Golden: the fast line was at or below the slow line and is now above. Death: it was at or above and is now below. Staying above or below is not a new crossing.")],
  ] : [];
  let meaning = "", trigger = "", example = "";
  const options: string[][] = [[l("技术周期", "Technical interval"), `${technicalIntervalName(interval, language)} · ${l("所有周期选项都是 K 线粒度，不是通知频率。5/15/30/60 分钟分别以对应分钟 K 线计算，日线以交易日 K 线计算；只评估已完成的 K 线。", "The interval selects the bar size, not notification frequency. 5/15/30/60m use bars of that length; daily uses trading-day bars. Only completed bars are evaluated.")}`]];
  const volumeOption = () => {
    if (!("minimumVolumeRatio" in condition)) return;
    options.push([l("量比与放量阈值", "Volume ratio and threshold"), l(`本根成交量 ÷ 最近 20 根 K 线的平均成交量（包含本根），不是行情软件中按日内时间折算的量比。当前阈值为 ${condition.minimumVolumeRatio} 倍；1.5 倍表示比该均量高 50%。`, `Current bar volume ÷ average volume of the latest 20 bars, including the current bar. This is not a time-of-day adjusted quote volume ratio. The selected threshold is ${condition.minimumVolumeRatio}×; 1.5× means 50% above that average.`)]);
  };
  switch (condition.kind) {
    case "resistance_breakout":
      meaning = l("观察价格是否在成交量配合下向上穿过压力区域。压力是应用根据历史价格结构、均线与波动计算的区间，不能保证价格一定在此受阻。", "Watch for a price crossing above a resistance zone with sufficient volume. The app derives zones from historical price structure, moving averages and volatility; they are not guaranteed barriers.");
      trigger = l("前一根收盘价不高于压力上沿，本根收盘价严格高于上沿，并且本根量比达到阈值，三者须同时满足。盘中最高价越过、收盘又回落，不算突破。", "The previous close must be at or below the resistance high, the current close strictly above it, and current volume ratio at or above the threshold. An intrabar high above resistance with a close back below does not qualify.");
      options.push([l("压力上沿", "Resistance high"), condition.zone ? l(`当前锁定上沿 ${condition.zone.high.toFixed(2)}。比较的是区域上沿，不是中心价；收盘恰好等于上沿不触发。`, `Locked high: ${condition.zone.high.toFixed(2)}. The comparison uses the zone high, not its center. Closing exactly on the high does not trigger.`) : l("当前没有可用区域，不能添加该条件。", "No zone is available; this condition cannot be added.")]);
      volumeOption();
      example = l("假设压力上沿 10.00、阈值 1.5：前收盘 9.95，本收盘 10.10 且量比 1.6，满足条件；若量比只有 1.2，则不满足。", "Example: resistance high 10.00, threshold 1.5×. A previous close of 9.95 followed by 10.10 with ratio 1.6 qualifies; a ratio of 1.2 does not.");
      break;
    case "support_breakdown":
      meaning = l("观察价格是否在成交量配合下向下穿过支撑区域。支撑是应用计算的潜在价格区间，不代表价格一定止跌。", "Watch for a price crossing below a support zone with sufficient volume. Support is a calculated price zone, not a guarantee that a decline will stop.");
      trigger = l("前一根收盘价不低于支撑下沿，本根收盘价严格低于下沿，并且本根量比达到阈值。仅盘中跌破后收回不触发。", "The previous close must be at or above the support low, the current close strictly below it, and volume ratio at or above the threshold. An intrabar dip followed by a close back above does not qualify.");
      options.push([l("支撑下沿", "Support low"), condition.zone ? l(`当前锁定下沿 ${condition.zone.low.toFixed(2)}。比较区域下沿，不是中心价；收盘恰好等于下沿不触发。`, `Locked low: ${condition.zone.low.toFixed(2)}. The comparison uses the zone low, not its center; closing exactly on it does not trigger.`) : l("当前没有可用区域，不能添加该条件。", "No zone is available; this condition cannot be added.")]);
      volumeOption();
      example = l("假设支撑下沿 10.00、阈值 1.5：前收盘 10.05，本收盘 9.90 且量比 1.6，满足条件；收盘仍在 10.00 不满足。", "Example: support low 10.00, threshold 1.5×. A previous close of 10.05 followed by 9.90 with ratio 1.6 qualifies; a close of 10.00 does not.");
      break;
    case "support_hold":
      meaning = l("观察价格接触支撑区域后，是否在一段确认窗口内守住下沿，并收回区域中心以上。这里的“企稳”只是规则名称，不是已经确认见底。", "Watch whether price touches support, holds its low throughout a confirmation window, and closes at or above its center. “Hold” names this rule; it does not confirm a market bottom.");
      trigger = l(`最近 ${condition.confirmationBars} 根已完成 K 线中，至少一根的高低价范围与支撑区域相交；每根收盘都不低于支撑下沿，且最新收盘不低于区域中心。三项须同时满足，不要求每根上涨或每根都触及支撑，也不要求放量。`, `Across the latest ${condition.confirmationBars} completed bars, at least one high-low range must overlap the support zone; every close must be at or above its low, and the latest close at or above its center. Rising on every bar, touching support on every bar, and increased volume are not required.`);
      options.push([l("确认根数", "Confirmation bars"), l(`${condition.confirmationBars} 根指当前所选周期的 K 线。选 5 分钟时是最近 ${condition.confirmationBars} 根 5 分钟线；选日线时是最近 ${condition.confirmationBars} 根交易日线，不是连续自然日。`, `${condition.confirmationBars} refers to bars of the selected interval: ${condition.confirmationBars} five-minute bars when using 5m, or ${condition.confirmationBars} trading-day bars when using daily, not calendar days.`)]);
      if (condition.zone) options.push([l("当前支撑区域", "Locked support zone"), l(`下沿 ${condition.zone.low.toFixed(2)}，中心 ${condition.zone.center.toFixed(2)}，上沿 ${condition.zone.high.toFixed(2)}；收盘可等于下沿，最新收盘可等于中心。`, `Low ${condition.zone.low.toFixed(2)}, center ${condition.zone.center.toFixed(2)}, high ${condition.zone.high.toFixed(2)}. Equality at the low and at the latest center comparison is allowed.`)]);
      example = l("以 3 根确认、支撑 10.00–10.40、中心 10.20 为例：其中一根触及区域，三根收盘为 10.10、10.25、10.30，满足条件；若其中一根收盘 9.95，则不满足。", "With 3 confirmation bars, support 10.00–10.40 and center 10.20, one overlap plus closes of 10.10, 10.25 and 10.30 qualifies. Any close at 9.95 disqualifies the window.");
      break;
    case "volume_expansion":
      meaning = l("观察单根 K 线成交是否比最近均量明显活跃，只看成交量变化，不区分价格涨跌，也不直接代表资金净流入。", "Watch for a bar with substantially more volume than the recent average. This checks volume, not price direction or net capital inflow.");
      trigger = l("前一根量比低于阈值，本根量比达到或超过阈值时触发；不是只要量比一直高于阈值就反复提醒。", "Trigger when the previous ratio was below the threshold and the current ratio reaches or exceeds it. Remaining above the threshold does not repeatedly trigger.");
      volumeOption();
      example = l("阈值 1.5：量比由 1.2 变为 1.6 会触发，由 1.8 变为 2.0 不会新触发。若最近 20 根均量为 1 万股，本根 1.5 万股，量比就是 1.5。", "At threshold 1.5×, 1.2 → 1.6 triggers, while 1.8 → 2.0 does not. If the 20-bar mean is 10,000 shares and current volume is 15,000, the ratio is 1.5.");
      break;
    case "macd_cross":
      meaning = l("MACD 用两条指数移动平均的差值观察价格动量变化。DIF = 收盘价 EMA12 − EMA26；DEA = DIF 的 9 周期指数平均。指数平均会给较新的数据更高权重。", "MACD tracks price momentum through exponential moving averages. DIF = closing-price EMA12 − EMA26; DEA = the 9-period EMA of DIF. Exponential averages give more weight to recent data.");
      trigger = l("比较相邻两根已完成 K 线的 DIF 与 DEA，只检测两条线发生的交叉；不检测穿越零轴，也不以柱状图颜色变化代替。", "Compare DIF with DEA on two consecutive completed bars and detect a crossover. This does not test zero-line crossings or substitute histogram color changes.");
      options.push(...crossOptions, [l("数据与周期", "History and interval"), l("12、26、9 都按当前 K 线周期计数，不固定代表天数。当前计算需要至少 36 根已完成 K 线，才可能判断相邻两根的 MACD 交叉。", "12, 26 and 9 count bars of the selected interval, not necessarily days. This implementation needs at least 36 completed bars to compare two available MACD observations.")]);
      example = l("前一根 DIF 0.08、DEA 0.10，本根 DIF 0.12、DEA 0.10，属于金叉：选“金叉”或“双向”会提醒，选“死叉”不会。反向穿越才是死叉。", "DIF 0.08 vs DEA 0.10 followed by DIF 0.12 vs DEA 0.10 is a golden cross: Golden or Both notifies; Death does not. The reverse crossing is a death cross.");
      break;
    case "ma_cross":
      meaning = l("均线交叉观察短期平均收盘价与长期平均收盘价的位置变化。这里的 MA 是简单平均：最近 N 根收盘价相加后除以 N；它与 MACD 的指数平均不同。", "MA crossovers compare short- and long-term average closes. MA here is a simple average: sum the latest N closing prices and divide by N, unlike the exponential averages used by MACD.");
      trigger = l(`以 MA${condition.fastPeriod} 为快线、MA${condition.slowPeriod} 为慢线，按所选方向检测相邻两根已完成 K 线之间的穿越。价格本身上穿均线，不等于两条均线交叉。`, `Use MA${condition.fastPeriod} as the fast line and MA${condition.slowPeriod} as the slow line; detect their crossing on consecutive completed bars in the selected direction. Price crossing a moving average is not the same event.`);
      options.push([l("短期 / 长期均线", "Fast / slow average"), l(`当前 MA${condition.fastPeriod} / MA${condition.slowPeriod} 分别平均最近 ${condition.fastPeriod} / ${condition.slowPeriod} 根收盘价。5 分钟周期下 MA5 平均 5 根 5 分钟线，日线下 MA5 平均 5 根交易日线；休市时间不产生新 K 线。长期根数必须大于短期，当前交叉判断至少需要 ${Math.max(condition.fastPeriod, condition.slowPeriod) + 1} 根已完成 K 线。`, `MA${condition.fastPeriod} / MA${condition.slowPeriod} average the latest ${condition.fastPeriod} / ${condition.slowPeriod} closes. On 5m, MA5 uses five 5m bars; on daily, five trading-day bars. Market closures add no bars. The slow period must exceed the fast; this comparison needs at least ${Math.max(condition.fastPeriod, condition.slowPeriod) + 1} completed bars.`)], ...crossOptions);
      example = l(`前一根 MA${condition.fastPeriod} 为 9.98、MA${condition.slowPeriod} 为 10.00，本根为 10.02 / 10.00，是金叉；从上方转到下方是死叉。选“双向”时两种变化都会提醒。`, `MA${condition.fastPeriod} 9.98 vs MA${condition.slowPeriod} 10.00 followed by 10.02 / 10.00 is a golden cross; crossing from above to below is a death cross. Both notifies either direction.`);
      break;
  }
  return <details className="technical-condition-help">
    <summary>{l("条件与选项说明", "Condition and option guide")}</summary>
    <div><h5>{technicalConditionName(condition.kind, language)} · {l("含义", "Meaning")}</h5><p>{meaning}</p><h5>{l("实际触发规则", "Exact trigger")}</h5><p>{trigger}</p>
      <dl>{options.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
      <h5>{l("举个例子（仅作规则演示）", "Example (illustrative only)")}</h5><p>{example}</p>
      <p className="technical-help-footnote">{l("条件、区域和周期随订阅保存，不会自动跟着新区域变化；需要时使用“更新到当前结构”。新建时已满足的条件只记录现状，不立即补发。条件持续成立不会重复触发，要先不满足再重新满足；提醒只描述规则事件，不代表后续涨跌结论。", "Conditions, zones and intervals are saved with the subscription; zones do not move automatically. Use Update to current structure when needed. An already-matched condition at creation establishes a baseline rather than sending an immediate alert. A continuously true condition does not repeat; it must become false before matching again. An alert describes a rule event, not a price forecast.")}</p>
    </div>
  </details>;
}
