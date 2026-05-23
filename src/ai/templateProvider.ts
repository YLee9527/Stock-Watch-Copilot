import type { AiInterpretation, EventSeverity } from "../domain/types";

export interface TemplateInsightInput {
  targetType: AiInterpretation["targetType"];
  targetId: string;
  title: string;
  summary: string;
  severity: EventSeverity;
  reasons: string[];
  risks: string[];
  watchPoints: string[];
}

export const REQUIRED_DISCLAIMER = "仅供研究和复盘参考，不构成投资建议。";

export class TemplateProvider {
  id = "template" as const;
  displayName = "TemplateProvider";

  interpret(input: TemplateInsightInput): AiInterpretation {
    return {
      id: `ai-${input.targetType}-${input.targetId}-${Date.now()}`,
      providerId: this.id,
      targetType: input.targetType,
      targetId: input.targetId,
      title: input.title,
      summary: input.summary,
      severity: input.severity,
      reasons: input.reasons,
      risks: input.risks,
      watchPoints: input.watchPoints,
      disclaimer: REQUIRED_DISCLAIMER,
      createdAt: new Date().toISOString(),
    };
  }
}

export const templateProvider = new TemplateProvider();
