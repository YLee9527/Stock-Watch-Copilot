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

