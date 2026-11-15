import type { Candidate, SelectionField, SelectionInstrument, SelectionRun } from "../../types/selection";

export const comparisonVersion = "selection-observation-1";
export const peerFields = ["amount", "turnoverRate", "marketCap", "floatMarketCap", "changePercent"] as const satisfies readonly SelectionField[];
export type PeerField = typeof peerFields[number];
export type PeerRow = { instrumentId: string; name: string; industry: string | null; industryVersion: string | null; value: number | null; sampleCount: number; percentile: number | null; reason: "ranked" | "industryUnknown" | "industryVersionUnknown" | "valueMissing" | "valueInvalid" | "smallSample" };
export type Exposure = { key: string; industry: string | null; version: string | null; count: number; share: number | null };
export type ObservationReport = { version: string; field: PeerField; includePreview: boolean; total: number; minimumPeers: 20; rows: PeerRow[]; industryExposure: Exposure[]; sizeExposure: { key: "below10bn" | "10to100bn" | "100bnPlus" | "unknown"; count: number; share: number | null }[] };
const ordered = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function members(run: SelectionRun, includePreview: boolean): { candidate: Candidate; input: SelectionInstrument }[] {
  const inputs = new Map(run.input.rows.map(row => [row.quote.instrumentId, row]));
  const ids = new Set<string>();
  if (inputs.size !== run.input.rows.length) throw new Error("selection_analytics_duplicate_identity");
  return run.result.candidates.filter(c => includePreview ? c.previewEligible : c.formal).map(candidate => {
    const input = inputs.get(candidate.instrumentId);
    if (!input || ids.has(candidate.instrumentId)) throw new Error("selection_analytics_invalid_membership");
    ids.add(candidate.instrumentId);
    return { candidate, input };
  });
}
const classified = (input: SelectionInstrument) => !!input.industry?.trim() && !!input.industryVersion?.trim();
const groupKey = (input: SelectionInstrument) => classified(input) ? JSON.stringify([input.industry, input.industryVersion]) : "unknown";

/** Descriptive value percentile within this frozen candidate set, never a professional score. */
export function observeSelection(run: SelectionRun, field: PeerField, includePreview = false): ObservationReport {
  if (!peerFields.includes(field)) throw new Error("selection_analytics_field_not_comparable");
  const selected = members(run, includePreview);
  const rows: PeerRow[] = [], peers = new Map<string, PeerRow[]>(), exposures = new Map<string, Exposure>();
  const sizes = { below10bn: 0, "10to100bn": 0, "100bnPlus": 0, unknown: 0 };
  for (const { candidate, input } of selected) {
    const raw = input.quote[field];
    const value = raw != null && Number.isFinite(raw) ? raw : null;
    const invalid = raw != null && (!Number.isFinite(raw) || (field !== "changePercent" && (field.endsWith("Cap") ? raw <= 0 : raw < 0)));
    const row: PeerRow = { instrumentId: candidate.instrumentId, name: candidate.name, industry: input.industry, industryVersion: input.industryVersion, value, sampleCount: 0, percentile: null,
      reason: !input.industry?.trim() ? "industryUnknown" : !input.industryVersion?.trim() ? "industryVersionUnknown" : raw == null ? "valueMissing" : invalid ? "valueInvalid" : "smallSample" };
    rows.push(row);
    const key = groupKey(input);
    const exposure = exposures.get(key) ?? { key, industry: classified(input) ? input.industry : null, version: classified(input) ? input.industryVersion : null, count: 0, share: null };
    exposure.count++; exposures.set(key, exposure);
    const cap = input.quote.marketCap;
    sizes[cap == null || !Number.isFinite(cap) || cap <= 0 ? "unknown" : cap >= 100_000_000_000 ? "100bnPlus" : cap >= 10_000_000_000 ? "10to100bn" : "below10bn"]++;
    if (classified(input) && value != null && !invalid) {
      const group = peers.get(key) ?? []; group.push(row); peers.set(key, group);
    }
  }
  for (const row of rows) {
    row.sampleCount = row.industry?.trim() && row.industryVersion?.trim() ? peers.get(JSON.stringify([row.industry, row.industryVersion]))?.length ?? 0 : 0;
  }
  for (const group of peers.values()) {
    if (group.length < 20) continue;
    group.sort((a, b) => a.value! - b.value! || ordered(a.instrumentId, b.instrumentId));
    for (let start = 0; start < group.length;) {
      let end = start + 1;
      while (end < group.length && group[end].value === group[start].value) end++;
      // Mid-distribution: (strictly lower + half the tie count) / valid peer count.
      const percentile = (start + (end - start) / 2) / group.length;
      for (let i = start; i < end; i++) { group[i].percentile = percentile; group[i].reason = "ranked"; }
      start = end;
    }
  }
  return { version: comparisonVersion, field, includePreview, total: selected.length, minimumPeers: 20, rows,
    industryExposure: [...exposures.values()].sort((a, b) => b.count - a.count || ordered(a.key, b.key)).map(e => ({ ...e, share: selected.length ? e.count / selected.length : null })),
    sizeExposure: Object.entries(sizes).map(([key, count]) => ({ key: key as keyof typeof sizes, count, share: selected.length ? count / selected.length : null })) };
}

export function selectionOverlap(left: SelectionRun, right: SelectionRun, includePreview = false) {
  const a = new Set(members(left, includePreview).map(r => r.candidate.instrumentId));
  const b = new Set(members(right, includePreview).map(r => r.candidate.instrumentId));
  const common = [...a].filter(id => b.has(id)).sort(ordered), union = new Set([...a, ...b]).size;
  const leftFields = new Set(left.request.conditions.map(c => c.field));
  const rightFields = new Set(right.request.conditions.map(c => c.field));
  const sharedFields = [...leftFields].filter(f => rightFields.has(f)).sort(ordered);
  const conditionKey = (c: SelectionRun["request"]["conditions"][number]) => JSON.stringify([c.field, c.min, c.max]);
  const rightFilters = new Set(right.request.conditions.map(conditionKey));
  const identicalFilters = left.request.conditions.filter(c => rightFilters.has(conditionKey(c))).map(c => ({ field: c.field, min: c.min, max: c.max }));
  const warnings: string[] = [];
  if (includePreview) warnings.push("previewIncluded");
  if (left.input.informationCutoffMs !== right.input.informationCutoffMs || left.input.mode !== right.input.mode) warnings.push("differentCutoffs");
  if (left.input.providerId !== right.input.providerId) warnings.push("differentProviders");
  if (left.input.nodeId !== right.input.nodeId || JSON.stringify([...left.input.rows.map(r => r.quote.instrumentId)].sort(ordered)) !== JSON.stringify([...right.input.rows.map(r => r.quote.instrumentId)].sort(ordered))) warnings.push("differentUniverse");
  if (left.request.strategyId !== right.request.strategyId || left.request.strategyVersion !== right.request.strategyVersion) warnings.push("differentStrategies");
  const classifications = (run: SelectionRun) => JSON.stringify([...new Set(run.input.rows.map(row => row.industryVersion))].sort((a, b) => ordered(a ?? "", b ?? "")));
  if (classifications(left) !== classifications(right)) warnings.push("differentClassifications");
  return { version: comparisonVersion, includePreview, leftCount: a.size, rightCount: b.size, unionCount: union, common, jaccard: union ? common.length / union : null,
    leftShare: a.size ? common.length / a.size : null, rightShare: b.size ? common.length / b.size : null, sharedFields, identicalFilters, warnings };
}
