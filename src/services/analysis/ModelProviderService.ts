import { invoke } from "@tauri-apps/api/core";

export interface ModelProfile {
  id: string;
  name: string;
  provider: "deepseek";
  model: string;
  active: boolean;
  keyConfigured: boolean;
}
export interface ModelProfileDraft {
  id?: string;
  name: string;
  provider: "deepseek";
  model: string;
  apiKey?: string;
}
export const modelProviders = {
  list: () => invoke<ModelProfile[]>("list_model_profiles"),
  save: (request: ModelProfileDraft) => invoke<void>("save_model_profile", { request }),
  activate: (id: string) => invoke<void>("activate_model_profile", { id }),
  remove: (id: string) => invoke<void>("delete_model_profile", { id })
};
