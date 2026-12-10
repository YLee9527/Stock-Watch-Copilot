// Run with Node.js 24 or newer.
const base = process.env.GUANYAN_URL || "http://127.0.0.1:17680";
const token = process.env.GUANYAN_TOKEN;
if (!token) throw new Error("Set GUANYAN_TOKEN");
type RecordItem = { key: string; record: unknown };
type Change = { op: "upsert"; record: RecordItem } | { op: "delete"; key: string };
type Page = { cursor: string; nextPage: string | null; records: RecordItem[] };
type Delta = { cursor: string; change: Change };
type Changes = { cursor: string; hasMore: boolean; events: Delta[] };
function request(path: string, headers: Record<string, string> = {}) {
  return fetch(base + "/api/v1" + path, { redirect: "error", headers: { Authorization: "Bearer " + token, ...headers } });
}
const records = new Map<string, RecordItem>();
async function snapshot(): Promise<string> {
  const staged = new Map<string, RecordItem>();
  let nextPage: string | null = null;
  let cursor = "";
  do {
    const response = await request("/snapshot" + (nextPage ? "?page=" + nextPage : ""));
    if (!response.ok) throw new Error("Snapshot failed with HTTP " + response.status);
    const page: Page = await response.json();
    for (const item of page.records) staged.set(item.key, item);
    cursor = page.cursor;
    nextPage = page.nextPage;
  } while (nextPage);
  records.clear();
  for (const [key, record] of staged) records.set(key, record);
  return cursor;
}
function apply({ change }: Delta) {
  if (change.op === "upsert") records.set(change.record.key, change.record);
  else if (change.op === "delete") records.delete(change.key);
}
let cursor = await snapshot();
while (true) {
  const response = await request("/changes?after=" + cursor);
  if (response.status === 409) {
    cursor = await snapshot();
    continue;
  }
  if (!response.ok) throw new Error("Changes failed with HTTP " + response.status);
  const batch: Changes = await response.json();
  batch.events.forEach(apply);
  cursor = batch.cursor;
  console.log("Authorized record count", records.size);
  if (!batch.hasMore) await new Promise(resolve => setTimeout(resolve, 3000));
}
