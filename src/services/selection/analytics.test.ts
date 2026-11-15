import { describe, expect, it } from "vitest";
import { observeSelection, selectionOverlap, type PeerField } from "./analytics";
import type { Candidate, SelectionInstrument, SelectionRun } from "../../types/selection";

function sample(count = 20): SelectionRun {
  const rows: SelectionInstrument[] = Array.from({ length: count }, (_, i) => {
    const symbol = String(600000 + i);
    return { quote: { instrumentId: `CN:SH:${symbol}`, market: "SH", symbol, name: `Fixture ${i}`, providerSymbol: `sh${symbol}`, price: 10, previousClose: 10, changeAmount: 0, changePercent: i - 10, volume: 100, amount: i + 1, turnoverRate: 1, pe: { status: "valid", value: 10, basis: "sourceReported" }, pb: { status: "valid", value: 1, basis: "sourceReported" }, marketCap: 1e10, floatMarketCap: 8e9, tradingStatus: "Closed", freshness: "Fresh", sourceUpdatedAt: null, fetchedAt: "fixture" }, board: "main", listedTradingDays: 1000, industry: "fixture-sector", industryVersion: "fixture-v1", quoteDate: "2026-01-02", risks: [] };
  });
  const candidates: Candidate[] = rows.map(row => ({ instrumentId: row.quote.instrumentId, name: row.quote.name, market: "SH", symbol: row.quote.symbol, industry: row.industry, rules: [], ruleState: "matching", riskState: "checked", risks: [], reasons: [], formal: true, previewEligible: true, evidenceState: "notReviewed" }));
  return { id: "fixture", createdAtMs: 100, name: "", fingerprint: "fixture-only", request: { strategyId: "quote", strategyVersion: "quote-conditions-1", boards: ["main"], conditions: [], sortBy: "amount", descending: true, confirmed: true, preview: false }, input: { version: 1, providerId: "fixture", nodeId: "hs_a", quoteGenerationId: "q", membershipGenerationId: "m", marketDate: "2026-01-02", informationCutoffMs: 100, capturedAtMs: 100, mode: "close", complete: true, completedSession: true, calendarVerified: true, licenseVerified: true, rows }, result: { engineVersion: "selection-1", formalReady: true, blockers: [], candidates, coverage: { universe: count, identityEligible: count, computable: count, riskChecked: count, matching: count, previewMatching: count, primaryExclusions: {}, missingByIndustry: {}, missingByMarket: {}, missingBySize: {} } } };
}

