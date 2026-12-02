import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export function useZenMode() {
  const native = isTauri();
  const available = native
    ? /Mac/.test(navigator.platform)
    : document.fullscreenEnabled && !!navigator.wakeLock;
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const transition = useRef(false);
  const browserSession = useRef<{ ownFullscreen: boolean; wakeLock: WakeLockSentinel } | null>(null);

  const setEnabled = useCallback(async (enabled: boolean) => {
    if (!available || transition.current) return;
    transition.current = true;
    setPending(true);
    try {
      if (native) {
        await invoke("set_zen_mode", { enabled });
      } else if (enabled) {
        const ownFullscreen = !document.fullscreenElement;
        if (ownFullscreen) await document.documentElement.requestFullscreen();
        try {
          const wakeLock = await navigator.wakeLock.request("screen");
          if (!document.fullscreenElement) {
            await wakeLock.release();
            throw new Error("Fullscreen ended");
          }
          browserSession.current = { ownFullscreen, wakeLock };
        } catch (error) {
          if (ownFullscreen && document.fullscreenElement) await document.exitFullscreen();
          throw error;
        }
      } else {
        const session = browserSession.current;
        if (session?.ownFullscreen && document.fullscreenElement) await document.exitFullscreen();
        browserSession.current = null;
        await session?.wakeLock.release();
      }
      setActive(enabled);
    } finally {
      transition.current = false;
      setPending(false);
    }
  }, [available, native]);

  useEffect(() => {
    if (native) {
      const subscription = listen("zen-mode-ended", () => setActive(false));
      return () => { void subscription.then(stop => stop()); };
    }
    function onFullscreenChange() {
      if (document.fullscreenElement || !browserSession.current) return;
      void browserSession.current.wakeLock.release();
      browserSession.current = null;
      setActive(false);
    }
    async function onVisible() {
      const session = browserSession.current;
      if (!session || transition.current || document.hidden || !session.wakeLock.released) return;
      try {
        const wakeLock = await navigator.wakeLock.request("screen");
        if (browserSession.current === session) session.wakeLock = wakeLock;
        else await wakeLock.release();
      } catch {
        await setEnabled(false);
      }
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [native, setEnabled]);

  return { active, pending, available, setEnabled };
}
