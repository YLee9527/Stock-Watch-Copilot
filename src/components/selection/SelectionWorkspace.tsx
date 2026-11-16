import { useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Select } from "../Select";
import { selectionService } from "../../services/selection/SelectionService";
import { selectionError, selectionFields, selectionLabel as label, selectionNumber as number } from "../../services/selection/presentation";
import { compareSelectionRuns } from "../../services/selection/comparison";
import type { Candidate, ConditionDraft, Coverage, SelectionBoard, SelectionCatalogue, SelectionField, SelectionHistoryRow, SelectionReadiness, SelectionRequest, SelectionRun, SelectionReviewSummary } from "../../types/selection";
import "./selection.css";
import { SelectionStudies } from "./SelectionStudies";
import { useSelectionReviewSummaries, SelectionReviewStatus } from "./SelectionReviewStatus";
import { reviewStatusLabel } from "../../services/selection/reviewStatus";
import { SelectionObservations, SelectionOverlap } from "./SelectionObservations";
import { SelectionBatchReview } from "./SelectionBatchReview";
import { CompanyLeads } from "./CompanyLeads";
import { SelectionBoardAction } from "./SelectionBoardAction";
import { SelectionResearchAction } from "./SelectionResearchAction";
import { NaturalConditionDraft, DraftMapping } from "./NaturalConditionDraft";

const boards: SelectionBoard[] = ["main", "growth", "star", "beijing"];
const defaultRequest: SelectionRequest = { strategyId: "quote", strategyVersion: "quote-conditions-1", boards: ["main"], conditions: [], sortBy: "amount", descending: true, confirmed: false, preview: true };
type Ranges = Partial<Record<SelectionField, { min: string; max: string }>>;
type ResultView = "formal" | "preview" | "pending" | "excluded";
function rangesFrom(request: SelectionRequest): Ranges { return Object.fromEntries(request.conditions.map(c => [c.field, { min: c.min?.toString() ?? "", max: c.max?.toString() ?? "" }])); }

