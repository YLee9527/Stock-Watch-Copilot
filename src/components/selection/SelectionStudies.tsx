import { useEffect, useRef, useState } from "react";
import type { SelectionRun, StudyInputView, StudyPlan, StudyView } from "../../types/selection";
import { selectionService } from "../../services/selection/SelectionService";
import { selectionError, selectionLabel as label, selectionNumber as number } from "../../services/selection/presentation";

type FeeField = "commissionBps" | "minimumCommissionCny" | "sellStampTaxBps" | "transferBps" | "participationPercent";
const feeNames: Record<FeeField, [string, string]> = { commissionBps: ["每边佣金（每万元）", "Commission per side (CNY per 10k)"], minimumCommissionCny: ["每笔最低佣金（元）", "Minimum commission (CNY)"], sellStampTaxBps: ["卖出印花税（每万元）", "Sell stamp tax (CNY per 10k)"], transferBps: ["每边过户费（每万元）", "Transfer per side (CNY per 10k)"], participationPercent: ["成交额参与上限（%）", "Volume participation cap (%)"] };
export function SelectionStudies({ run, zh }: { run: SelectionRun | null; zh: boolean }) {
  const [open, setOpen] = useState(false), [studies, setStudies] = useState<StudyView[]>([]);
  const [name, setName] = useState(""), [benchmark, setBenchmark] = useState(""), [benchmarkVersion, setBenchmarkVersion] = useState("");
  const [horizons, setHorizons] = useState("20,60,120"), [sampleLimit, setSampleLimit] = useState(20), [allowUnverified, setAllowUnverified] = useState(false);
  const [fees, setFees] = useState<Record<FeeField, string>>({ commissionBps: "", minimumCommissionCny: "", sellStampTaxBps: "", transferBps: "", participationPercent: "" });
  const [slippage, setSlippage] = useState("10,30,50"), [confirmed, setConfirmed] = useState(false);
  const [inputs, setInputs] = useState<Record<string, StudyInputView[]>>({}), [deleting, setDeleting] = useState<StudyView | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const token = useRef(0), locked = useRef(false), request = useRef<{ signature: string; key: string } | null>(null);
  const [seed, setSeed] = useState(() => crypto.randomUUID().replaceAll("-", ""));
  useEffect(() => { token.current++; setConfirmed(false); setError(""); setMessage(""); return () => { token.current++; }; }, [run?.id]);
  useEffect(() => { if (!open) return; let cancelled = false; void selectionService.studyList().then(rows => { if (!cancelled) setStudies(rows); }).catch(e => { if (!cancelled) setError(selectionError(e, zh)); }); return () => { cancelled = true; }; }, [open, run?.id, zh]);
  const list = (raw: string) => raw.split(/[,，]/).map(s => s.trim() === "" ? NaN : Number(s.trim()));
  const horizonValues = list(horizons), slipValues = list(slippage);
  const valid = name.trim() && benchmark.trim() && benchmarkVersion.trim() && horizonValues.length > 0 && horizonValues.length <= 6 && horizonValues.every(v => Number.isInteger(v) && v >= 1 && v <= 750) && new Set(horizonValues).size === horizonValues.length && slipValues.length > 0 && slipValues.length <= 6 && new Set(slipValues).size === slipValues.length && slipValues.every(v => Number.isFinite(v) && v >= 0 && v <= 1000) && Object.values(fees).every(v => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0) && Number(fees.participationPercent) > 0 && Number(fees.participationPercent) <= 100 && Number.isInteger(sampleLimit) && sampleLimit >= 1 && sampleLimit <= 200;
  async function perform(action: () => Promise<void>) {
    if (locked.current) return; locked.current = true; setBusy(true); setError(""); setMessage("");
    const generation = token.current;
    try { await action(); } catch (e) { if (generation === token.current) setError(selectionError(e, zh)); }
    finally { locked.current = false; setBusy(false); }
  }
  async function create() {
    if (!run || !valid || !confirmed) return;
    const generation = token.current;
    const plan: StudyPlan = { name: name.trim(), benchmarkName: benchmark.trim(), benchmarkVersion: benchmarkVersion.trim(), horizonsTradingDays: horizonValues, sampleLimit, seed, allowUnverified,
      costs: { commissionBps: Number(fees.commissionBps), minimumCommissionCny: Number(fees.minimumCommissionCny), sellStampTaxBps: Number(fees.sellStampTaxBps), transferBps: Number(fees.transferBps), participationLimit: Number(fees.participationPercent) / 100, slippageBps: slipValues } };
    const signature = JSON.stringify({ id: run.id, plan });
    if (request.current?.signature !== signature) request.current = { signature, key: crypto.randomUUID() };
    await selectionService.studyCreate(run.id, plan, request.current.key);
    if (generation !== token.current) return;
    setStudies(await selectionService.studyList()); setConfirmed(false); setSeed(crypto.randomUUID().replaceAll("-", "")); request.current = null;
    setMessage(zh ? "观察协议已登记。请以后更新市场并用相同条件重新筛选，再封存新的输入。此步骤没有调用模型。" : "Protocol registered. Later, update market data and rerun identical conditions to seal a new input. No model was called.");
  }
  function changed() { setConfirmed(false); }
  return <section className="selection-studies" aria-label={zh ? "前向观察与抽样" : "Forward observations and sampling"}>
    <button type="button" disabled={busy} onClick={() => setOpen(v => !v)}>{zh ? "前向观察与抽样…" : "Forward observations and sampling…"}</button>
    {open && <>
      <p>{zh ? "先登记规则、评价期限、基准口径、费用假设和抽样方式，之后封存新输入。记录只在本机保存，校验可发现意外变化，不是第三方时间存证；不证明策略有效，也不用于 AI 收益增量结论。" : "Register rules, horizons, benchmark definitions, cost assumptions and sampling before sealing later inputs. Local integrity checks are not trusted timestamp attestation, strategy validation or proof of AI return improvement."}</p>
      {run ? <details><summary>{zh ? "从当前条件登记观察协议" : "Register a protocol from current conditions"}</summary>
        <p>{run.name || label(run.request.strategyId,zh)} · {run.input.providerId} · {zh ? "基于当前参数，不将本次已有结果当成事前样本" : "Uses current parameters; existing results are not prospective samples"}</p>
        <fieldset disabled={busy} onChange={changed}>
          <label>{zh ? "观察名称" : "Name"}<input aria-label={zh ? "观察名称" : "Observation name"} value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
          <label>{zh ? "评价窗口（市场交易日，逗号分隔）" : "Horizons (market sessions, comma-separated)"}<input aria-label={zh ? "评价窗口" : "Observation horizons"} value={horizons} onChange={e => setHorizons(e.target.value)} /></label>
          <label>{zh ? "比较基准名称" : "Benchmark name"}<input aria-label={zh ? "比较基准名称" : "Benchmark name"} value={benchmark} maxLength={120} onChange={e => setBenchmark(e.target.value)} /></label>
          <label>{zh ? "基准比较口径 / 版本" : "Benchmark definition / version"}<input aria-label={zh ? "基准比较口径" : "Benchmark definition"} value={benchmarkVersion} maxLength={120} onChange={e => setBenchmarkVersion(e.target.value)} /></label>
          <p>{zh ? "基准尚未接入。本表仅登记研究假设，不能据此计算超额收益；评价日期还需覆盖目标年份的交易日历。" : "Benchmark data is not connected. This records assumptions only; excess returns require actual data, and horizons require a verified calendar."}</p>
          <label>{zh ? "每次最多抽样数" : "Sample limit per input"}<input aria-label={zh ? "每次最多抽样数" : "Sample limit"} type="number" min={1} max={200} value={sampleLimit} onChange={e => setSampleLimit(Number(e.target.value))} /></label>
          <label><input type="checkbox" checked={allowUnverified} onChange={e => setAllowUnverified(e.target.checked)} />{zh ? "允许记录未核实快照，只作方法演示（不算正式验证）" : "Allow unverified snapshots for method demonstrations only"}</label>
          <h4>{zh ? "费用与成交假设" : "Cost and execution assumptions"}</h4><p>{zh ? "请填写自己的研究假设；未知不能按零处理。滑点 10/30/50 个基点只是预设敏感性场景，不是实际成交费用。当前不执行成交模拟。" : "Enter your research assumptions; unknown does not mean zero. Slippage scenarios of 10/30/50 bps are sensitivity assumptions, not actual costs. No execution simulation runs here."}</p>
          {(Object.keys(feeNames) as FeeField[]).map(key => <label key={key}>{feeNames[key][zh ? 0 : 1]}<input aria-label={feeNames[key][zh ? 0 : 1]} type="number" min={0} step="any" value={fees[key]} onChange={e => setFees(old => ({ ...old, [key]: e.target.value }))} /></label>)}
          <label>{zh ? "滑点场景（基点，逗号分隔）" : "Slippage scenarios (bps)"}<input aria-label={zh ? "滑点场景" : "Slippage scenarios"} value={slippage} onChange={e => setSlippage(e.target.value)} /></label>
          <details><summary>{zh ? "抽样标识与范围" : "Sampling identity and scope"}</summary><p>{seed}</p><p>{zh ? "按冻结列表在同一行业中的前/中/后段、行业版本和风险状态分层，包含未匹配、待核实及排除对象。抽样标识固定后可复算，不自动调用 AI，也不改变筛选结果。预算不足时保留未覆盖层，不能外推全体。" : "Stratifies frozen within-industry list bands, classification versions and risk states, including unmatched, unknown and excluded cases. The frozen seed permits replay without model calls or screening changes. Uncovered strata prevent population-wide inference."}</p></details>
        </fieldset>
        <label><input type="checkbox" disabled={busy || !valid} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{zh ? "确认登记这些研究假设；之后修改参数需新建协议，当前不开始 AI 或收益评估" : "Register these assumptions; later parameter changes require a new protocol. No AI or performance evaluation starts now"}</label>
        <button type="button" disabled={busy || !valid || !confirmed} onClick={() => void perform(create)}>{zh ? "登记观察协议" : "Register protocol"}</button>
      </details> : <p>{zh ? "先创建或打开一个筛选结果，才能登记条件或封存输入；已有观察记录仍可查看和单独删除。" : "Open a screening result to register conditions or seal an input; existing observations remain available."}</p>}
      <button type="button" disabled={busy} onClick={() => void perform(async () => setStudies(await selectionService.studyList()))}>{zh ? "刷新观察记录" : "Refresh observations"}</button>
      {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
      {studies.map(view => <details key={view.study.id} className="selection-study-record"><summary>{view.study.protocol.name} · {view.inputCount} {zh ? "份封存输入" : "sealed inputs"}</summary>
        <p>{zh ? "登记于 " : "Registered "}{new Date(view.study.protocol.createdAtMs).toLocaleString(zh ? "zh-CN" : "en-US")} · {view.study.protocol.horizonsTradingDays.join(" / ")} {zh ? "市场交易日" : "market sessions"}</p>
        <p>{view.originalReferenceAvailable ? (zh ? "原始参数来源可用" : "Original parameter reference available") : (zh ? "原始历史链接不可用，独立协议和封存副本保留" : "Original history link unavailable; independent protocol and sealed copies remain")}</p>
        <p>{label(view.study.protocol.parameters.strategyId,zh)} · {label(view.study.protocol.providerId,zh)} · {view.study.protocol.parameters.boards.map(b=>label(b,zh)).join(" / ")} · {view.study.protocol.parameters.conditions.map(c => `${label(c.field, zh)} ${number(c.min)}～${number(c.max)}`).join(" / ") || (zh ? "未设数值条件" : "No numeric conditions")}</p>
        <p>{zh ? "基准假设：" : "Benchmark assumption: "}{view.study.protocol.benchmarkName} · {view.study.protocol.benchmarkVersion}{zh ? "（未连接基准数据）" : " (benchmark data not connected)"}</p>
        <details><summary>{zh ? "已登记费用假设" : "Registered cost assumptions"}</summary><p>{zh ? "佣金/最低佣金/卖出印花税/过户费：" : "Commission / minimum / sell stamp / transfer: "}{[view.study.protocol.costs.commissionBps, view.study.protocol.costs.minimumCommissionCny, view.study.protocol.costs.sellStampTaxBps, view.study.protocol.costs.transferBps].map(v => number(v)).join(" / ")}</p><p>{zh ? "滑点基点：" : "Slippage bps: "}{view.study.protocol.costs.slippageBps.join(" / ")} · {zh ? "参与上限" : "Participation"} {number(100 * view.study.protocol.costs.participationLimit)}%</p></details>
        {run && <button type="button" disabled={busy || run.input.quoteGenerationId === view.study.protocol.baselineQuoteGeneration} onClick={() => void perform(async () => { const value = await selectionService.studySeal(view.study.id, run.id); setInputs(old => ({ ...old, [view.study.id]: [value, ...(old[view.study.id] ?? []).filter(r => r.id !== value.id)] })); setStudies(await selectionService.studyList()); })}>{zh ? "封存当前运行并抽样" : "Seal current run and sample"}</button>}
        {run?.input.quoteGenerationId === view.study.protocol.baselineQuoteGeneration && <p>{zh ? "请先更新市场并按相同条件重新筛选；登记时已经存在的行情不能作为后续样本。" : "Update market data and rerun identical conditions; the baseline generation is not a subsequent sample."}</p>}
        <button type="button" disabled={busy} onClick={() => void perform(async () => { const values = await selectionService.studyInputs(view.study.id); setInputs(old => ({ ...old, [view.study.id]: values })); })}>{zh ? "查看最近 20 份封存输入" : "View latest 20 sealed inputs"}</button>
        {(inputs[view.study.id] ?? []).map(input => <details key={input.id}><summary>{new Date(input.sealedAtMs).toLocaleString()} · {input.formalInput ? (zh ? "快照基础门禁通过" : "Snapshot gates passed") : (zh ? "未核实输入，仅作方法演示" : "Unverified input; method demonstration")}</summary>
          <p>{zh ? `总体 ${input.sampling.population} 只，抽样 ${input.sampling.selected.length} 只；${input.sampling.allStrataCovered ? "各现有层均有样本" : "有未覆盖分层，不能外推总体"}。` : `Population ${input.sampling.population}; sampled ${input.sampling.selected.length}. ${input.sampling.allStrataCovered ? "All existing strata sampled." : "Uncovered strata; no population-wide inference."}`}</p>
          <p>{input.originalReferenceAvailable ? (zh ? "原运行链接可用" : "Original run link available") : (zh ? "原运行链接不可用，独立封存副本保留" : "Original run link unavailable; independent sealed copy retained")}</p>
          <p>{zh ? "快照门禁不代表样本风险通过；这里尚无人工标注、收益、评价日期、AI 效果或第三方时序证明。" : "Snapshot gates do not clear sample risks. No labels, returns, maturity dates, AI effects or trusted time attestation are established."}</p>
          <ul>{input.sampling.strata.slice(0, 50).map(layer => <li key={layer.key}>{layer.industry ?? (zh ? "行业未知" : "Unknown industry")} · {layer.industryVersion ?? (zh ? "版本未知" : "Unknown version")} · {label(layer.riskState, zh)} · {({ front: zh ? "列表前段" : "List front", middle: zh ? "列表中段" : "List middle", back: zh ? "列表后段" : "List back" })[layer.listBand] ?? layer.listBand}：{layer.selected}/{layer.population} · {zh ? "层内展开系数" : "Within-stratum expansion"} {number(layer.withinStratumExpansion)}</li>)}</ul>
          {input.sampling.strata.length > 50 && <p>{zh ? `共 ${input.sampling.strata.length} 层，展示前 50 层；统计含全部。` : `${input.sampling.strata.length} strata; showing 50, statistics use all.`}</p>}
          <details><summary>{zh ? "抽样证券与校验标识" : "Sampled securities and integrity identity"}</summary><ul>{input.sampling.selected.map(member => <li key={member.instrumentId}>{member.instrumentId}</li>)}</ul><p>{input.fingerprint}</p><p>{input.sampling.version} · {input.sampling.seed}</p></details>
        </details>)}
        <button type="button" className="danger-secondary" disabled={busy} onClick={() => setDeleting(view)}>{zh ? "删除此观察协议…" : "Delete protocol…"}</button>
      </details>)}
      {deleting && <div role="alert"><p>{zh ? `将删除“${deleting.study.protocol.name}”及 ${deleting.inputCount} 份独立封存输入；不删除筛选历史或工作台任务。` : `Deletes ${deleting.study.protocol.name} and ${deleting.inputCount} independent sealed inputs. Screening history and research tasks remain.`}</p><button type="button" disabled={busy} onClick={() => setDeleting(null)}>{zh ? "取消" : "Cancel"}</button><button type="button" disabled={busy} onClick={() => void perform(async () => { await selectionService.studyDelete(deleting.study.id, deleting.inputCount); setDeleting(null); setStudies(await selectionService.studyList()); })}>{zh ? "确认删除观察记录" : "Confirm observation deletion"}</button></div>}
    </>}
  </section>;
}
