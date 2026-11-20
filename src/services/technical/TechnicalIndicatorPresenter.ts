import type { ChartInterval, TechnicalMovingAveragePeriod } from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";

export function movingAverageLabel(
  period: TechnicalMovingAveragePeriod,
  interval: ChartInterval,
  language: SupportedLanguage
): string {
  if (language === "en-US") return `MA${period} (${period}-period)`;
  if (interval === "1d") return `${period}日均线（MA${period}）`;
  if (interval === "1w") return `${period}周均线（MA${period}）`;
  if (interval === "1mo") return `${period}月均线（MA${period}）`;
  return `MA${period}（${period}周期）`;
}
