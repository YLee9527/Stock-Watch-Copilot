import type {
  PlanPriceAssessment,
  TechnicalMessage,
  TechnicalStrength
} from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";

export function presentStrength(value: TechnicalStrength, language: SupportedLanguage): string {
  const labels: Record<SupportedLanguage, Record<TechnicalStrength, string>> = {
    "zh-CN": { very_bullish: "明显偏强", bullish: "偏强", neutral: "中性", bearish: "偏弱", very_bearish: "明显偏弱" },
    "en-US": { very_bullish: "Strong bullish", bullish: "Bullish", neutral: "Neutral", bearish: "Bearish", very_bearish: "Strong bearish" }
  };
  return labels[language][value];
}

export function presentTechnicalMessage(message: TechnicalMessage, language: SupportedLanguage): string {
  const price = formatNumber(message.params.price);
  const ratio = formatNumber(message.params.ratio);
  const direction = String(message.params.direction ?? "flat");
  const state = String(message.params.state ?? "neutral") as TechnicalStrength;
  const signalTranslation = presentSignal(message.code, ratio, language);
  if (signalTranslation) return signalTranslation;
  if (language === "en-US") {
    if (message.code === "summary.insufficient") return "There is not enough history for a combined technical assessment.";
    if (message.code === "summary.overall") return `The combined technical state is ${presentStrength(state, language)}.`;
    if (message.code === "summary.near_resistance") return `Price is approaching a resistance area near ${price}.`;
    if (message.code === "summary.trend") return `The short-term trend is ${directionLabel(direction, language)}.`;
    if (message.code.startsWith("condition.resistance_breakout")) return `Watch for a volume-confirmed close above ${price}.`;
    if (message.code.startsWith("condition.support_hold")) return `Watch whether price stabilizes after testing support near ${price}.`;
    if (message.code.startsWith("condition.support_breakdown")) return `Watch for a volume-confirmed close below ${price}.`;
    if (message.code.startsWith("risk.rsi_overbought")) return "RSI is elevated; short-term volatility risk deserves attention.";
    if (message.code.startsWith("risk.rsi_oversold")) return "RSI is depressed; momentum remains weak despite rebound potential.";
    if (message.code === "risk.high_volatility") return "ATR indicates elevated volatility.";
    if (message.code === "risk.near_resistance") return `Price is close to resistance near ${price}.`;
    return humanizeCode(message.code);
  }
  if (message.code === "summary.insufficient") return "历史数据不足，暂时无法形成综合技术判断。";
  if (message.code === "summary.overall") return `当前综合技术状态为${presentStrength(state, language)}。`;
  if (message.code === "summary.near_resistance") return `当前价格已接近 ${price} 附近的压力区域。`;
  if (message.code === "summary.trend") return `短期趋势处于${directionLabel(direction, language)}状态。`;
  if (message.code.startsWith("condition.resistance_breakout")) return `若放量收于 ${price} 上方，技术结构可能进一步增强。`;
  if (message.code.startsWith("condition.support_hold")) return `若回踩 ${price} 附近后企稳，支撑将得到进一步确认。`;
  if (message.code.startsWith("condition.support_breakdown")) return `若放量收于 ${price} 下方，当前技术结构将明显转弱。`;
  if (message.code.startsWith("risk.rsi_overbought")) return "RSI 处于较高区域，需留意短期波动风险。";
  if (message.code.startsWith("risk.rsi_oversold")) return "RSI 处于较低区域，反弹可能存在但动能仍偏弱。";
  if (message.code === "risk.high_volatility") return "ATR 显示当前波动水平较高。";
  if (message.code === "risk.near_resistance") return `当前价格接近 ${price} 附近压力。`;
  return humanizeCode(message.code);
}

