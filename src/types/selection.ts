import type { CompanyInformationItem, CompanyInformationSnapshot, CompanyInformationState, MarketScreenRow } from "./domain";

export type SelectionField = "price" | "changePercent" | "amount" | "turnoverRate" | "marketCap" | "floatMarketCap" | "pe" | "pb";
export type SelectionBoard = "main" | "growth" | "star" | "beijing";
export type SnapshotMode = "close" | "evening" | "intraday" | "unverified";
export type RiskState = "checked" | "unknown" | "excluded" | "notApplicable";
export type RuleState = "matching" | "unmatched" | "insufficientData";
export type Condition = { field: SelectionField; min: number | null; max: number | null; origin: "user" | "template" | "model" };
export type SelectionRequest = { strategyId: string; strategyVersion: string; boards: SelectionBoard[]; conditions: Condition[]; sortBy: SelectionField; descending: boolean; confirmed: boolean; preview: boolean; draft?: ConditionDraft };
export type ConditionDraft = { version: string; draftId: string; requestText: string; model: string; createdAtMs: number; parsed: { conditions: { field: SelectionField; min: number | null; max: number | null; unit: "cny" | "percent" | "ratio"; definition: string }[]; boards: SelectionBoard[]; scopeExplanation: string; segments: { text: string; state: "supported" | "unsupported" | "clarification"; supports: number[]; explanation: string }[] } };
export type ConditionDraftJob = { id: string; createdAtMs: number; model: string; requestText: string; status: "queued" | "running" | "completed" | "failed" | "cancelled" | "interrupted"; error: string; attempted: boolean; draft: ConditionDraft | null };
export type RiskCheck = { item: string; state: RiskState; source: string | null; checkedAtMs: number | null; validUntilMs: number | null; reason: string };
export type SelectionInstrument = { quote: MarketScreenRow; board: SelectionBoard | null; listedTradingDays: number | null; industry: string | null; industryVersion: string | null; quoteDate: string | null; risks: RiskCheck[] };
export type FrozenUniverse = { version: number; providerId: string; nodeId: string; quoteGenerationId: string; membershipGenerationId: string; marketDate: string | null; informationCutoffMs: number; capturedAtMs: number; mode: SnapshotMode; complete: boolean; completedSession: boolean; calendarVerified: boolean; licenseVerified: boolean; rows: SelectionInstrument[] };
export type Candidate = { instrumentId: string; name: string; market: string; symbol: string; industry: string | null; rules: { field: SelectionField; value: number | null; min: number | null; max: number | null; state: RuleState }[]; ruleState: RuleState; riskState: RiskState; risks: RiskCheck[]; reasons: string[]; formal: boolean; previewEligible: boolean; evidenceState: string };
export type Coverage = { universe: number; identityEligible: number; computable: number; riskChecked: number; matching: number; previewMatching: number; primaryExclusions: Record<string, number>; missingByIndustry: Record<string, number>; missingByMarket: Record<string, number>; missingBySize: Record<string, number> };
export type SelectionResult = { engineVersion: string; formalReady: boolean; blockers: string[]; coverage: Coverage; candidates: Candidate[] };
export type SelectionRun = { id: string; createdAtMs: number; name: string; fingerprint: string; request: SelectionRequest; input: FrozenUniverse; result: SelectionResult };
export type SelectionHistoryRow = { id: string; createdAtMs: number; name: string; strategyId: string; marketDate: string | null; mode: SnapshotMode; preview: boolean; matching: number; previewMatching: number };
export type SelectionCatalogue = { sources: { id: string; name: string; experimental: boolean; licenseVerified: boolean; capabilities: string[] }[]; strategies: { id: string; name: string; version: string; locked: boolean; dependencies: string[] }[]; historyLimit: number };
export type SelectionReadiness = { providerId: string; generationId: string; capturedAtMs: number; formalReady: boolean; blockers: string[]; coverage: Coverage };
export type SelectionDefaults = { providerId: string; request: SelectionRequest };
export type SelectionBoardTargets = { lanes: { id: string; name: string }[]; existing: { cardId: string; laneId: string; laneName: string }[] };
export type CompanyLeadBundle = { id: string; runId: string; instrumentId: string; reviewAtMs: number; originalCutoffMs: number; sourceId: string; snapshot: CompanyInformationSnapshot; leads: { item: CompanyInformationItem; state: CompanyInformationState; timing: "beforeOrAtCutoff" | "afterCutoff" | "unknown"; referenceKey: string; independentOriginVerified: false }[] };

