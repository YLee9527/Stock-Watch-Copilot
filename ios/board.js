"use strict";

// 本地示例快照。分时点与报价均为设计数据。
const catalog = [
  ["002463","沪电股份","SZ",93.69,2.30,[22,24,20,28,26,32,31,34,28,30,29,36,34,39,36,35,42,40,47,46,51,47,45,49,48,56,54,58,55,61,58,60]],
  ["300750","宁德时代","SZ",284.70,1.86,[14,12,17,16,24,22,20,23,19,25,22,29,28,35,33]],
  ["600519","贵州茅台","SH",1452.80,-0.75,[42,40,44,37,39,32,36,31,34,27,29,22,25,23]],
  ["601318","中国平安","SH",58.16,0.62,[16,18,13,16,19,23,18,24,20,26,23,27,25]],
  ["000858","五粮液","SZ",128.60,-1.12,[40,38,43,34,36,33,28,31,26,29,22,24]],
  ["600036","招商银行","SH",41.38,0.34,[17,15,18,17,21,20,24,21,19,22,23]],
  ["002475","立讯精密","SZ",36.21,1.45,[17,18,15,22,19,25,23,26,29,27,31]],
  ["000333","美的集团","SZ",72.36,-0.28,[32,30,31,27,29,28,25,28,26,24]]
].map(([id,name,market,price,pct,points])=>({id,name,market,price,pct,points}));
const byId = Object.fromEntries(catalog.map(s=>[s.id,s]));
const key = "guanyan-ios-board-demo-v1";
let saved = {};
try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
// 兼容初版 Demo 按栏目存储的自选记录，仅保留仍在自选中的股票。
const savedIds = Array.isArray(saved.cards) ? saved.cards : Object.keys(saved.cards ?? {});
const state = {
  cards: saved.cards ? catalog.filter(s => savedIds.includes(s.id)).map(s => s.id) : catalog.slice(0, 6).map(s => s.id),
  focus: Object.hasOwn(saved, "focus") ? saved.focus : "002463",
  theme: saved.theme ?? "system",
  provider: Object.hasOwn(providers, saved.provider) ? saved.provider : "sina"
};
let stockId = null, infoType = "全部", screen = null, opener = null, boardScroll = 0;
const content=document.querySelector("#content"), dialog=document.querySelector("dialog"), sheet=document.querySelector("#sheet-body");
const systemTheme=matchMedia("(prefers-color-scheme: dark)");
const icons = {
  sun: "<circle cx='12' cy='12' r='4'/><path d='M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2'/>",
  moon: "<path d='M20 15a8.5 8.5 0 0 1-11-11A9 9 0 1 0 20 15Z'/>",
  add: "<path d='M12 5v14M5 12h14'/>",
  search: "<circle cx='10.5' cy='10.5' r='6.5'/><path d='m16 16 5 5'/>",
  widget: "<rect x='3' y='3' width='18' height='18' rx='5'/><path d='M3 10h18m-11 0v11'/>",
  back: "<path d='m15 5-7 7 7 7'/>"
};
const icon=k=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[k]}</svg>`;
const color=s=>s.pct>0?"up":s.pct<0?"down":"flat";
const delta=s=>(s.pct>0?"+":"")+s.pct.toFixed(2)+"%";
const price=n=>n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const cards=()=>catalog.filter(s=>state.cards.includes(s.id));
function save(){try{localStorage.setItem(key,JSON.stringify(state))}catch{}}
function appearance(){
  const dark=state.theme==="dark" || (state.theme==="system" && systemTheme.matches);
  document.documentElement.dataset.theme=dark?"dark":"light";
  document.querySelector("#theme").innerHTML=icon(dark?"sun":"moon");
}
systemTheme.addEventListener("change",appearance);
function graph(s,mini=false){
  const width=mini?60:320,height=mini?24:70,p=s.points,lo=Math.min(...p),hi=Math.max(...p);
  const coords=p.map((n,i)=>[1+i*(width-2)/(p.length-1),height-4-(n-lo)/(hi-lo||1)*(height-8)]);
  const line=coords.map(x=>x.map(n=>n.toFixed(1)).join(",")).join(" ");
  return `<svg class="${mini?"mini "+color(s):"chart"}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${mini?"":`<path d="M0 20H320 M0 47H320" stroke="currentColor" opacity=".24" stroke-dasharray="3 5"/><polygon points="0,70 ${line} 320,70" fill="currentColor" opacity=".13"/>`}<polyline points="${line}" fill="none" stroke="currentColor" stroke-width="${mini?1.6:2.2}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