export function presentPlanAssessment(value: PlanPriceAssessment, language: SupportedLanguage): string {
  const labels: Record<SupportedLanguage, Record<PlanPriceAssessment["relation"], string>> = {
    "zh-CN": {
      inside_support: "位于主要支撑区域内",
      inside_resistance: "位于主要压力区域内",
      near_support: "接近主要支撑",
      near_resistance: "接近主要压力",
      above_resistance: "高于近期主要压力",
      below_support: "低于近期主要支撑",
      between_zones: "位于支撑与压力之间",
      no_reference: "暂无可用技术区域"
    },
    "en-US": {
      inside_support: "Inside a major support area",
      inside_resistance: "Inside a major resistance area",
      near_support: "Near major support",
      near_resistance: "Near major resistance",
      above_resistance: "Above recent resistance",
      below_support: "Below recent support",
      between_zones: "Between support and resistance",
      no_reference: "No technical reference area"
    }
  };
  return labels[language][value.relation];
}

function directionLabel(value: string, language: SupportedLanguage): string {
  const labels = language === "zh-CN" ? { up: "上行", down: "下行", flat: "震荡" } : { up: "rising", down: "falling", flat: "sideways" };
  return labels[value as keyof typeof labels] ?? value;
}

function formatNumber(value: unknown): string {
  return typeof value === "number" ? value.toFixed(2) : "--";
}

function presentSignal(code: string, ratio: string, language: SupportedLanguage): string | null {
  const translations: Record<string, [string, string]> = {
    "signal.macd_golden": ["MACD 出现金叉信号。", "MACD has formed a bullish crossover."],
    "signal.macd_death": ["MACD 出现死叉信号。", "MACD has formed a bearish crossover."],
    "signal.structure_higher_high_higher_low": ["近期高点与低点同步抬高，市场结构偏强。", "Recent highs and lows are both rising, indicating a stronger market structure."],
    "signal.structure_lower_high_lower_low": ["近期高点与低点同步下移，市场结构偏弱。", "Recent highs and lows are both falling, indicating a weaker market structure."],
    "signal.structure_mixed": ["近期高低点变化不一致，市场结构仍处于混合状态。", "Recent swing highs and lows are mixed, leaving market structure inconclusive."],
    "signal.volume_price_up_volume_up": [`价格上涨并伴随放量，最新量比为 ${ratio}。`, `Price rose with expanding volume; the latest volume ratio is ${ratio}.`],
    "signal.volume_price_down_volume_up": [`价格下跌并伴随放量，最新量比为 ${ratio}。`, `Price fell with expanding volume; the latest volume ratio is ${ratio}.`],
    "signal.volume_price_up_volume_down": [`价格上涨但成交量收缩，最新量比为 ${ratio}。`, `Price rose while volume contracted; the latest volume ratio is ${ratio}.`],
    "signal.volume_price_down_volume_down": [`价格下跌且成交量收缩，最新量比为 ${ratio}。`, `Price fell while volume contracted; the latest volume ratio is ${ratio}.`],
    "signal.volume_neutral": [`当前量价关系偏中性，最新量比为 ${ratio}。`, `The current price-volume relationship is neutral; the latest volume ratio is ${ratio}.`],
    "signal.pattern_doji": ["近期出现十字星形态，反映多空暂时趋于均衡。", "A recent doji indicates temporary balance between buyers and sellers."],
    "signal.pattern_hammer": ["近期出现锤头形态，需结合后续 K 线确认支撑。", "A recent hammer requires follow-through confirmation of support."],
    "signal.pattern_shooting_star": ["近期出现射击之星形态，需关注上方抛压。", "A recent shooting star calls for attention to overhead selling pressure."],
    "signal.pattern_bullish_engulfing": ["近期出现看涨吞没形态，短期多方力量有所增强。", "A recent bullish engulfing pattern indicates stronger short-term buying pressure."],
    "signal.pattern_bearish_engulfing": ["近期出现看跌吞没形态，短期空方力量有所增强。", "A recent bearish engulfing pattern indicates stronger short-term selling pressure."]
  };
  const value = translations[code];
  return value ? value[language === "zh-CN" ? 0 : 1] : null;
}

function humanizeCode(value: string): string {
  return value.replace(/[._]/g, " ");
}
