import type { TechnicalAlertCondition } from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";

const CONDITION_NAMES: Record<SupportedLanguage, Record<TechnicalAlertCondition["kind"], string>> = {
  "zh-CN": {
    resistance_breakout: "放量突破压力",
    support_hold: "支撑企稳",
    support_breakdown: "放量跌破支撑",
    volume_expansion: "成交量放大",
    macd_cross: "MACD 交叉",
    ma_cross: "均线交叉"
  },
  "en-US": {
    resistance_breakout: "Resistance breakout",
    support_hold: "Support hold",
    support_breakdown: "Support breakdown",
    volume_expansion: "Volume expansion",
    macd_cross: "MACD cross",
    ma_cross: "MA cross"
  }
};

export function technicalConditionName(
  kind: TechnicalAlertCondition["kind"],
  language: SupportedLanguage
): string {
  return CONDITION_NAMES[language][kind];
}


export function technicalConditionDescription(condition: TechnicalAlertCondition, language: SupportedLanguage): string {
  const zh = language === "zh-CN";
  const direction = (value: "golden" | "death" | "both") => zh
    ? ({ golden: "金叉", death: "死叉", both: "双向交叉" })[value]
    : ({ golden: "golden cross", death: "death cross", both: "both directions" })[value];
  switch (condition.kind) {
    case "ma_cross": return `MA${condition.fastPeriod} × MA${condition.slowPeriod} · ${direction(condition.direction)}`;
    case "macd_cross": return `MACD · ${direction(condition.direction)}`;
    case "volume_expansion": return zh ? `量比向上达到 ${condition.minimumVolumeRatio} 倍` : `Volume ratio crosses above ${condition.minimumVolumeRatio}×`;
    case "resistance_breakout": return zh ? `收盘突破压力上沿 ${condition.zone.high.toFixed(2)}，量比 ≥ ${condition.minimumVolumeRatio}` : `Close breaks above ${condition.zone.high.toFixed(2)}; volume ratio ≥ ${condition.minimumVolumeRatio}`;
    case "support_breakdown": return zh ? `收盘跌破支撑下沿 ${condition.zone.low.toFixed(2)}，量比 ≥ ${condition.minimumVolumeRatio}` : `Close breaks below ${condition.zone.low.toFixed(2)}; volume ratio ≥ ${condition.minimumVolumeRatio}`;
    case "support_hold": return zh ? `触及支撑 ${condition.zone.low.toFixed(2)}–${condition.zone.high.toFixed(2)}，连续 ${condition.confirmationBars} 根收盘不低于下沿，最新收盘 ≥ ${condition.zone.center.toFixed(2)}` : `Touches support ${condition.zone.low.toFixed(2)}–${condition.zone.high.toFixed(2)}; ${condition.confirmationBars} closes hold the low; latest close ≥ ${condition.zone.center.toFixed(2)}`;
  }
}
export function technicalIntervalName(interval: string, language: SupportedLanguage): string {
  return interval === "1d" ? (language === "zh-CN" ? "日线" : "Daily") : language === "zh-CN" ? `${interval.replace("m", "")} 分钟` : interval;
}