export type SelectionReviewPolicy = { limit: 5 | 10 | 20; includePreview: boolean; capabilities: string[]; language: string; goal: string };
export type SelectionReviewPlan = { candidates: Candidate[]; initialDispatches: number; maximumDispatches: number; preview: boolean };
export type SelectionCheckedReview = {
  documents?: {evidenceIndex:number;kind:"financialReport"|"announcement"|"researchReport"|"news"|"other"|"uncertain";contentRead:boolean;reason:string}[];
  version: string; instrumentId: string; evidenceState: "supported" | "insufficient" | "conflict";
  claims: { claim: { text: string; kind: "sourceQuote" | "interpretation"; polarity: "supporting" | "counter" | "neutral"; topic: string; period: string; evidenceIndices: number[] }; matched: boolean; reason: string; publicationTimeVerified: boolean }[];
  conflicts: { field: SelectionField; frozenValue: number | null; modelValue: number | null; reportedAsOfMs: number | null; frozenCutoffMs: number }[];
  risks: string[]; gaps: string[]; invalidationConditions: string[]; checkedAtMs: number;
};
export type SelectionReviewBatch = {
  id: string; runId: string; createdAtMs: number; state: string; policy: SelectionReviewPolicy;
  completed: number; failed: number; totalDispatches: number; maximumDispatches: number;
  items: { instrumentId: string; name: string; taskId: string; runId: string; attempts: number; status: string; error: string; report: string; model: string; sources: { url: string; excerpt: string; published: string; period: string; verified: boolean; sourceCheckVersion?: string }[]; review: SelectionCheckedReview | null; usage: import("../components/research/ResearchUsage").ResearchUsageData; attemptUsage?: {runId:string;status:string;usage:import("../components/research/ResearchUsage").ResearchUsageData}[] }[];
};

export type SelectionReviewSummary = { instrumentId: string; batchId: string; taskId: string; runId: string; status: string; model: string; evidenceState: "supported" | "insufficient" | "conflict" | null; checkedAtMs: number | null; hasReport: boolean };

export type StudyCosts = { commissionBps: number; minimumCommissionCny: number; sellStampTaxBps: number; transferBps: number; slippageBps: number[]; participationLimit: number };
export type StudyPlan = { name: string; horizonsTradingDays: number[]; benchmarkName: string; benchmarkVersion: string; costs: StudyCosts; sampleLimit: number; seed: string; allowUnverified: boolean };
export type SelectionStudy = { id: string; fingerprint: string; protocol: StudyPlan & { version: string; createdAtMs: number; baselineRunId: string; baselineFingerprint: string; baselineQuoteGeneration: string; baselineMembershipGeneration: string; parameters: SelectionRequest; engineVersion: string; providerId: string; nodeId: string; aiEvaluation: false } };
export type StudyView = { study: SelectionStudy; inputCount: number; originalReferenceAvailable: boolean };
export type StudySample = { version: string; seed: string; population: number; selected: { instrumentId: string; stratum: string }[]; strata: { key: string; industry: string | null; industryVersion: string | null; riskState: RiskState; listBand: string; population: number; selected: number; withinStratumExpansion: number | null }[]; allStrataCovered: boolean };
export type StudyInputView = { id: string; studyId: string; fingerprint: string; sourceRunId: string; sealedAtMs: number; marketDate: string | null; formalInput: boolean; sampling: StudySample; originalReferenceAvailable: boolean };