export function SelectionWorkspace({ generationId, providerId, zh }: { generationId: string | null; providerId: string | null; zh: boolean }) {
  const [catalogue, setCatalogue] = useState<SelectionCatalogue | null>(null);
  const [request, setRequest] = useState<SelectionRequest>(defaultRequest);
  const [ranges, setRanges] = useState<Ranges>({});
  const [source, setSource] = useState("");
  const [readiness, setReadiness] = useState<SelectionReadiness | null>(null);
  const [history, setHistory] = useState<SelectionHistoryRow[]>([]);
  const [run, setRun] = useState<SelectionRun | null>(null);
  const reviewSummaries = useSelectionReviewSummaries(run?.id ?? null, run?.fingerprint ?? null);
  const [previous, setPrevious] = useState<SelectionRun | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [view, setView] = useState<ResultView>("formal");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleteId, setDeleteId] = useState("");
  const [deleteImpact, setDeleteImpact] = useState<{researchTasks:number;companyBundles:number;studyReferences?:number}|null>(null);
  const [historyName, setHistoryName] = useState("");
  const operation = useRef(false);
  const compareSequence = useRef(0);
  const conditionPanel = useRef<HTMLDetailsElement>(null);
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (!isTauri()) { setError(zh ? "请在桌面应用中使用选股功能。" : "Open the desktop app to use selection."); return; }
    let active = true;
    void Promise.all([selectionService.catalogue(), selectionService.defaults(), selectionService.history()]).then(([catalogue, defaults, history]) => {
      if (!active) return;
      setCatalogue(catalogue); setHistory(history);
      setSource(defaults?.providerId ?? catalogue.sources[0]?.id ?? "");
      if (defaults) { setRequest({ ...defaults.request, confirmed: false }); setRanges(rangesFrom(defaults.request)); }
      setInitialized(true);
    }).catch(e => { if (active) setError(selectionError(e, zh)); });
    return () => { active = false; };
  }, [zh]);

  useEffect(() => {
    setReadiness(null); setRequest(r => ({ ...r, confirmed: false }));
    if (!initialized || !generationId || !source || source !== providerId) return;
    let active = true;
    void selectionService.readiness(source, generationId).then(value => { if (active) setReadiness(value); }).catch(e => { if (active) setError(selectionError(e, zh)); });
    return () => { active = false; };
  }, [generationId, source, providerId, zh, initialized]);

  const rows = useMemo(() => run?.result.candidates.filter(candidate => {
    if (view === "formal") return candidate.formal;
    if (view === "preview") return candidate.previewEligible && !candidate.formal;
    if (view === "excluded") return candidate.riskState === "excluded" || candidate.reasons.includes("board_out_of_scope") || candidate.reasons.includes("listing_age_below_250");
    return !candidate.formal && !candidate.previewEligible && candidate.riskState !== "excluded";
  }) ?? [], [run, view]);
  const visible = rows.slice((page - 1) * 50, page * 50);
  const candidate = run?.result.candidates.find(c => c.instrumentId === selectedId);
  const changes = useMemo(() => run && previous ? compareSelectionRuns(previous, run) : [], [run, previous]);

  function change(next: Partial<SelectionRequest>) { setRequest(r => ({ ...r, ...next, confirmed: false })); setNotice(""); }
  function applyDraft(draft: ConditionDraft) {
    const next: SelectionRequest = { ...request, strategyId: "quote", strategyVersion: "quote-conditions-1", boards: draft.parsed.boards, conditions: draft.parsed.conditions.map(c => ({ field: c.field, min: c.min, max: c.max, origin: "model" })), confirmed: false, preview: true, draft };
    setRequest(next); setRanges(rangesFrom(next)); setNotice(zh ? "已应用可计算草案条件；不支持项保留在原文中。请核对后另行确认运行。" : "Supported draft conditions applied; unsupported requirements remain recorded. Review and confirm a separate run.");
  }
  function buildRequest(confirmed: boolean): SelectionRequest {
    const conditions = selectionFields.flatMap(field => {
      const range = ranges[field];
      if (!range || (!range.min.trim() && !range.max.trim())) return [];
      const min = range.min.trim() ? Number(range.min) : null, max = range.max.trim() ? Number(range.max) : null;
      if ((min !== null && !Number.isFinite(min)) || (max !== null && !Number.isFinite(max))) throw new Error("invalid_numeric_bound");
      if (min !== null && max !== null && min > max) throw new Error("minimum_exceeds_maximum");
      return [{ field, min, max, origin: request.conditions.find(c => c.field === field)?.origin ?? "user" as const }];
    });
    return { ...request, conditions, confirmed, preview: !readiness?.formalReady || request.preview };
  }
  async function perform(action: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (e) { setError(selectionError(e, zh)); }
    finally { operation.current = false; setBusy(false); }
  }
  function adoptRun(value: SelectionRun) {
    setRun(value); setHistoryName(value.name); setSelectedId(""); setPage(1); setDeleteId("");
    setView(value.request.preview ? "preview" : "formal");
    setPrevious(null); compareSequence.current += 1;
  }
  async function execute() {
    if (!generationId || !readiness || !request.confirmed) return;
    await perform(async () => {
      const selection = buildRequest(true);
      const value = await selectionService.run(source, generationId, selection, crypto.randomUUID());
      adoptRun(value); setHistory(await selectionService.history());
      if (conditionPanel.current) conditionPanel.current.open = false;
      setRequest(r => ({ ...r, confirmed: false }));
    });
  }
  async function compare(id: string) {
    const sequence = ++compareSequence.current;
    setPrevious(null);
    if (!id) return;
    try { const value = await selectionService.load(id); if (sequence === compareSequence.current) setPrevious(value); }
    catch (e) { if (sequence === compareSequence.current) setError(selectionError(e, zh)); }
  }

  return <section className="selection-workspace" aria-label={zh ? "AI 选股" : "AI selection"} aria-busy={busy}>
    <header className="selection-heading"><div><h2>{zh ? "AI 选股" : "AI stock selection"}</h2><p>{zh ? "先核实数据，再筛选与研究" : "Verify data, screen, then research"}</p></div><span className="selection-badge">{zh ? "行情条件筛选 · 实验" : "Quote conditions · Experimental"}</span></header>
    {error && <p className="market-message error" role="alert">{error}</p>}
    {notice && <p role="status" className="market-message">{notice}</p>}
    <div className="selection-controls">
      <label>{zh ? "数据源" : "Data source"}<Select aria-label={zh ? "选股数据源" : "Selection data source"} value={source} disabled={busy || !catalogue} onChange={e => { setSource(e.target.value); change({}); }}>{catalogue?.sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></label>
      <label>{zh ? "策略" : "Strategy"}<Select aria-label={zh ? "选股策略" : "Selection strategy"} value={request.strategyId} disabled={busy || !catalogue} onChange={e => { const s = catalogue?.strategies.find(s => s.id === e.target.value); if (s) change({ strategyId: s.id, strategyVersion: s.version }); }}>{catalogue?.strategies.map(s => <option value={s.id} key={s.id} disabled={s.locked}>{s.name}{s.locked ? (zh ? " · 数据/公式待验证" : " · Not ready") : ""}</option>)}</Select></label>
      <details className="selection-strategies"><summary>{zh ? "专业策略就绪状态" : "Professional strategy readiness"}</summary><ul>{catalogue?.strategies.filter(s => s.locked).map(s => <li key={s.id}><strong>{s.name}</strong><span>{zh ? "锁定：尚未完成所需数据与公式验证" : "Locked: required data and formula validation incomplete"}</span><small>{s.dependencies.map(d => label(d, zh)).join(" · ")}</small></li>)}</ul></details>
    </div>
    {!generationId ? <p className="selection-notice">{zh ? "先使用上方“更新市场数据”生成完整快照。" : "Build a complete snapshot using Update market data above."}</p> : source !== providerId ? <p className="selection-notice">{zh ? "当前完整快照不属于所选数据源，请先更新对应市场数据。" : "The snapshot belongs to a different provider. Update that provider first."}</p> : !readiness ? <p role="status">{zh ? "正在检查快照…" : "Checking snapshot…"}</p> : <section className="selection-readiness">
      <strong>{readiness.formalReady ? (zh ? "快照检查通过" : "Snapshot verified") : (zh ? "当前仅可生成条件预览" : "Condition preview only")}</strong>
      <span>{zh ? `完整快照 ${readiness.coverage.universe} 只；板块、上市日或风险缺失仍需核实。` : `${readiness.coverage.universe} instruments; board, listing age and missing risk facts require verification.`}</span>
      <details><summary>{zh ? "查看数据限制" : "Data limitations"}</summary><ul>{readiness.blockers.map(b => <li key={b}>{label(b, zh)}</li>)}</ul><p>{zh ? "未知证券范围可能出现在预览中，不计入正式候选；不会从名称或代码推断已通过风险检查。" : "Unknown scope may appear in preview, never as formal candidates; names and code prefixes do not prove risk clearance."}</p></details>
    </section>}
    <NaturalConditionDraft zh={zh} onApply={applyDraft} />
    <fieldset disabled={busy || !initialized} className="selection-condition-area"><legend>{zh ? "本次条件" : "Conditions"}</legend>
      <div className="selection-boards">{boards.map(board => <label key={board}><input type="checkbox" checked={request.boards.includes(board)} onChange={() => change({ boards: request.boards.includes(board) ? request.boards.filter(b => b !== board) : [...request.boards, board] })} />{label(board, zh)}</label>)}</div>
      <details ref={conditionPanel}><summary>{zh ? `数值条件（${selectionFields.filter(f => ranges[f]?.min || ranges[f]?.max).length} 项）` : "Numeric conditions"}</summary><div className="selection-ranges">{selectionFields.map(field => <label key={field}><span>{label(field, zh)}</span>{(["min", "max"] as const).map(bound => <input key={bound} type="number" step="any" aria-label={`${label(field, zh)} ${bound === "min" ? (zh ? "最小值" : "minimum") : (zh ? "最大值" : "maximum")}`} placeholder={bound === "min" ? (zh ? "最小" : "Min") : (zh ? "最大" : "Max")} value={ranges[field]?.[bound] ?? ""} onChange={e => { setRanges(r => ({ ...r, [field]: { min: r[field]?.min ?? "", max: r[field]?.max ?? "", [bound]: e.target.value } })); change({ conditions: request.conditions.filter(c => c.field !== field) }); }} />)}<small>{label(request.conditions.find(c => c.field === field)?.origin ?? "user", zh)}</small></label>)}</div></details>
      <div className="selection-sort"><label>{zh ? "行业内排序" : "Sort within industry"}<Select value={request.sortBy} aria-label={zh ? "选股排序" : "Selection sort"} onChange={e => change({ sortBy: e.target.value as SelectionField })}>{selectionFields.map(f => <option key={f} value={f}>{label(f, zh)}</option>)}</Select></label><button type="button" onClick={() => change({ descending: !request.descending })}>{request.descending ? (zh ? "降序 ↓" : "Descending ↓") : (zh ? "升序 ↑" : "Ascending ↑")}</button><button type="button" onClick={() => { setRequest({ ...defaultRequest }); setRanges({}); }}>{zh ? "重置条件" : "Reset"}</button><button type="button" onClick={() => void perform(async () => { await selectionService.saveDefaults({ providerId: source, request: buildRequest(false) }); setNotice(zh ? "条件已保存，下次运行仍需确认。" : "Conditions saved. Each run still requires confirmation."); })}>{zh ? "保存条件" : "Save conditions"}</button></div>
      <div className="selection-run-confirm"><label><input type="checkbox" checked={request.confirmed} onChange={e => setRequest(r => ({ ...r, confirmed: e.target.checked }))} />{zh ? "确认以上范围、数值、排序及数据限制；本次仅筛选，不新增模型调用或模型费用。" : "Confirm scope, values, ordering and data limits. This step only screens, without additional model calls or charges."}</label><button type="button" className="primary-button" disabled={!readiness || !request.confirmed || !request.boards.length} onClick={() => void execute()}>{busy ? (zh ? "正在筛选并保存…" : "Screening and saving…") : (zh ? "生成条件预览" : "Run condition preview")}</button></div>
    </fieldset>
    <details className="selection-history"><summary>{zh ? `运行历史（${history.length}/${catalogue?.historyLimit ?? 100}）` : `Run history (${history.length}/${catalogue?.historyLimit ?? 100})`}</summary>{history.length === 0 ? <p>{zh ? "尚无已保存运行" : "No saved runs"}</p> : <ul>{history.map(h => <li key={h.id}><button type="button" disabled={busy} onClick={() => void perform(async () => adoptRun(await selectionService.load(h.id)))}>{h.name || new Date(h.createdAtMs).toLocaleString()} · {h.preview ? (zh ? "预览" : "Preview") : (zh ? "正式" : "Formal")} {h.preview ? h.previewMatching : h.matching}</button></li>)}</ul>}</details>
    <SelectionStudies run={run} zh={zh} />
    {run && <>
      <header className="selection-result-header"><h3>{zh ? "已保存的筛选结果" : "Saved screening results"}</h3><span>{new Date(run.createdAtMs).toLocaleString()} · {label(run.input.mode, zh)}</span><span>{zh ? (reviewSummaries.loaded ? (reviewSummaries.rows.length ? `规则已保存 · 已有 ${reviewSummaries.rows.length} 只后续批次核查记录` : "规则已保存 · 尚无批次核查记录") : "规则已保存 · 核查状态未确认") : (reviewSummaries.loaded ? `Rules saved · ${reviewSummaries.rows.length} follow-up batch review records` : "Rules saved · Review status unconfirmed")}</span></header>
      <p className="selection-notice">{zh ? "规则匹配不代表值得买。正式候选、数据不足预览与 AI 证据状态分开显示；未核查不等于不合格。" : "Matching is not a purchase recommendation. Formal candidates, incomplete previews and AI evidence are separate; unreviewed does not mean unsuitable."}</p>
      {run.request.draft && <details><summary>{zh ? "本次条件原文与映射" : "Original draft and mapping for this run"}</summary><DraftMapping draft={run.request.draft} zh={zh} /></details>}
      <CoverageView coverage={run.result.coverage} zh={zh} />
      {reviewSummaries.error != null && <p role="alert">{zh ? "后续核查状态暂不可用，不代表没有核查记录。" : "Follow-up status unavailable; this does not establish an absence of reviews."}{selectionError(reviewSummaries.error, zh)}</p>}
      <SelectionObservations key={`observations-${run.id}`} run={run} zh={zh} />
      <SelectionBatchReview key={run.id} runId={run.id} zh={zh} />
      <div className="selection-history-actions"><input aria-label={zh ? "运行名称" : "Run name"} value={historyName} maxLength={80} onChange={e => setHistoryName(e.target.value)} placeholder={zh ? "为本次运行命名" : "Name this run"} /><button type="button" disabled={busy} onClick={() => void perform(async () => { await selectionService.rename(run.id, historyName); setRun({ ...run, name: historyName.trim() }); setHistory(await selectionService.history()); })}>{zh ? "保存名称" : "Save name"}</button><button type="button" className="danger-secondary" disabled={busy} onClick={() => void perform(async () => { setDeleteImpact(await selectionService.deleteImpact(run.id)); setDeleteId(run.id); })}>{zh ? "删除本次历史…" : "Delete run…"}</button></div>
      {deleteId && <div className="selection-delete" role="alert">{(deleteImpact?.studyReferences ?? 0)>0 && <p>{zh ? `另有 ${deleteImpact?.studyReferences} 份观察协议或封存输入保留独立记录；删除历史不删除这些副本，可在观察记录中单独清理。` : `${deleteImpact?.studyReferences} independent observation protocols or sealed copies remain; manage them separately in observations.`}</p>}{deleteImpact && deleteImpact.researchTasks > 0 && <p>{zh ? `有 ${deleteImpact.researchTasks} 个研究任务引用本记录；删除后原选股链接不可用，任务及其独立冻结上下文会保留。` : `${deleteImpact.researchTasks} research tasks reference this run. Deleting it removes the original link; tasks and their independent frozen contexts remain.`}</p>}<p>{zh ? "将删除本次条件、冻结输入、规则结果、公司资料线索及批次记录，并取消尚未完成的批次核查；研究任务与报告保留，不会删除看板股票。" : "Deletes this request, frozen input, rule results, company leads and batch records; unfinished batch reviews are cancelled. Research tasks, reports and watchboard cards remain."}</p><button type="button" disabled={busy} onClick={() => setDeleteId("")}>{zh ? "取消" : "Cancel"}</button><button type="button" className="danger-secondary" disabled={busy} onClick={() => void perform(async () => { await selectionService.remove(deleteId, deleteImpact?.researchTasks ?? 0, deleteImpact?.studyReferences ?? 0); setRun(null); setDeleteId(""); setPrevious(null); setHistory(await selectionService.history()); })}>{zh ? "确认删除历史" : "Confirm deletion"}</button></div>}
      <div className="selection-result-tabs" role="group" aria-label={zh ? "结果分类" : "Result groups"}>{(["formal", "preview", "pending", "excluded"] as const).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setPage(1); setSelectedId(""); }}>{({ formal: zh ? "正式候选" : "Formal", preview: zh ? "数据不足预览" : "Preview", pending: zh ? "待核实 / 未匹配" : "Pending / unmatched", excluded: zh ? "排除" : "Excluded" })[v]}</button>)}</div>
      <div className="selection-results"><div className="selection-table-scroll"><table><thead><tr>{[zh ? "股票" : "Security", zh ? "价格" : "Price", zh ? "涨跌幅" : "Change", zh ? "规则" : "Rules", zh ? "风险" : "Risk", zh ? "后续批次核查" : "Follow-up batch review"].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{visible.map(c => { const quote = run.input.rows.find(r => r.quote.instrumentId === c.instrumentId)?.quote; return <tr key={c.instrumentId} aria-selected={selectedId === c.instrumentId}><td><button id={`selection-row-${c.instrumentId}`} type="button" onClick={() => setSelectedId(c.instrumentId)}>{c.name}<small>{c.market} · {c.symbol}</small></button></td><td>{number(quote?.price)}</td><td className={(quote?.changePercent ?? 0) > 0 ? "market-up" : (quote?.changePercent ?? 0) < 0 ? "market-down" : ""}>{number(quote?.changePercent)}%</td><td>{label(c.ruleState, zh)}</td><td>{label(c.riskState, zh)}</td><td>{reviewStatusLabel(reviewSummaries.rows.find(r => r.instrumentId === c.instrumentId), reviewSummaries.loaded, zh)}</td></tr>; })}</tbody></table>{!rows.length && <p className="selection-empty">{zh ? "此分类没有结果。可查看数据限制和淘汰原因，条件不会自动放宽。" : "No results in this group. Inspect limitations and exclusion reasons; conditions are never relaxed automatically."}</p>}</div>{candidate && <CandidateDetails candidate={candidate} run={run} zh={zh} review={reviewSummaries.rows.find(r => r.instrumentId === candidate.instrumentId)} reviewLoaded={reviewSummaries.loaded} onClose={() => { setSelectedId(""); document.getElementById(`selection-row-${selectedId}`)?.focus(); }} />}</div>
      <footer className="selection-pagination"><span>{zh ? `${rows.length} 只` : `${rows.length} instruments`} · {page}/{Math.max(1, Math.ceil(rows.length / 50))}</span><button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{zh ? "上一页" : "Previous"}</button><button type="button" disabled={page * 50 >= rows.length} onClick={() => setPage(p => p + 1)}>{zh ? "下一页" : "Next"}</button></footer>
      <details className="selection-comparison"><summary>{zh ? "与历史运行比较" : "Compare with a saved run"}</summary><Select aria-label={zh ? "比较运行" : "Comparison run"} value={previous?.id ?? ""} onChange={e => void compare(e.target.value)}><option value="">{zh ? "选择运行" : "Choose run"}</option>{history.filter(h => h.id !== run.id).map(h => <option key={h.id} value={h.id}>{h.name || new Date(h.createdAtMs).toLocaleString()}</option>)}</Select>{previous && <><SelectionOverlap key={`${previous.id}:${run.id}`} previous={previous} current={run} zh={zh} /><p>{zh ? "比较冻结来源值，不将数据变化直接解释为新信号；不同配置或来源不比较分数。" : "Compares frozen source observations, not new signals. Scores across configurations or providers are not compared."}</p><ul>{changes.slice(0, 50).map(c => <li key={c.instrumentId}>{c.name} · {c.instrumentId}：{c.causes.map(cause => ({ universe: zh ? "证券池变化" : "Universe", conditions: zh ? "条件/排序版本变化" : "Conditions/order", marketData: zh ? "行情来源值变化（时点须核实）" : "Market observation (verify time)", risk: zh ? "风险检查变化" : "Risk checks", classification: zh ? "分类/上市资料变化" : "Classification/listing", source: zh ? "数据源变化" : "Provider", revision: zh ? "同日来源值变化（更正待核实）" : "Same-day revision unverified" })[cause]).join(" / ")}</li>)}</ul><p>{zh ? `共 ${changes.length} 项变化，最多展示前 50 项。` : `${changes.length} changes; showing up to 50.`}</p></>}</details>
    </>}
  </section>;
}

