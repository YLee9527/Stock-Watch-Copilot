import type { SelectionRun } from "../../types/selection";
export type SelectionChange = { instrumentId: string; name: string; causes: ("universe" | "conditions" | "marketData" | "risk" | "classification" | "source" | "revision")[]; wasFormal: boolean; isFormal: boolean };

export function compareSelectionRuns(previous: SelectionRun, current: SelectionRun): SelectionChange[] {
  const oldRows = new Map(previous.input.rows.map(row => [row.quote.instrumentId, row]));
  const newRows = new Map(current.input.rows.map(row => [row.quote.instrumentId, row]));
  const oldCandidates = new Map(previous.result.candidates.map(row => [row.instrumentId, row]));
  const newCandidates = new Map(current.result.candidates.map(row => [row.instrumentId, row]));
  const conditionsChanged = JSON.stringify({ ...previous.request, confirmed: false }) !== JSON.stringify({ ...current.request, confirmed: false });
  const changes: SelectionChange[] = [];
  for (const id of [...new Set([...oldRows.keys(), ...newRows.keys()])].sort()) {
    const oldRow = oldRows.get(id), newRow = newRows.get(id);
    const causes: SelectionChange["causes"] = [];
    if (!oldRow || !newRow || previous.input.nodeId !== current.input.nodeId) causes.push("universe");
    if (conditionsChanged) causes.push("conditions");
    if (previous.input.providerId !== current.input.providerId) causes.push("source");
    if (oldRow && newRow) {
      // Source observation differences are not automatically called market signals or financial revisions.
      if (JSON.stringify({ ...oldRow.quote, fetchedAt: "", freshness: "" }) !== JSON.stringify({ ...newRow.quote, fetchedAt: "", freshness: "" })) {
        causes.push(previous.input.marketDate !== null && previous.input.marketDate === current.input.marketDate ? "revision" : "marketData");
      }
      if (JSON.stringify(oldRow.risks) !== JSON.stringify(newRow.risks)) causes.push("risk");
      if (oldRow.industry !== newRow.industry || oldRow.industryVersion !== newRow.industryVersion || oldRow.board !== newRow.board || oldRow.listedTradingDays !== newRow.listedTradingDays) causes.push("classification");
    }
    if (causes.length) changes.push({ instrumentId: id, name: newRow?.quote.name ?? oldRow?.quote.name ?? id, causes, wasFormal: oldCandidates.get(id)?.formal ?? false, isFormal: newCandidates.get(id)?.formal ?? false });
  }
  return changes;
}
