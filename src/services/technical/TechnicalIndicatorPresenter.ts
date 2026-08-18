import type { ChartInterval, TechnicalMovingAveragePeriod } from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";

export function movingAverageLabel(
  period: TechnicalMovingAveragePeriod,
  interval: ChartInterval,
  language: SupportedLanguage
): string {
  if (language === "en-US") return `MA${period} (${period}-period)`;
  return interval === "1d" ? `${period}日均线（MA${period}）` : `MA${period}（${period}周期）`;
}
