import { useMemo, useState } from "react";
import type { SelectionRun } from "../../types/selection";
import { observeSelection, peerFields, selectionOverlap, type PeerField } from "../../services/selection/analytics";
import { selectionLabel as label, selectionNumber as number } from "../../services/selection/presentation";
import { Select } from "../Select";

const percent = (value: number | null) => value == null ? "—" : `${(100 * value).toFixed(1)}%`;
export function SelectionObservations({ run, zh }: { run: SelectionRun; zh: boolean }) {
  const [field, setField] = useState<PeerField>("amount"), [preview, setPreview] = useState(false);
  const report = useMemo(() => observeSelection(run, field, preview), [run, field, preview]);
  const reason = (value: string) => ({ ranked: zh ? "可比较" : "Comparable", industryUnknown: zh ? "行业未知" : "Unknown industry", industryVersionUnknown: zh ? "行业版本未知" : "Unknown classification version", valueMissing: zh ? "字段缺失" : "Missing value", valueInvalid: zh ? "字段异常" : "Invalid value", smallSample: zh ? "同行有效样本不足 20" : "Fewer than 20 valid peers" })[value] ?? value;
  const size = (value: string) => ({ below10bn: zh ? "小于 100 亿元" : "Below CNY 10bn", "10to100bn": zh ? "100 至不足 1000 亿元" : "CNY 10bn–<100bn", "100bnPlus": zh ? "1000 亿元及以上" : "CNY 100bn+", unknown: zh ? "市值未知" : "Unknown cap" })[value] ?? value;
  return <details className="selection-observations"><summary>{zh ? "行业内观察与候选集中度" : "Peer observations and candidate concentration"}</summary>
    <p>{zh ? "仅描述本次冻结候选中的行情数值位置，比较范围受筛选条件影响，不代表全行业、专业质量分或收益概率。数值更高不等于更好；不会生成跨行业总榜。行业相同也不证明商业模式可比。" : "Describes quote values within this frozen candidate set, which is affected by its filters. This is not the full industry, a professional score or a return probability. Higher is not better; there is no cross-industry leaderboard. A shared industry does not prove comparable businesses."}</p>
    <label><input type="checkbox" checked={preview} onChange={e => setPreview(e.target.checked)} />{zh ? "纳入预览候选作观察（风险仍未核实）" : "Observe preview candidates (risks remain unverified)"}</label>
    <label>{zh ? "对比字段" : "Field"}<Select aria-label={zh ? "行业内对比字段" : "Peer comparison field"} value={field} onChange={e => setField(e.target.value as PeerField)}>{peerFields.map(f => <option key={f} value={f}>{label(f, zh)}</option>)}</Select></label>
    <p>{zh ? `范围：${preview ? "含预览的匹配候选" : "正式候选"} ${report.total} 只。至少 20 个同一行业及分类版本的有效值才给出百分位；缺值不计入分母、不补零、不切全市场。` : `Scope: ${report.total} ${preview ? "matching candidates including previews" : "formal candidates"}. Percentiles require 20 valid values with the same industry and classification version. Missing values are not zero and do not enter the denominator; no whole-market fallback.`}</p>
    <p>{zh ? `对比定义 ${report.version}；并列百分位 =（更低值数量 + 同值数量的一半）/ 有效样本数。这里的百分位表示数值位置，不是股票推荐名次。` : `Definition ${report.version}; percentile = (lower values + half of tied values) / valid peers. This is a value position, not a recommendation rank.`}</p>
    <div className="selection-table-scroll"><table><thead><tr>{[zh ? "股票" : "Security", zh ? "行业 / 版本" : "Industry / version", zh ? "原始值" : "Raw value", zh ? "有效样本" : "Valid peers", zh ? "数值百分位" : "Value percentile", zh ? "状态" : "State"].map(text => <th key={text}>{text}</th>)}</tr></thead><tbody>{report.rows.slice(0, 50).map(row => <tr key={row.instrumentId}><td>{row.name}<small>{row.instrumentId}</small></td><td>{row.industry ?? (zh ? "未知" : "Unknown")}<small>{row.industryVersion ?? (zh ? "版本未知" : "Unknown version")}</small></td><td>{number(row.value)}</td><td>{row.sampleCount}</td><td>{percent(row.percentile)}</td><td>{reason(row.reason)}</td></tr>)}</tbody></table></div>
    {!report.total && <p>{zh ? "此范围没有候选，集中度和排名均不可评估。" : "No candidates in this scope; concentration and ranks are unavailable."}</p>}
    {report.rows.length > 50 && <p>{zh ? `共 ${report.rows.length} 只，观察表展示前 50 只；集中度使用全部候选。` : `${report.rows.length} candidates; table shows 50 and concentration uses all.`}</p>}
    <h4>{zh ? "行业分布（按股票数量）" : "Industry distribution (security counts)"}</h4><p>{zh ? "未知行业或版本单独统计；以下为候选数量占比，不是持仓权重，也不设自动配置上限。" : "Unknown industries/versions are separate. Shares are candidate counts, not portfolio weights or automatic allocation limits."}</p>
    <p>{zh ? "行业或版本未知的候选数：" : "Candidates with unknown industry/version: "}{report.industryExposure.find(e => e.key === "unknown")?.count ?? 0}</p><ul>{report.industryExposure.slice(0, 20).map(e => <li key={e.key}>{e.industry ?? (zh ? "行业/版本未知" : "Unknown industry/version")}{e.version ? ` · ${e.version}` : ""}：{e.count} · {percent(e.share)}</li>)}</ul>
    {report.industryExposure.length > 20 && <p>{zh ? `共 ${report.industryExposure.length} 个分类组，展示数量最多的 20 组。` : `${report.industryExposure.length} groups; showing the largest 20.`}</p>}
    <h4>{zh ? "市值分布（按股票数量）" : "Market-cap distribution (security counts)"}</h4><ul>{report.sizeExposure.map(e => <li key={e.key}>{size(e.key)}：{e.count} · {percent(e.share)}</li>)}</ul>
  </details>;
}

