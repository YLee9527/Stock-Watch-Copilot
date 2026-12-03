import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useSyncExternalStore } from "react";

type UpdateState = {
  phase: "idle" | "checking" | "current" | "available" | "downloading" | "ready" | "installing" | "installed" | "error";
  version?: string;
  notes?: string;
  received?: number;
  total?: number;
  error?: string;
};

let state: UpdateState = { phase: "idle" };
let candidate: Update | null = null;
let startupCheck: Promise<boolean> | undefined;
let desktopInfo: Promise<{ enabled: boolean; version: string }> | undefined;
const listeners = new Set<() => void>();

function publish(next: UpdateState) {
  state = next;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDesktopUpdate() {
  return useSyncExternalStore(subscribe, () => state);
}

export function loadDesktopUpdateInfo() {
  return desktopInfo ??= isTauri()
    ? Promise.all([invoke<boolean>("desktop_update_enabled"), getVersion()])
      .then(([enabled, version]) => ({ enabled: enabled === true, version }))
      .catch(() => ({ enabled: false, version: "" }))
    : Promise.resolve({ enabled: false, version: "" });
}

export async function checkDesktopUpdate() {
  if (!["idle", "current", "error"].includes(state.phase) || candidate) return false;
  publish({ phase: "checking" });
  try {
    candidate = await check({ timeout: 15000 });
    if (!candidate) {
      publish({ phase: "current" });
      return false;
    }
    if (candidate.version.includes("-")) {
      await candidate.close();
      candidate = null;
      publish({ phase: "current" });
      return false;
    }
    publish({ phase: "available", version: candidate.version, notes: candidate.body });
    return true;
  } catch (error) {
    publish({ phase: "error", error: String(error) });
    return false;
  }
}

export function checkDesktopUpdateOnStartup() {
  return startupCheck ??= loadDesktopUpdateInfo().then(info => info.enabled && checkDesktopUpdate());
}

export async function downloadDesktopUpdate() {
  if (state.phase !== "available" || !candidate) return;
  publish({ ...state, phase: "downloading", received: 0, total: undefined, error: undefined });
  try {
    await candidate.download(event => {
      if (event.event === "Started") publish({ ...state, total: event.data.contentLength });
      if (event.event === "Progress") publish({ ...state, received: (state.received ?? 0) + event.data.chunkLength });
    }, { timeout: 300000 });
    publish({ ...state, phase: "ready" });
  } catch (error) {
    publish({ ...state, phase: "available", error: String(error) });
  }
}

export async function installDesktopUpdate() {
  if (state.phase === "installed") {
    try { await relaunch(); }
    catch (error) { publish({ ...state, error: String(error) }); }
    return;
  }
  if (state.phase !== "ready" || !candidate) return;
  publish({ ...state, phase: "installing", error: undefined });
  try {
    await candidate.install();
  } catch (error) {
    const update = candidate;
    candidate = null;
    void update.close().catch(() => {});
    publish({ phase: "error", error: String(error) });
    return;
  }
  const update = candidate;
  candidate = null;
  void update.close().catch(() => {});
  publish({ phase: "installed", version: state.version });
  try { await relaunch(); }
  catch (error) { publish({ ...state, error: String(error) }); }
}
