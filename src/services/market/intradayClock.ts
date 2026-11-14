/** Both board charts and hanging charts refresh immediately when they become visible. */
export function subscribeIntradayClock(refresh: () => void): () => void {
  const update = () => { if (!document.hidden) refresh(); };
  update();
  const timer = setInterval(update, 30_000);
  document.addEventListener("visibilitychange", update);
  window.addEventListener("focus", update);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", update);
    window.removeEventListener("focus", update);
  };
}