export function CoverageView({ coverage, zh }: { coverage: Coverage; zh: boolean }) {
  const steps = [[zh ? "原始池" : "Universe", coverage.universe], [zh ? "身份合格" : "Identity", coverage.identityEligible], [zh ? "数据可计算" : "Computable", coverage.computable], [zh ? "风险可检查" : "Risk checked", coverage.riskChecked], [zh ? "正式匹配" : "Formal matches", coverage.matching]] as const;
  return <details className="selection-coverage" open><summary>{zh ? "覆盖与淘汰漏斗" : "Coverage and exclusions"}</summary><ol>{steps.map(([name, value]) => <li key={name}><span>{name}</span><strong>{value}</strong></li>)}</ol><p>{zh ? `条件预览 ${coverage.previewMatching} 只，不等于正式候选。` : `${coverage.previewMatching} condition previews, distinct from formal candidates.`}</p><div className="selection-distributions">{([[zh ? "主要未入选原因" : "Primary exclusion reasons", coverage.primaryExclusions], [zh ? "缺数行业分布" : "Missing by industry", coverage.missingByIndustry], [zh ? "缺数市场分布" : "Missing by market", coverage.missingByMarket], [zh ? "缺数市值分布" : "Missing by market cap", coverage.missingBySize]] as const).map(([title, values]) => <details key={title}><summary>{title}</summary><ul>{Object.entries(values).map(([key, count]) => <li key={key}>{label(key, zh)}：{count}</li>)}</ul></details>)}</div></details>;
}

