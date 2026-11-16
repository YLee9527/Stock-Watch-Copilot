import type { ResearchTokenUsage } from "../../components/research/ResearchUsage";
import type { SelectionReviewBatch } from "../../types/selection";

export function batchTokenUsage(batch: SelectionReviewBatch): {tokens:ResearchTokenUsage|null; recordedAttempts:number; expectedAttempts:number} {
  const attempts = new Map<string, ResearchTokenUsage | null>();
  for (const item of batch.items) {
    for (const attempt of item.attemptUsage ?? [{runId:item.runId,usage:item.usage}]) {
      // Duplicate attempt identities cannot be billed or counted twice.
      if (!attempts.has(attempt.runId)) attempts.set(attempt.runId, attempt.usage.tokens ?? null);
    }
  }
  const values = [...attempts.values()].filter((v):v is ResearchTokenUsage=>v?.version==="root-tokens-1" && v.scope==="rootAgent");
  const counter = (key: "uncachedInputTokens"|"outputTokens"|"reportedTotalTokens"|"cacheReadTokens"|"cacheWriteTokens"|"reasoningTokens") => {
    const numbers=values.map(v=>v[key]).filter((n):n is number=>n!==null && Number.isSafeInteger(n) && n>=0);
    if (!numbers.length || numbers.length!==values.length) return null;
    const sum=numbers.reduce((a,b)=>a+b,0);
    return Number.isSafeInteger(sum)?sum:null;
  };
  return {recordedAttempts:attempts.size,expectedAttempts:batch.totalDispatches,tokens:!values.length?null:{
    version:"root-tokens-1",scope:"rootAgent",steps:values.reduce((n,v)=>n+v.steps,0),reportedSteps:values.reduce((n,v)=>n+v.reportedSteps,0),
    complete:attempts.size===batch.totalDispatches && values.length===attempts.size && values.every(v=>v.complete),
    truncated:values.some(v=>v.truncated),invalid:values.some(v=>v.invalid),uncachedInputTokens:counter("uncachedInputTokens"),
    outputTokens:counter("outputTokens"),reportedTotalTokens:counter("reportedTotalTokens"),cacheReadTokens:counter("cacheReadTokens"),
    cacheWriteTokens:counter("cacheWriteTokens"),reasoningTokens:counter("reasoningTokens"),actualCost:null,
  }};
}