export function SelectionOverlap({ previous, current, zh }: { previous: SelectionRun; current: SelectionRun; zh: boolean }) {
  const [preview, setPreview] = useState(false);
  const result = useMemo(() => selectionOverlap(previous, current, preview), [previous, current, preview]);
  const warning = (key: string) => ({ previewIncluded: zh ? "包含数据不足预览，风险未放行" : "Includes unverified previews", differentCutoffs: zh ? "截止时点或快照模式不同" : "Different cutoffs or snapshot modes", differentProviders: zh ? "数据源不同" : "Different providers", differentUniverse: zh ? "证券池不同" : "Different universes", differentStrategies: zh ? "策略或策略版本不同" : "Different strategies or versions", differentClassifications: zh ? "行业分类版本不同" : "Different classification versions" })[key] ?? key;
  return <section className="selection-overlap" aria-label={zh ? "候选重合观察" : "Candidate overlap"}>
    <h4>{zh ? "候选重合与共同条件" : "Candidate overlap and common filters"}</h4>
    <label><input type="checkbox" checked={preview} onChange={e => setPreview(e.target.checked)} />{zh ? "重合统计包含预览候选" : "Include preview candidates in overlap"}</label>
    <p>{zh ? `旧运行 ${result.leftCount} 只 / 本次 ${result.rightCount} 只，共同 ${result.common.length} 只，并集 ${result.unionCount} 只；交集/并集 ${percent(result.jaccard)}，占旧运行 ${percent(result.leftShare)}、占本次 ${percent(result.rightShare)}。` : `Previous ${result.leftCount} / current ${result.rightCount}; common ${result.common.length}, union ${result.unionCount}. Intersection/union ${percent(result.jaccard)}; previous share ${percent(result.leftShare)}, current share ${percent(result.rightShare)}.`}</p>
    <p>{zh ? "重合不代表多份独立证据，不叠加分数或提高推荐等级。相同字段可能带来共同暴露；这里未估计因子相关性。" : "Overlap is not independent evidence and does not add scores or recommendation strength. Shared fields may create common exposure; factor correlations are not estimated here."}</p>
    <p>{zh ? "共同使用的条件字段：" : "Shared filter fields: "}{result.sharedFields.length ? result.sharedFields.map(f => label(f, zh)).join(" / ") : (zh ? "无显式共同条件；不证明独立" : "No explicit shared filters; independence is not established")}</p>
    <p>{zh ? "边界相同的共同条件：" : "Identical filter bounds: "}{result.identicalFilters.length ? result.identicalFilters.map(c => `${label(c.field, zh)} ${number(c.min)} ～ ${number(c.max)}`).join(" / ") : (zh ? "无" : "None")}</p>
    {!!result.warnings.length && <ul>{result.warnings.map(key => <li key={key}>{warning(key)}</li>)}</ul>}
    {!result.unionCount && <p>{zh ? "两次均无该范围候选，重合率未知，不显示为 0%。" : "Both sets are empty; overlap is unknown, not 0%."}</p>}
    <details><summary>{zh ? `查看共同证券（${result.common.length}）` : `Shared securities (${result.common.length})`}</summary><ul>{result.common.slice(0, 50).map(id => <li key={id}>{id}</li>)}</ul>{result.common.length > 50 && <p>{zh ? "最多展示 50 只；统计使用全部。" : "Showing 50; statistics use all."}</p>}</details>
    <small>{result.version}</small>
  </section>;
}
