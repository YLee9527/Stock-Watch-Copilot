import { useEffect, useRef, useState } from "react";
import { Select } from "../Select";
import { selectionService } from "../../services/selection/SelectionService";
import { selectionError } from "../../services/selection/presentation";
import type { Candidate, SelectionBoardTargets } from "../../types/selection";

export function SelectionBoardAction({ runId, candidate, zh }: { runId: string; candidate: Candidate; zh: boolean }) {
  const [targets, setTargets] = useState<SelectionBoardTargets | null>(null);
  const [lane, setLane] = useState("");
  const [card, setCard] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const epoch = useRef(0);
  useEffect(() => {
    const current = ++epoch.current;
    setTargets(null); setError(""); setMessage(""); setBusy(false); locked.current = false;
    if (!(candidate.formal || candidate.previewEligible)) return;
    setBusy(true); locked.current = true;
    void selectionService.boardTargets(runId, candidate.instrumentId).then(value => {
      if (current !== epoch.current) return;
      setTargets(value); setLane(value.lanes[0]?.id ?? ""); setCard(value.existing.length === 1 ? value.existing[0].cardId : "");
    }).catch(e => { if (current === epoch.current) setError(selectionError(e, zh)); })
      .finally(() => { if (current === epoch.current) { setBusy(false); locked.current = false; } });
    return () => { epoch.current += 1; };
  }, [runId, candidate.instrumentId, candidate.formal, candidate.previewEligible, zh]);
  async function refresh() {
    if (locked.current) return;
    const current = epoch.current; locked.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const value = await selectionService.boardTargets(runId, candidate.instrumentId);
      if (current !== epoch.current) return;
      setTargets(value);
      setLane(old => value.lanes.some(item => item.id === old) ? old : value.lanes[0]?.id ?? "");
      setCard(old => value.existing.some(item => item.cardId === old) ? old : value.existing.length === 1 ? value.existing[0].cardId : "");
    } catch (e) { if (current === epoch.current) setError(selectionError(e, zh)); }
    finally { if (current === epoch.current) { setBusy(false); locked.current = false; } }
  }
  async function act() {
    if (locked.current) return;
    const current = epoch.current; locked.current = true; setBusy(true); setError("");
    try {
      if (targets?.existing.length) { if (card) await selectionService.locateCard(card); }
      else {
        const result = await selectionService.addToBoard(runId, candidate.instrumentId, lane);
        if (current !== epoch.current) return;
        setTargets(result.targets); setCard(result.targets.existing.length === 1 ? result.targets.existing[0].cardId : "");
        setMessage(result.created ? (zh ? "已加入看板；计划价、持仓及置顶需由你另行设置。" : "Added to the watchboard. Plans, positions and pins remain user-controlled.") : (zh ? "看板已存在该股票，请选择定位目标。" : "Already on the watchboard. Choose the card to locate."));
      }
    } catch (e) { if (current === epoch.current) setError(selectionError(e, zh)); }
    finally { if (current === epoch.current) { setBusy(false); locked.current = false; } }
  }
  if (!(candidate.formal || candidate.previewEligible)) return null;
  return <section className="selection-board-action" aria-label={zh ? "加入或定位看板" : "Add or locate on watchboard"}>
    <h4>{zh ? "看板" : "Watchboard"}</h4>
    <button type="button" disabled={busy} onClick={() => void refresh()}>{zh ? "刷新看板位置" : "Refresh watchboard locations"}</button>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {targets && (targets.existing.length ? <>
      <p>{zh ? "已有卡片将保持不变，不重复添加。" : "Existing cards remain unchanged; no duplicate is added."}</p>
      <Select aria-label={zh ? "定位已有卡片" : "Existing card to locate"} value={card} disabled={busy} onChange={e => setCard(e.target.value)}><option value="">{zh ? "选择已有卡片" : "Choose an existing card"}</option>{targets.existing.map(c => <option key={c.cardId} value={c.cardId}>{c.laneName} · {candidate.name}</option>)}</Select>
      <button type="button" disabled={busy || !card} onClick={() => void act()}>{zh ? "定位已有卡片" : "Locate existing card"}</button>
    </> : targets.lanes.length ? <>
      <Select aria-label={zh ? "加入的分类栏" : "Target lane"} value={lane} disabled={busy} onChange={e => setLane(e.target.value)}>{targets.lanes.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
      <button type="button" disabled={busy || !lane} onClick={() => void act()}>{busy ? (zh ? "正在加入…" : "Adding…") : (zh ? "加入看板" : "Add to watchboard")}</button>
    </> : <p>{zh ? "请先在看板创建分类栏，再刷新看板位置。" : "Create a lane on the watchboard, then refresh locations."}</p>)}
  </section>;
}
