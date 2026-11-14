import { invoke } from "@tauri-apps/api/core";
import type { ResearchRuntimeStatus } from "./ResearchRuntimeService";

export type ResearchPluginId = "web" | "mcp" | "skills" | "agents";
export interface ResearchPlugin {
  id: ResearchPluginId;
  installedVersion: string | null;
  enabled: boolean;
  compatible: boolean;
  packages: string[];
}
export interface ResearchMcpConfig { url: string; tools: string[]; tokenConfigured: boolean }
export interface ResearchPluginStatus {
  runtime: ResearchRuntimeStatus;
  plugins: ResearchPlugin[];
  mcp: ResearchMcpConfig | null;
}
export interface ResearchMcpDraft { url: string; tools: string[]; token: string; clearToken: boolean }
export const researchPlugins = {
  status: () => invoke<ResearchPluginStatus>("research_plugins_status"),
  action: (id: ResearchPluginId, action: "install" | "enable" | "disable" | "uninstall") => invoke<void>("research_plugin_action", { id, action }),
  saveMcp: (request: ResearchMcpDraft) => invoke<void>("research_mcp_save", { request }),
};
