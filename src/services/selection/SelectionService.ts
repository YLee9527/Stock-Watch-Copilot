import { invoke } from "@tauri-apps/api/core";
import type { CompanyLeadBundle, SelectionCatalogue, SelectionDefaults, SelectionHistoryRow, SelectionReadiness, SelectionRequest, SelectionRun } from "../../types/selection";
import type { CompanyInformationSnapshot } from "../../types/domain";

export const selectionService = {
  catalogue: () => invoke<SelectionCatalogue>("selection_catalogue"),
  readiness: (providerId: string, generationId: string) => invoke<SelectionReadiness>("selection_readiness", { providerId, generationId }),
  defaults: () => invoke<SelectionDefaults | null>("selection_defaults"),
  saveDefaults: (defaults: SelectionDefaults) => invoke<void>("selection_save_defaults", { defaults }),
  run: (providerId: string, generationId: string, selection: SelectionRequest, requestKey: string) => invoke<SelectionRun>("selection_run", { request: { providerId, generationId, requestKey, selection } }),
  history: () => invoke<SelectionHistoryRow[]>("selection_history"),
  load: (id: string) => invoke<SelectionRun>("selection_load", { id }),
  rename: (id: string, name: string) => invoke<void>("selection_rename", { id, name }),
  remove: (id: string) => invoke<void>("selection_delete", { id, confirmed: true }),
  companyLeads: (runId: string, instrumentId: string) => invoke<CompanyLeadBundle | null>("selection_company_leads_latest", { runId, instrumentId }),
  saveCompanyLeads: (runId: string, instrumentId: string, snapshot: CompanyInformationSnapshot) => invoke<CompanyLeadBundle>("selection_company_leads_save", { runId, instrumentId, snapshot }),
};
