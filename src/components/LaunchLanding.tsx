import { useState, type CSSProperties } from "react";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import "./launchLanding.css";

export const LAUNCH_ENTERED_KEY = "stock-watch-launch-entered";
export function launchWasEntered(): boolean {
  try { return sessionStorage.getItem(LAUNCH_ENTERED_KEY) === "true"; } catch { return false; }
}
export function markLaunchEntered(): void {
  try { sessionStorage.setItem(LAUNCH_ENTERED_KEY, "true"); } catch { /* Entry still works without browser storage. */ }
}

export function LaunchLanding({ language, onEnter, onStartGuide }: {
  language: SupportedLanguage; onStartGuide: () => void; onEnter: (workspace: "board" | "agent") => void;
}) {
  const zh = language === "zh-CN";
  const [preview, setPreview] = useState(0);
  const features = zh ? [
    { title: "股票看板", note: "行情、持仓与计划，一眼掌握。" },
    { title: "Agent 研究", note: "从一个问题出发，找到有据的判断。" },
    { title: "悬挂卡片", note: "鼠标轻触屏幕顶部，重点股票随时可见。" }
  ] : [
    { title: "Watchlist", note: "Quotes, positions and plans at a glance." },
    { title: "Agent research", note: "Turn a question into an evidence-backed view." },
    { title: "Hanging cards", note: "Touch the top edge to glance at pinned stocks." }
  ];
  return <section className="launch-landing" aria-labelledby="launch-title">
    <div className="launch-copy">
      <div className="launch-identity"><span className="app-logo launch-logo" aria-hidden="true" /><span>Stock Watch <b>Copilot Pro</b></span></div>
      <p className="launch-eyebrow">{zh ? "你的股票观察与研究工作台" : "YOUR MARKET OBSERVATION DESK"}</p>
      <h1 id="launch-title">{zh ? <>看清变化，<br /><em>判断更有依据。</em></> : <>Watch the change.<br /><em>Find your perspective.</em></>}</h1>
      <p className="launch-description">{zh ? "把关注的股票、重要的变化和待解的问题，放在一个安静、有序的空间。" : "A calm, organized space for the stocks you follow, the changes that matter and the questions ahead."}</p>
      <div className="launch-actions">
        <button className="solid-btn launch-primary" onClick={() => onEnter("board")}>{zh ? "进入股票看板" : "Open watchlist"}<span aria-hidden="true">↗</span></button>
        <button className="ghost-btn" onClick={() => onEnter("agent")}>{zh ? "开始研究" : "Start research"}<span aria-hidden="true">→</span></button>
      </div>
      <button className="launch-guide-link" type="button" onClick={onStartGuide}>{zh ? "第一次使用？查看基本功能引导" : "New here? Take a quick tour"}</button>
      <p className="launch-footnote">{zh ? "持续观察 · 独立思考" : "Observe continuously · Think independently"}</p>
    </div>
    <div className="launch-showcase">
      <div className="launch-preview" key={preview} aria-hidden="true">
        <div className="launch-preview-bar"><span className="app-logo" /><b>{features[preview].title}</b><span className="launch-preview-dots">•••</span></div>
        <div className={`launch-scene launch-scene-${preview}`}>
          {preview === 0 && <div className="launch-mini-board">{[0, 1, 2].map(lane => <div className="launch-mini-lane" key={lane}>
            <div className="launch-mini-heading">{(zh ? ["重点关注", "观察中", "持续跟踪"] : ["Focus", "Watch", "Track"])[lane]}<span>{lane === 1 ? "2" : "1"}</span></div>
            {Array.from({ length: lane === 1 ? 2 : 1 }, (_, i) => <div className="launch-mini-card" key={i} style={{ "--delay": `${lane * 120 + i * 140}ms` } as CSSProperties}>
              <span className="launch-mini-name">{zh ? "自选股票" : "Watch stock"} {lane + i + 1}</span><strong>{["24.80", "86.32", "15.70"][lane]}</strong><MiniTrend down={lane === 1} /><span className={lane === 1 ? "launch-down" : "launch-up"}>{lane === 1 ? "−0.86%" : "+1.28%"}</span>
            </div>)}
          </div>)}</div>}
          {preview === 1 && <div className="launch-mini-research"><div className="launch-mini-question">{zh ? "近期有哪些值得关注的变化？" : "Which recent changes deserve attention?"}</div><div className="launch-mini-steps">{(zh ? ["准备资料", "核查证据", "形成判断"] : ["Gather sources", "Check evidence", "Build a view"]).map((text, i) => <span key={text} style={{ "--delay": `${i * 260}ms` } as CSSProperties}><i>✓</i>{text}</span>)}</div><div className="launch-mini-report"><b>{zh ? "研究摘要" : "Research summary"}</b><span /><span /><span /><div>{zh ? "结论与来源，始终放在一起。" : "Keep conclusions close to their sources."}</div></div></div>}
          {preview === 2 && <div className="launch-mini-hanging"><svg viewBox="0 0 420 120" preserveAspectRatio="none"><path d="M0 0 Q210 140 420 0" /></svg>{[0, 1, 2].map(i => <div className="launch-mini-hanger" key={i} style={{ "--i": i } as CSSProperties}><span className="launch-mini-hole" /><b>{zh ? "重点股票" : "Pinned stock"} {i + 1}</b><strong>{["24.80", "86.32", "15.70"][i]}</strong><MiniTrend down={i === 1} /></div>)}</div>}
        </div>
        <div className="launch-demo-label">{zh ? "界面演示 · 非实时行情" : "Interface preview · Illustrative data"}</div>
      </div>
      <div className="launch-feature-tabs" role="group" aria-label={zh ? "功能预览" : "Feature preview"}>{features.map((feature, i) => <button key={feature.title} aria-pressed={preview === i} onClick={() => setPreview(i)}><span>0{i + 1}</span>{feature.title}</button>)}</div>
      <p className="launch-preview-note" aria-live="polite">{features[preview].note}</p>
    </div>
  </section>;
}
function MiniTrend({ down = false }: { down?: boolean }) {
  return <svg className={`launch-mini-trend ${down ? "launch-down" : "launch-up"}`} viewBox="0 0 100 40" fill="none"><path d={down ? "M2 6L12 17L23 11L35 24L44 19L55 30L66 26L78 34L88 31L98 36" : "M2 34L12 25L23 29L35 18L44 23L55 12L66 16L78 7L88 11L98 3"} /></svg>;
}
