import { useEffect, useState } from "react";

export type ToastMessage = { id: string; message: string; tone: "error" | "warning" | "info"; actionLabel?: string; action?: () => void };
const EVENT = "stock-watch-toast";

export function showToast(message: Omit<ToastMessage, "id">): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { ...message, id: `toast-${Date.now()}-${message.message}` } }));
}

export function ToastViewport() {
  const [items, setItems] = useState<ToastMessage[]>([]);
  useEffect(() => {
    const listener = (event: Event) => {
      const item = (event as CustomEvent<ToastMessage>).detail;
      setItems((current) => [...current.filter((entry) => entry.id !== item.id), item].slice(-4));
      window.setTimeout(() => setItems((current) => current.filter((entry) => entry.id !== item.id)), 6000);
    };
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }, []);
  return <div className="toast-viewport" aria-live="polite">
    {items.map((item) => <div className={`app-toast ${item.tone}`} key={item.id}>
      <span>{item.message}</span>
      {item.action ? <button type="button" onClick={() => { item.action?.(); setItems((current) => current.filter((entry) => entry.id !== item.id)); }}>{item.actionLabel}</button> : null}
      <button type="button" aria-label="Close" onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}>×</button>
    </div>)}
  </div>;
}
