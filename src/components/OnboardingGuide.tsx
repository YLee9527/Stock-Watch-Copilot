import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { SupportedLanguage } from "../services/i18n/I18nService";
import "./onboardingGuide.css";

export const ONBOARDING_VERSION = 1;
const content = {
  "zh-CN": [
    ["认识看板", "把关注的股票，放在一起。", "每个分栏都是你自己的分类，股票卡片展示价格、涨跌和当日趋势。先建立观察列表，再逐步完善你的研究。", "分栏横向排列，股票在栏内纵向排列。", "分栏多时左右滚动，股票多时在分栏内上下滚动。"],
    ["添加股票", "从第一张股票卡片开始。", "在目标分栏点击“＋ 新增股票”，选择市场并输入股票代码，即可加入观察列表。也可以使用顶部工具栏快速添加。", "点击“新增卡片栏”，建立自己的分类。", "需要发现更多 A 股？打开“新增股票”右侧的“A 股市场中心”。"],
    ["拖拽整理", "让看板符合你的观察习惯。", "按住卡片左上角的拖拽手柄，将股票拖到其他分栏，或调整它在当前分栏的位置。", "分栏也可以拖拽调整先后顺序。", "顶部搜索框可以快速筛选股票名称或代码。"],
    ["行情与隐私", "看清涨跌，也照顾隐私。", "红色表示上涨，绿色表示下跌。卡片上的小折线展示当日走势；右键卡片可打开计划价格、交易与收益或股票详情。", "点击累计收益旁的眼睛按钮，统一显示或隐藏持仓、成本与收益。", "记录交易仅用于本地持仓与收益统计，不会向券商下单。"],
    ["Agent 研究", "提出问题，继续追问。", "切换到顶部的“Agent 工作台”，选择股票并提出问题。也可以右键股票卡片，选择“交给 Agent 研究”。", "首次研究前，请在设置中配置模型与研究组件。", "在同一个任务里查看报告、核查证据并继续追问；展开／并排图标可以调整布局。"],
    ["顶部悬挂", "重点股票，抬手就能看到。", "右键股票卡片，选择“置顶窗口”。只要存在置顶卡片，悬挂功能就自动可用。", "鼠标向上移到屏幕最顶部，悬挂卡片落下；移开顶部后收回。", "取消最后一张卡片的置顶后，悬挂功能自动停用。"],
  ],
  "en-US": [
    ["Your board", "Keep the stocks you follow together.", "Organize stocks into your own lanes. Cards show the current price, daily change and intraday trend. Start with a watchlist and build your research over time.", "Lanes run horizontally; stock cards stack vertically.", "Scroll sideways for more lanes, or within a lane for more stocks."],
    ["Add stocks", "Start with your first stock card.", "Click Add Stock in a lane, choose the market and enter a ticker. The toolbar also offers a quick way to add a stock.", "Use Add Lane to create a category of your own.", "Explore A-shares with Market Center, next to Add Stock."],
    ["Organize", "Arrange the board your way.", "Drag a card by its upper-left handle to another lane or reorder it within the same lane.", "Drag lane handles to change the order of categories.", "Use the search field to filter by stock name or ticker."],
    ["Quotes & privacy", "Read the moves. Keep details private.", "Red means up and green means down. The small chart shows the intraday trend. Right-click a card for planned prices, trades and returns, or details.", "The eye button beside total return shows or hides positions, costs and returns everywhere.", "Trade records track local positions and returns; they do not place brokerage orders."],
    ["Agent research", "Ask a question. Keep exploring.", "Open Agent workspace and choose a stock, or right-click a card and select Research with Agent.", "Configure a model and research components in Settings before your first research task.", "Read reports, inspect evidence and follow up in the same task. Use the expand/split icon to change the layout."],
    ["Hanging cards", "Keep important stocks within reach.", "Right-click a card and choose Pin Window. Hanging cards become available automatically whenever stocks are pinned.", "Move the pointer upward to the very top edge to reveal them. Move away to retract.", "Unpin the final stock to disable hanging cards automatically."],
  ]
};
export function OnboardingGuide({ language, onFinish }: { language: SupportedLanguage; onFinish: () => void }) {
  const zh = language === "zh-CN", steps = content[language];
  const [step, setStep] = useState(0);
  const root = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const finish = useRef(onFinish); finish.current = onFinish;
  useEffect(() => {
    const previous = document.activeElement;
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  useEffect(() => { heading.current?.focus(); }, [step]);
  const item = steps[step];
  return <div className="onboarding-backdrop">
    <div className="onboarding-guide" ref={root} role="dialog" aria-modal="true" aria-labelledby="guide-title" onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); finish.current(); }
      if (event.key !== "Tab") return;
      const controls = root.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === heading.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }}>
      <div className="onboarding-top"><span className="app-logo" aria-hidden="true" /><b>{zh ? "新手指南" : "Quick start"}</b><button type="button" className="ghost-btn" onClick={onFinish}>{zh ? "跳过引导" : "Skip guide"}</button></div>
      <div className="onboarding-body">
        <div className={`guide-visual guide-scene-${step}`} aria-hidden="true" key={`visual-${step}`}>
          <div className="guide-window-bar"><i /><i /><i /></div>
          {step === 4 ? <div className="guide-research-demo"><span>{zh ? "我的研究问题" : "My research question"}</span><div className="guide-chat-bubble">{zh ? "哪些变化值得关注？" : "Which changes matter?"}</div><div className="guide-report-demo"><b>{zh ? "研究报告" : "Research report"}</b><i /><i /><i /><small>{zh ? "证据与来源 ↗" : "Evidence & sources ↗"}</small></div></div>
          : step === 5 ? <div className="guide-hanging-demo"><svg viewBox="0 0 320 110"><path d="M0 0Q160 150 320 0" /></svg>{[0, 1].map(i => <div className="guide-pin-card" key={i} style={{ "--i": i } as CSSProperties}><span /><b>{zh ? "重点股票" : "Pinned stock"}</b><strong>{i ? "86.32" : "24.80"}</strong><Trend /></div>)}</div>
          : <><div className="guide-demo-toolbar"><span>{zh ? "搜索股票 / 代码" : "Search stocks"}</span><b>{step === 3 ? "*** ◉" : "+"}</b></div><div className="guide-lanes">{[0, 1].map(i => <div className="guide-lane" key={i}><b>{zh ? (i ? "持续跟踪" : "重点关注") : (i ? "Track" : "Focus")}</b><div className={`guide-stock ${step === 2 && !i ? "guide-drag-card" : ""}`}><span>⠿ {zh ? "自选股票" : "Watch stock"}</span><strong>{i ? "86.32" : "24.80"}</strong><Trend />{step === 3 && <small>{zh ? "持仓 ***　收益 ***" : "Position ***　Return ***"}</small>}</div><div className={`guide-add ${step === 1 && !i ? "guide-add-pulse" : ""}`}>＋ {zh ? "新增股票" : "Add stock"}</div></div>)}</div></>}
          <span className="guide-demo-caption">{zh ? "功能示意 · 非实时行情" : "Illustration · Not live quotes"}</span>
        </div>
        <div className="guide-copy" key={`copy-${step}`}>
          <p className="guide-step-label">{String(step + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")} · {item[0]}</p>
          <h1 ref={heading} tabIndex={-1} id="guide-title">{item[1]}</h1>
          <p className="guide-description">{item[2]}</p>
          <ul><li>{item[3]}</li><li>{item[4]}</li></ul>
        </div>
      </div>
      <footer className="guide-footer"><div className="guide-progress" aria-label={zh ? "引导进度" : "Guide progress"}>{steps.map((s, i) => <button key={s[0]} type="button" aria-label={`${i + 1}. ${s[0]}`} aria-current={i === step ? "step" : undefined} onClick={() => setStep(i)} />)}</div><div><button className="ghost-btn" type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>{zh ? "上一步" : "Back"}</button><button className="solid-btn" type="button" onClick={() => step === steps.length - 1 ? onFinish() : setStep(step + 1)}>{step === steps.length - 1 ? (zh ? "开始使用" : "Get started") : (zh ? "下一步" : "Next")}</button></div></footer>
    </div>
  </div>;
}
function Trend() { return <svg className="guide-trend" viewBox="0 0 110 35" fill="none"><path d="M2 30L15 24L26 28L38 15L51 20L64 11L76 16L89 6L108 2" /></svg>; }
