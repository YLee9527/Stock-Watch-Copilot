import { invoke } from "@tauri-apps/api/core";

export interface ResearchRuntimeStatus {
  supported: boolean;
  supportedVersion: string;
  installedVersion: string | null;
  ready: boolean;
  busy: boolean;
  installing: boolean;
  phase: "idle" | "checking" | "downloading" | "verifying" | "installing" | "ready" | "error";
  downloadedBytes: number;
  totalBytes: number | null;
  latestVersion: string | null;
  error: string | null;
}
export const researchRuntime = {
  status: () => invoke<ResearchRuntimeStatus>("get_research_runtime_status"),
  check: () => invoke<ResearchRuntimeStatus>("check_research_runtime_update"),
  install: () => invoke<void>("install_research_runtime"),
  cancel: () => invoke<void>("cancel_research_runtime_download")
};
