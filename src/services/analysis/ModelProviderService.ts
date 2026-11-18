import { invoke } from "@tauri-apps/api/core";

type ModelProvider = "deepseek" | "chatgpt";
export type ChatgptModel = { id: string; name: string };

export interface ModelProfile {
  id: string;
  name: string;
  provider: ModelProvider;
  model: string;
  active: boolean;
  keyConfigured: boolean;
}
export interface ModelProfileDraft {
  id?: string;
  name: string;
  provider: ModelProvider;
  model: string;
  apiKey?: string;
}
export const modelProviders = {
  list: () => invoke<ModelProfile[]>("list_model_profiles"),
  save: (request: ModelProfileDraft) => invoke<void>("save_model_profile", { request }),
  activate: (id: string, confirmChatgpt = false) => invoke<void>("activate_model_profile", { id, confirmChatgpt }),
  remove: (id: string) => invoke<void>("delete_model_profile", { id }),
  chatgptConnection: () => invoke<string | null>("chatgpt_connection"),
  connectChatgpt: () => invoke<void>("chatgpt_connect"),
  submitChatgptCallback: (url: string) => invoke<void>("chatgpt_submit_callback", { url }),
  disconnectChatgpt: () => invoke<boolean>("chatgpt_disconnect"),
  chatgptModels: () => invoke<ChatgptModel[]>("chatgpt_models"),
  testChatgpt: (model: string) => invoke<void>("chatgpt_test", { model }),
};
