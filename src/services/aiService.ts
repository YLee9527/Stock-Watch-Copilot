import { invoke } from "@tauri-apps/api/core";
import { templateProvider, type TemplateInsightInput, REQUIRED_DISCLAIMER } from "../ai/templateProvider";
import type { AiInterpretation, AiProviderId, EventSeverity, ProviderSettings } from "../domain/types";

export interface AiServiceResult {
  interpretation: AiInterpretation;
  warning?: string;
}

interface ExternalAiOutput {
  title: string;
  summary: string;
  severity: EventSeverity;
  reasons: string[];
  risks: string[];
  watchPoints: string[];
  disclaimer: string;
}

interface AiProviderConfig {
  mode: "api-key" | "cli" | "template";
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
}

const API_PROVIDER_IDS = new Set<AiProviderId>(["openai", "anthropic", "codex", "claude-code"]);

export async function interpretAi(input: TemplateInsightInput, settings: ProviderSettings[]): Promise<AiServiceResult> {
  const provider = selectAiProvider(settings);
  if (!provider) return { interpretation: templateProvider.interpret(input) };
  const config = getAiConfig(provider);
  if (config.mode === "cli") {
    return fallbackToTemplate(input, `${provider.id} CLI mode is a safe placeholder.`);
  }
  if (config.mode !== "api-key" || !config.apiKey) {
    return fallbackToTemplate(input, `${provider.id} API key is not configured.`);
  }

  try {
    const output = await invoke<ExternalAiOutput>("ai_interpret_external", {
      request: {
        providerId: provider.id,
        mode: config.mode,
        apiKey: config.apiKey,
        model: config.model,
        timeoutMs: config.timeoutMs,
        context: sanitizeAiContext(input),
      },
    });
    validateAiInterpretation(output);
    return {
      interpretation: {
        id: `ai-${input.targetType}-${input.targetId}-${Date.now()}`,
        providerId: provider.id as AiProviderId,
        sourceProviderId: provider.id as AiProviderId,
        targetType: input.targetType,
        targetId: input.targetId,
        title: output.title,
        summary: output.summary,
        severity: output.severity,
        reasons: output.reasons,
        risks: output.risks,
        watchPoints: output.watchPoints,
        disclaimer: output.disclaimer,
        createdAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    return fallbackToTemplate(input, sanitizeError(error));
  }
}

export async function testAiProvider(setting: ProviderSettings): Promise<{ ok: boolean; message: string }> {
  const config = getAiConfig(setting);
  if (config.mode === "cli") return { ok: true, message: "CLI mode is a safe placeholder; no local command was executed." };
  if (!API_PROVIDER_IDS.has(setting.id as AiProviderId)) return { ok: false, message: "Unsupported AI provider." };
  if (!config.apiKey) return { ok: false, message: "API key is not configured." };
  try {
    await invoke<ExternalAiOutput>("ai_test_provider", {
      request: {
        providerId: setting.id,
        mode: config.mode,
        apiKey: config.apiKey,
        model: config.model,
        timeoutMs: config.timeoutMs,
        context: {
          targetType: "review",
          targetId: "health-check",
          title: "Provider health check",
          summary: "Return a compact JSON health check.",
          severity: "info",
          reasons: ["Connectivity check only."],
          risks: [],
          watchPoints: ["Return valid JSON."],
        },
      },
    });
    return { ok: true, message: "Provider test passed." };
  } catch (error) {
    return { ok: false, message: sanitizeError(error) };
  }
}

export function getAiConfig(setting: ProviderSettings): AiProviderConfig {
  const mode = typeof setting.configJson.mode === "string" ? setting.configJson.mode : setting.id === "template" ? "template" : "api-key";
  return {
    mode: mode === "cli" || mode === "template" ? mode : "api-key",
    apiKey: typeof setting.configJson.apiKey === "string" ? setting.configJson.apiKey : undefined,
    model: typeof setting.configJson.model === "string" ? setting.configJson.model : defaultModel(setting.id),
    timeoutMs: typeof setting.configJson.timeoutMs === "number" ? setting.configJson.timeoutMs : 20_000,
  };
}

export function maskApiKey(value: unknown) {
  if (typeof value !== "string" || value.length === 0) return "未配置";
  if (value.length <= 8) return "••••";
  return `${value.slice(0, 3)}••••${value.slice(-4)}`;
}

export function sanitizeAiContext(input: TemplateInsightInput) {
  return {
    targetType: input.targetType,
    targetId: input.targetId,
    title: trim(input.title),
    summary: trim(input.summary),
    severity: input.severity,
    reasons: input.reasons.slice(0, 4).map(trim),
    risks: input.risks.slice(0, 4).map(trim),
    watchPoints: input.watchPoints.slice(0, 4).map(trim),
  };
}

export function validateAiInterpretation(output: ExternalAiOutput) {
  if (!output.title || !output.summary || !Array.isArray(output.reasons) || !Array.isArray(output.risks) || !Array.isArray(output.watchPoints)) {
    throw new Error("AI output schema validation failed.");
  }
  if (!["info", "watch", "risk"].includes(output.severity)) throw new Error("AI output severity is invalid.");
  if (!output.disclaimer.includes(REQUIRED_DISCLAIMER)) throw new Error("AI output disclaimer is missing.");
  const content = `${output.title} ${output.summary} ${output.reasons.join(" ")} ${output.risks.join(" ")} ${output.watchPoints.join(" ")}`.toLowerCase();
  if (forbiddenPhrases().some((phrase) => content.includes(phrase))) throw new Error("AI output contains disallowed investment wording.");
}

export function fallbackToTemplate(input: TemplateInsightInput, reason: string): AiServiceResult {
  return {
    interpretation: {
      ...templateProvider.interpret(input),
      fallbackReason: reason,
    },
    warning: `外部 AI 已回退 TemplateProvider：${reason}`,
  };
}

function selectAiProvider(settings: ProviderSettings[]) {
  return settings
    .filter((setting) => setting.kind === "ai" && setting.enabled && setting.id !== "template")
    .filter((setting) => API_PROVIDER_IDS.has(setting.id as AiProviderId))
    .sort((a, b) => a.priority - b.priority)[0];
}

function defaultModel(id: ProviderSettings["id"]) {
  if (id === "anthropic" || id === "claude-code") return "claude-sonnet-4-20250514";
  if (id === "openai" || id === "codex") return "gpt-5.2";
  return "template";
}

function sanitizeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]").slice(0, 180);
}

function trim(value: string) {
  return value.replace(/\s+/g, " ").slice(0, 500);
}

function forbiddenPhrases() {
  return [
    `建议${"买入"}`,
    `建议${"卖出"}`,
    `精准${"买点"}`,
    `精准${"卖点"}`,
    `必${"涨"}`,
    `稳${"赚"}`,
    `抄${"底"}`,
    `满${"仓"}`,
    `牛${"股"}`,
    `buy ${"recommendation"}`,
    `sell ${"recommendation"}`,
    `guaranteed ${"profit"}`,
    `exact entry ${"point"}`,
    `must ${"rise"}`,
  ];
}