function CandidateDetails({ candidate: c, run, zh, onClose, review, reviewLoaded }: { candidate: Candidate; run: SelectionRun; zh: boolean; onClose: () => void; review?: SelectionReviewSummary; reviewLoaded: boolean }) {
  const checked = c.risks.filter(r => r.state === "checked").length, unknown = c.risks.filter(r => r.state === "unknown").length, na = c.risks.filter(r => r.state === "notApplicable").length;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus(), [c.instrumentId]);
  return <aside ref={panel} tabIndex={-1} className="selection-detail" aria-label={zh ? "候选详情" : "Candidate details"}><button type="button" onClick={onClose}>{zh ? "关闭详情" : "Close details"}</button><h3>{c.name}</h3><p>{c.market} · {c.symbol}</p><SelectionReviewStatus key={review?.runId ?? c.instrumentId} summary={review} loaded={reviewLoaded} zh={zh} /><SelectionBoardAction runId={run.id} candidate={c} zh={zh} /><SelectionResearchAction runId={run.id} candidate={c} zh={zh} /><CompanyLeads runId={run.id} candidate={c} zh={zh} /><h4>{zh ? "为什么匹配" : "Why it matches"}</h4>{c.rules.length ? <ul>{c.rules.map(r => <li key={r.field}>{label(r.field, zh)}：{number(r.value)} · {number(r.min)} ～ {number(r.max)} · {label(r.state, zh)}</li>)}</ul> : <p>{zh ? "未设置数值条件，仅展示当前可计算行情。" : "No numeric conditions; showing available quote observations."}</p>}<h4>{zh ? "尚未核实" : "Unverified facts"}</h4><ul>{[...run.result.blockers, ...c.reasons].map((r, i) => <li key={`${r}-${i}`}>{label(r, zh)}</li>)}</ul><p>{zh ? `已检查 ${checked} 项 / 未知 ${unknown} 项 / 不适用 ${na} 项` : `Checked ${checked} / Unknown ${unknown} / Not applicable ${na}`}</p><ul>{c.risks.map(r => <li key={r.item}>{label(r.item, zh)}：{label(r.state, zh)} · {label(r.reason, zh)}{r.checkedAtMs && <small>{zh ? "检查于 " : "Checked "}{new Date(r.checkedAtMs).toLocaleString()}</small>}{r.validUntilMs && <small>{zh ? "有效至 " : "Valid until "}{new Date(r.validUntilMs).toLocaleString()}</small>}</li>)}</ul><h4>{zh ? "什么变化会推翻判断" : "What invalidates the result"}</h4><p>{zh ? "条件不再满足、风险确认或检查过期、来源更正及范围变化均需重新运行。历史结果保留原始输入。" : "Rerun when conditions fail, risks emerge or expire, observations are corrected, or the universe changes. History retains original inputs."}</p><h4>{zh ? "适用观察期限" : "Observation horizon"}</h4><p>{zh ? "仅适用于本次冻结行情的条件观察，不提供持有期限、目标价或上涨概率。后续 AI 核查在独立区块显示。" : "Condition observation for this frozen input only. No holding horizon, target price or return probability. Follow-up AI review appears separately."}</p></aside>;
}
