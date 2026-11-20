import { invoke, isTauri } from "@tauri-apps/api/core";
import type { CompanyInformationItem, StockIdentity } from "../../types/domain";
import type { SupportedLanguage } from "../i18n/I18nService";

type Sentiment = "positive" | "negative" | "neutral";
export type InformationMark = { label: Sentiment; reason: string };
type MarkResponse = { id: number; label: Sentiment | null; reason: string };
type Marks = Record<string, InformationMark>;

const storagePrefix = "stock-watch-copilot:information-marks:v1:";
const cache = new Map<string, Marks>();
const databaseLoads = new Map<string, Promise<void>>();
const running = new Set<string>();
const listeners = new Set<() => void>();
let revision = 0;

function stockKey({ market, symbol }: StockIdentity) {
  return `${market}:${symbol}`;
}

export function informationItemKey(item: CompanyInformationItem) {
  return JSON.stringify([item.kind, item.title, item.publishedAt?.slice(0, 10) ?? item.url]);
}

function notify() {
  revision += 1;
  listeners.forEach(listener => listener());
}

export function subscribeToInformationMarks(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function informationMarksRevision() {
  return revision;
}

export function hasRunningInformationMarks(stock: StockIdentity) {
  return running.has(stockKey(stock));
}

export function readInformationMarks(stock: StockIdentity): Marks {
  const key = stockKey(stock);
  const existing = cache.get(key);
  if (existing) return existing;

  let marks: Marks = {};
  try {
    const saved = JSON.parse(localStorage.getItem(storagePrefix + key) ?? "{}") as Marks | null;
    if (saved && typeof saved === "object" && !Array.isArray(saved)) marks = saved;
  } catch {
    // Continue with an in-memory cache when browser storage is unavailable.
  }
  cache.set(key, marks);
  return marks;
}

async function syncMarks(stock: StockIdentity, marks: Marks) {
  const saved = await invoke<Marks>("sync_company_information_marks", { ...stock, marks });
  Object.assign(readInformationMarks(stock), saved);
  try {
    localStorage.removeItem(storagePrefix + stockKey(stock));
  } catch {
    // The database already has the marks.
  }
}

export function loadInformationMarks(stock: StockIdentity): Promise<void> {
  if (!isTauri()) return Promise.resolve();
  const key = stockKey(stock);
  const pending = databaseLoads.get(key);
  if (pending) return pending;
  const load = syncMarks(stock, readInformationMarks(stock)).then(notify, () => {
    databaseLoads.delete(key);
  });
  databaseLoads.set(key, load);
  return load;
}

export async function markCompanyInformation(stock: StockIdentity, items: CompanyInformationItem[], language: SupportedLanguage) {
  const key = stockKey(stock);
  if (running.has(key)) return;
  running.add(key);
  notify();
  try {
    await loadInformationMarks(stock);
    const marks = readInformationMarks(stock);
    const unique = new Map(items.map(item => [informationItemKey(item), item]));
    const missing = Array.from(unique).filter(([id]) => !marks[id]);
    for (let start = 0; start < missing.length; start += 20) {
      const batch = missing.slice(start, start + 20);
      const result = await invoke<MarkResponse[]>("mark_company_information", {
        request: {
          ...stock,
          language,
          items: batch.map(([, { kind, title, summary }]) => ({ kind, title, summary }))
        }
      });
      const added: Marks = {};
      for (const { id, label, reason } of result) {
        const itemKey = batch[id]?.[0];
        if (itemKey && label) added[itemKey] = { label, reason };
      }
      if (!Object.keys(added).length) continue;
      Object.assign(marks, added);
      if (isTauri()) {
        try {
          await syncMarks(stock, databaseLoads.has(key) ? added : marks);
          databaseLoads.set(key, Promise.resolve());
        } catch {
          databaseLoads.delete(key);
          localStorage.setItem(storagePrefix + key, JSON.stringify(marks));
        }
      } else {
        localStorage.setItem(storagePrefix + key, JSON.stringify(marks));
      }
      notify();
    }
  } finally {
    running.delete(key);
    notify();
  }
}