function button(action,label,which){return `<button class="circle" data-act="${action}" aria-label="${label}">${icon(which)}</button>`;}
function stockRow(s,action="open-stock",tail=""){
  return `<button class="item" data-act="${action}" data-id="${s.id}"><span class="stock-id"><strong>${s.name}</strong><small>${s.market} · ${s.id}</small></span>${graph(s,true)}<span class="values" data-quote="${s.id}"><strong>${price(s.price)}</strong><b class="${color(s)}">${delta(s)}</b></span>${tail}</button>`;
}
const axis='<div class="axis"><span>09:30</span><span>11:30 / 13:00</span><span>15:00</span></div>';
function hero(s){return `<button class="hero" data-act="open-stock" data-id="${s.id}"><div class="hero-top"><span class="hero-label"><i></i>重点关注</span><span class="hero-label">分时 · 示例回放</span></div><h2>${s.name}</h2><div class="hero-nums" data-quote="${s.id}"><strong>${price(s.price)}</strong><b class="${color(s)}">${delta(s)}</b></div>${graph(s)}${axis}</button>`;}
function render() {
  appearance();
  const stock = byId[stockId];
  if (stock) {
    content.innerHTML = `<div class="title"><div class="row">${button("board","返回看板","back")}
      <div><h1>${stock.name}</h1><small class="muted">${stock.market} · ${stock.id}</small></div></div>
      <button class="circle" data-act="manage" aria-label="管理自选股">•••</button></div>
      <div class="quote" data-quote="${stock.id}"><strong>${price(stock.price)}</strong><b class="${color(stock)}">${delta(stock)}</b></div>
      ${graph(stock)}${axis}${infoPage(stock,state.provider,infoType)}`;
    return;
  }
  const list = cards();
  const focused = list.find(s => s.id === state.focus);
  content.innerHTML = `<div class="title"><h1>自选看板</h1><div class="tools">${button("widgets","小组件预览","widget")}${button("search","搜索自选股","search")}${button("add","添加股票","add")}</div></div>
    ${focused ? hero(focused) : ""}
    <div class="section-head"><h2>自选股票</h2><small>${list.length} 只</small></div>
    ${list.map(s => stockRow(s)).join("") || '<div class="empty">还没有自选股票</div><button class="action" data-act="add">添加股票</button>'}`;
}
function showSheet(kind, title, html) {
  if (!dialog.open) opener = document.activeElement;
  screen = kind;
  document.querySelector("#sheet-title").textContent = title;
  sheet.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  document.querySelector("#back").focus({preventScroll:true});
}
function openStock(id) {
  if (!state.cards.includes(id)) return;
  if (dialog.open) dialog.close();
  boardScroll = window.scrollY;
  stockId = id;
  infoType = "全部";
  render();
  window.scrollTo(0,0);
  content.querySelector('[data-act="board"]').focus({preventScroll:true});
}
function returnToBoard() {
  const oldId = stockId;
  stockId = null;
  render();
  window.scrollTo(0,boardScroll);
  (content.querySelector(`.item[data-id="${oldId}"]`) ?? content.querySelector('[data-act="add"]')).focus({preventScroll:true});
}
function manageStock() {
  showSheet("manage",byId[stockId].name,`<div class="actions"><button class="action" data-act="focus">${state.focus === stockId ? "取消重点" : "设为重点"}</button><button class="action remove" data-act="remove">移出自选</button></div>`);
}
function updateMatches() {
  const adding = screen === "add";
  const query = sheet.querySelector("#lookup").value.trim().toLowerCase();
  const list = catalog.filter(s => state.cards.includes(s.id) !== adding && (s.name+s.market+s.id).toLowerCase().includes(query));
  sheet.querySelector("#matches").innerHTML = list.map(s => stockRow(s,adding ? "include" : "open-stock",adding ? icon("add") : "")).join("") || '<div class="empty">没有匹配的股票</div>';
}
function back() {
  if (screen === "remove") manageStock();
  else dialog.close();
}
document.querySelector("#back").innerHTML = icon("back");
document.querySelector("#back").onclick = back;
dialog.addEventListener("cancel",e => { e.preventDefault(); back(); });
dialog.addEventListener("click",e => { if (e.target === dialog) dialog.close(); });
dialog.addEventListener("close",() => {
  screen = null;
  if (opener?.isConnected) opener.focus({preventScroll:true});
});
document.querySelector("#theme").onclick = () => {
  state.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  save(); appearance();
};
document.addEventListener("change",e => {
  if (e.target.id !== "info-provider" || !Object.hasOwn(providers,e.target.value)) return;
  state.provider = e.target.value;
  save(); render();
  document.querySelector("#info-provider").focus({preventScroll:true});
});
document.addEventListener("input",e => { if (e.target.id === "lookup") updateMatches(); });
document.addEventListener("click",e => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const {act,id,value} = b.dataset;
  switch (act) {
    case "board": returnToBoard(); break;
    case "open-stock": openStock(id); break;
    case "info-type":
      infoType = value;
      render();
      content.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
      break;
    case "read-info": {
      const entry = informationExamples.find(n => n.key === value && n.stock === stockId && n.provider === state.provider);
      if (entry) showSheet("article",entry.type,`<article class="info-article"><p class="muted">示例内容 · ${byId[stockId].name} · ${entry.time}</p><h3>${entry.title}</h3><p>${entry.text}</p></article>`);
      break;
    }
    case "widgets": openWidgetPreview(); break;
    case "manage": manageStock(); break;
    case "search": case "add":
      showSheet(act,act === "add" ? "添加股票" : "搜索自选",'<label class="stack">名称或代码<input type="search" id="lookup" autocomplete="off" placeholder="搜索股票"></label><div id="matches"></div>');
      updateMatches();
      break;
    case "include": state.cards.push(id); save(); openStock(id); break;
    case "focus": state.focus = state.focus === stockId ? null : stockId; save(); dialog.close(); break;
    case "remove":
      showSheet("remove","移出自选",`<p>将${byId[stockId].name}移出看板？</p><div class="actions"><button class="action" data-act="manage">保留股票</button><button class="action remove" data-act="confirm-remove">确认移出</button></div>`);
      break;
    case "confirm-remove":
      state.cards = state.cards.filter(id => id !== stockId);
      if (state.focus === stockId) state.focus = null;
      save(); dialog.close(); returnToBoard();
      break;
  }
});
render();
