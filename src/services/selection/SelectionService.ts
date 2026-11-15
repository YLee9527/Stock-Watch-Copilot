import { invoke } from "@tauri-apps/api/core";
import type { SelectionReviewPolicy, SelectionReviewPlan, SelectionReviewBatch, CompanyLeadBundle, ConditionDraftJob, SelectionBoardTargets, SelectionCatalogue, SelectionDefaults, SelectionHistoryRow, SelectionReadiness, SelectionRequest, SelectionRun } from "../../types/selection";
import type { CompanyInformationSnapshot } from "../../types/domain";

export const selectionService = {
  reviewPlan: (runId: string, policy: SelectionReviewPolicy) => invoke<SelectionReviewPlan>("selection_review_plan", { runId, policy }),
  reviewStart: (runId: string, policy: SelectionReviewPolicy, requestKey: string) => invoke<SelectionReviewBatch>("selection_review_start", { request: { runId, policy, requestKey, confirmed: true } }),
  reviewGet: (id: string) => invoke<SelectionReviewBatch>("selection_review_get", { id }),
  reviewHistory: (runId: string) => invoke<SelectionReviewBatch[]>("selection_review_history", { runId }),
  reviewCancel: (id: string) => invoke<void>("selection_review_cancel", { id }),
  reviewRetry: (id: string, instrumentId: string) => invoke<SelectionReviewBatch>("selection_review_retry", { id, instrumentId, confirmed: true }),
  catalogue: () => invoke<SelectionCatalogue>("selection_catalogue"),
  readiness: (providerId: string, generationId: string) => invoke<SelectionReadiness>("selection_readiness", { providerId, generationId }),
  defaults: () => invoke<SelectionDefaults | null>("selection_defaults"),
  saveDefaults: (defaults: SelectionDefaults) => invoke<void>("selection_save_defaults", { defaults }),
  run: (providerId: string, generationId: string, selection: SelectionRequest, requestKey: string) => invoke<SelectionRun>("selection_run", { request: { providerId, generationId, requestKey, selection } }),
  history: () => invoke<SelectionHistoryRow[]>("selection_history"),
  load: (id: string) => invoke<SelectionRun>("selection_load", { id }),
  rename: (id: string, name: string) => invoke<void>("selection_rename", { id, name }),
  remove: (id: string, expectedResearchTasks = 0) => invoke<void>("selection_delete", { id, confirmed: true, expectedResearchTasks }),
  deleteImpact: (id: string) => invoke<{ researchTasks: number; companyBundles: number }>("selection_delete_impact", { id }),
  createResearch: (request: { runId: string; instrumentId: string; goal: string; language: string; capabilities: string[] }) => invoke<{ task: string; market: string; symbol: string; draft: string }>("selection_research_create", { request }),
  openResearch: (task: string) => invoke<void>("selection_open_research", { task }),
  draftStart: (text: string, requestKey: string) => invoke<ConditionDraftJob>("selection_draft_start", { text, requestKey, confirmed: true }),
  draftGet: (id: string) => invoke<ConditionDraftJob>("selection_draft_get", { id }),
  draftHistory: () => invoke<ConditionDraftJob[]>("selection_draft_history"),
  draftCancel: (id: string) => invoke<void>("selection_draft_cancel", { id }),
  draftDelete: (id: string) => invoke<void>("selection_draft_delete", { id, confirmed: true }),
  companyLeads: (runId: string, instrumentId: string) => invoke<CompanyLeadBundle | null>("selection_company_leads_latest", { runId, instrumentId }),
  saveCompanyLeads: (runId: string, instrumentId: string, snapshot: CompanyInformationSnapshot) => invoke<CompanyLeadBundle>("selection_company_leads_save", { runId, instrumentId, snapshot }),
  boardTargets: (runId: string, instrumentId: string) => invoke<SelectionBoardTargets>("selection_board_targets", { runId, instrumentId }),
  addToBoard: (runId: string, instrumentId: string, laneId: string) => invoke<{ created: boolean; targets: SelectionBoardTargets }>("selection_add_to_board", { runId, instrumentId, laneId }),
  locateCard: (cardId: string) => invoke<void>("selection_locate_card", { cardId }),
};