describe("frozen candidate observations", () => {
  it("uses exact midpoint ties, preserves raw values and never edits frozen inputs", () => {
    const run = sample(); run.input.rows[1].quote.amount = 1;
    const before = structuredClone(run), report = observeSelection(run, "amount");
    expect(report.rows[0].percentile).toBe(.05);
    expect(report.rows[1].percentile).toBe(.05);
    expect(report.rows[19].percentile).toBe(.975);
    expect(report.rows.every(r => r.sampleCount === 20)).toBe(true);
    expect(report.rows[0].value).toBe(1);
    expect(run).toEqual(before);
    run.result.candidates.reverse(); run.input.rows.reverse();
    const reordered = observeSelection(run, "amount");
    expect(Object.fromEntries(reordered.rows.map(r => [r.instrumentId, r.percentile]))).toEqual(Object.fromEntries(report.rows.map(r => [r.instrumentId, r.percentile])));
  });
  it("does not rank 19 peers or pool different industry versions", () => {
    const run = sample();
    run.input.rows[19].industryVersion = "fixture-v2";
    const report = observeSelection(run, "amount");
    expect(report.rows[0]).toMatchObject({ sampleCount: 19, percentile: null, reason: "smallSample" });
    expect(report.rows[19]).toMatchObject({ sampleCount: 1, percentile: null });
    expect(report.industryExposure).toHaveLength(2);
    run.input.rows[19].industryVersion = null;
    expect(observeSelection(run, "amount").rows[19].reason).toBe("industryVersionUnknown");
    run.input.rows[19].industry = null;
    expect(observeSelection(run, "amount").rows[19].reason).toBe("industryUnknown");
  });
  it("excludes missing and invalid amounts from peer denominators without filling zero", () => {
    const run = sample(22); run.input.rows[0].quote.amount = null; run.input.rows[1].quote.amount = -5;
    const report = observeSelection(run, "amount");
    expect(report.rows[0]).toMatchObject({ reason: "valueMissing", value: null, percentile: null, sampleCount: 20 });
    expect(report.rows[1]).toMatchObject({ reason: "valueInvalid", value: -5, percentile: null, sampleCount: 20 });
    expect(report.rows[2].reason).toBe("ranked");
    expect(observeSelection(run, "changePercent").rows[0].value).toBe(-10);
    expect(observeSelection(run, "changePercent").rows[0].reason).toBe("ranked");
    expect(() => observeSelection(run, "pe" as PeerField)).toThrow("not_comparable");
  });
  it("requires explicit previews and reconciles counts, unknown buckets and cap boundaries", () => {
    const run = sample(4); run.result.candidates.forEach(c => { c.formal = false; c.riskState = "unknown"; });
    run.result.candidates[3].previewEligible = false;
    run.input.rows[0].industryVersion = null; run.input.rows[0].quote.marketCap = null;
    run.input.rows[1].quote.marketCap = 1e10; run.input.rows[2].quote.marketCap = 1e11;
    expect(observeSelection(run, "amount").total).toBe(0);
    const report = observeSelection(run, "amount", true);
    expect(report.total).toBe(3);
    expect(report.sizeExposure.map(e => e.count)).toEqual([0, 1, 1, 1]);
    expect(report.industryExposure.reduce((sum, e) => sum + e.count, 0)).toBe(report.total);
    expect(report.sizeExposure.reduce((sum, e) => sum + (e.share ?? 0), 0)).toBe(1);
  });
  it("rejects missing or duplicate frozen identities rather than shrinking the denominator", () => {
    const run = sample(); run.input.rows.pop();
    expect(() => observeSelection(run, "amount")).toThrow("invalid_membership");
    const duplicate = sample(); duplicate.input.rows.push(duplicate.input.rows[0]);
    expect(() => observeSelection(duplicate, "amount")).toThrow("duplicate_identity");
  });
});

describe("overlap is descriptive and not independent evidence", () => {
  it("reports asymmetric coverage, exact shared predicates and underlying shared fields", () => {
    const left = sample(4), right = sample(4);
    left.result.candidates.pop(); right.result.candidates.shift();
    left.request.conditions = [{ field: "amount", min: 1, max: null, origin: "user" }, { field: "marketCap", min: 1e10, max: null, origin: "user" }];
    right.request.conditions = [{ field: "amount", min: 2, max: null, origin: "model" }, { field: "marketCap", min: 1e10, max: null, origin: "template" }];
    const report = selectionOverlap(left, right);
    expect(report).toMatchObject({ leftCount: 3, rightCount: 3, unionCount: 4, jaccard: .5, leftShare: 2 / 3, rightShare: 2 / 3 });
    expect(report.common).toEqual(["CN:SH:600001", "CN:SH:600002"]);
    expect(report.sharedFields).toEqual(["amount", "marketCap"]);
    expect(report.identicalFilters).toEqual([{ field: "marketCap", min: 1e10, max: null }]);
  });
  it("flags incompatible contexts and retains unknown rates for empty sets", () => {
    const left = sample(), right = sample();
    left.result.candidates.forEach(c => c.formal = false);
    right.result.candidates.forEach(c => c.formal = false);
    expect(selectionOverlap(left, right).jaccard).toBeNull();
    right.input.informationCutoffMs++; right.input.providerId = "other"; right.input.nodeId = "other-pool";
    right.request.strategyId = "future-strategy-fixture"; right.input.rows[0].industryVersion = "v2";
    const report = selectionOverlap(left, right, true);
    expect(report.warnings).toEqual(["previewIncluded", "differentCutoffs", "differentProviders", "differentUniverse", "differentStrategies", "differentClassifications"]);
    expect(report.jaccard).toBe(1);
    expect(report).not.toHaveProperty("score"); expect(report).not.toHaveProperty("recommendation");
  });
});
