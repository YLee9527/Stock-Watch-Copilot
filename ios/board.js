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
const initial = {groups:["核心观察","长期跟踪","持仓"], cards:{"002463":"核心观察","300750":"核心观察","600519":"长期跟踪","601318":"持仓","000858":"长期跟踪","600036":"持仓"}, focus:"002463", alerts:{"002463":{dir:"above",price:98}}, theme:"system"};
const key = "guanyan-ios-board-demo-v1";
let state = structuredClone(initial);
try { const saved=JSON.parse(localStorage.getItem(key)); if(saved?.groups && saved?.cards && saved?.alerts) state=saved; } catch {}
let articleKey=null;
let tab="看板", group="全部", screen=null, selected=null, opener=null;
const content=document.querySelector("#content"), dialog=document.querySelector("dialog"), sheet=document.querySelector("#sheet-body");
const systemTheme=matchMedia("(prefers-color-scheme: dark)");
const icons={info:"<rect x='3' y='4' width='18' height='16' rx='3'/><path d='M7 9h4v4H7zM14 9h3m-3 4h3M7 16h10'/>",sun:"<circle cx='12' cy='12' r='4'/><path d='M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2'/>",moon:"<path d='M20 15a8.5 8.5 0 0 1-11-11A9 9 0 1 0 20 15Z'/>",add:"<path d='M12 5v14M5 12h14'/>",search:"<circle cx='10.5' cy='10.5' r='6.5'/><path d='m16 16 5 5'/>",board:"<rect x='3' y='4' width='18' height='16' rx='3'/><path d='M10 5v14m4-10h3m-3 4h3'/>",groups:"<path d='m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5'/>",bell:"<path d='M4 17h16l-2-3V9a6 6 0 0 0-12 0v5zM10 20a2.4 2.4 0 0 0 4 0'/>",back:"<path d='m15 5-7 7 7 7'/>",next:"<path d='m9 5 7 7-7 7'/>",up:"<path d='m6 15 6-6 6 6'/>",down:"<path d='m6 9 6 6 6-6'/>"};
const icon=k=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[k]}</svg>`;
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const color=s=>s.pct>0?"up":s.pct<0?"down":"flat";
const delta=s=>(s.pct>0?"+":"")+s.pct.toFixed(2)+"%";
const price=n=>n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const cards=()=>catalog.filter(s=>Object.hasOwn(state.cards,s.id));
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
function stockRow(s,action="detail",tail=""){
  return `<button class="item" data-act="${action}" data-id="${s.id}"><span class="stock-id"><strong>${s.name}</strong><small>${s.market} · ${s.id}</small></span>${graph(s,true)}<span class="values"><strong>${price(s.price)}</strong><b class="${color(s)}">${delta(s)}</b></span>${tail}</button>`;
}
const axis='<div class="axis"><span>09:30</span><span>11:30 / 13:00</span><span>15:00</span></div>';
function hero(s){return `<button class="hero" data-act="detail" data-id="${s.id}"><div class="hero-top"><span class="hero-label"><i></i>重点关注</span><span class="hero-label">分时 · 收盘</span></div><h2>${s.name}</h2><div class="hero-nums"><strong>${price(s.price)}</strong><b class="${color(s)}">${delta(s)}</b></div>${graph(s)}${axis}</button>`;}
function render(){
  appearance();
  const list=cards(),active=list.filter(s=>group==="全部"||state.cards[s.id]===group);
  document.querySelector("nav").innerHTML=["看板","信息汇总","栏目","提醒"].map((name,i)=>`<button data-act="tab" data-value="${name}" ${name===tab?'aria-current="page"':""}>${icon(["board","info","groups","bell"][i])}${name}</button>`).join("");
  const titles={"信息汇总":"信息汇总","看板":"自选看板","栏目":"我的栏目","提醒":"价格提醒"};
  let html=`<div class="title"><div class="row">${tab==="信息汇总"&&fromStock?button("info-back","返回个股速览","back"):""}<h1>${titles[tab]}</h1></div><div class="tools">${tab==="看板"?button("search","搜索自选股","search")+button("add","添加股票","add"):tab==="栏目"?button("new-group","新建栏目","add"):tab==="提醒"?button("choose-alert","新增提醒","add"):""}</div></div>`;
  if(tab==="看板"){
    const focused=byId[state.focus]; if(focused && state.cards[focused.id])html+=hero(focused);
    html+=`<div class="section-head"><h2>自选股票</h2><small>${active.length} 只</small></div><div class="pills" aria-label="筛选栏目">${["全部",...state.groups].map(g=>`<button data-act="filter" data-value="${escapeText(g)}" aria-pressed="${group===g}">${escapeText(g)}</button>`).join("")}</div>`;
    html+=active.map(s=>stockRow(s)).join("") || '<div class="empty">这个栏目还没有股票</div><button class="action" data-act="add">添加股票</button>';
  }else if(tab==="信息汇总"){html+=infoPage();
  }else if(tab==="栏目"){
    html+=state.groups.map((g,i)=>`<div class="group-line"><button class="stock-id" data-act="open-group" data-value="${escapeText(g)}"><strong>${escapeText(g)}</strong><small>${list.filter(s=>state.cards[s.id]===g).length} 只股票</small></button><button data-act="order" data-index="${i}" data-step="-1" aria-label="上移${escapeText(g)}" ${i===0?"disabled":""}>${icon("up")}</button><button data-act="order" data-index="${i}" data-step="1" aria-label="下移${escapeText(g)}" ${i===state.groups.length-1?"disabled":""}>${icon("down")}</button></div>`).join("");
  }else{
    html+='<p class="muted intro">本地演示条件 · 示例价格</p>';
    html+=list.filter(s=>state.alerts[s.id]).map(s=>{const a=state.alerts[s.id];return `<button class="item" data-act="alert" data-id="${s.id}"><span class="stock-id"><strong>${s.name}</strong><small>${a.dir==="above"?"达到或高于":"达到或低于"} ¥${price(a.price)}</small></span>${icon("next")}</button>`;}).join("") || '<div class="empty">还没有价格提醒</div>';
  }
  content.innerHTML=html;
}
function show(kind,id=null){
  if(!dialog.open) opener=document.activeElement;
  screen=kind;selected=id;
  const s=byId[id],a=state.alerts[id],titles={detail:"个股速览",alert:"设置价格提醒",search:"搜索自选",add:"添加股票","choose-alert":"选择提醒股票","new-group":"新建栏目",move:"移动到栏目",remove:"移出自选"};
  document.querySelector("#sheet-title").textContent=titles[kind];
  let html="";
  if(kind==="detail"){
    html=`<p class="muted">${s.market} · ${id}　${escapeText(state.cards[id])}</p><h1>${s.name}</h1><div class="quote"><strong>${price(s.price)}</strong><b class="${color(s)}">${delta(s)}</b></div>${graph(s)}${axis}<button class="item" data-act="stock-info" data-id="${id}"><span class="stock-id"><strong>信息汇总</strong><small>新闻资讯 · 公司公告 · 研究报告</small></span>${icon("next")}</button><div class="field"><span>价格提醒</span><b>${a?(a.dir==="above"?"≥ ":"≤ ")+price(a.price):"未设置"}</b></div><div class="actions"><button class="primary" data-act="alert" data-id="${id}">设置提醒</button><button class="action" data-act="move" data-id="${id}">移动栏目</button><button class="action" data-act="focus" data-id="${id}" aria-pressed="${state.focus===id}">${state.focus===id?"取消重点":"设为重点"}</button></div><button class="remove remove-link" data-act="remove" data-id="${id}">移出自选</button>`;
  }else if(kind==="alert"){
    html=`<form id="alert-form"><p>${s.name} <span class="muted">现价 ¥${price(s.price)}</span></p><label class="stack">触发条件<select name="dir"><option value="above">达到或高于</option><option value="below" ${a?.dir==="below"?"selected":""}>达到或低于</option></select></label><label class="stack">目标价格（元）<input name="price" type="number" step="0.01" min="0.01" inputmode="decimal" required value="${a?.price??s.price}"></label><button class="primary wide">保存提醒</button></form>${a?'<button class="action wide remove" data-act="remove-alert">删除提醒</button>':""}`;
  }else if(kind==="remove"){
    html=`<p>移出${s.name}并清除它的本地提醒？</p><div class="actions"><button class="action" data-act="detail" data-id="${id}">保留股票</button><button class="action remove" data-act="confirm-remove" data-id="${id}">确认移出</button></div>`;
  }else if(kind==="move"){
    html=state.groups.map(g=>`<button class="item" data-act="set-group" data-value="${escapeText(g)}">${escapeText(g)} ${state.cards[id]===g?"✓":""}</button>`).join("");
  }else if(kind==="new-group"){
    html='<form id="group-form"><label class="stack">栏目名称<input name="name" required maxlength="12" placeholder="例如：业绩观察"></label><button class="primary wide">创建栏目</button></form>';
  }else{
    html='<label class="stack">名称或代码<input type="search" id="lookup" autocomplete="off" placeholder="搜索股票"></label><div id="matches"></div>';
  }
  sheet.innerHTML=html;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  if(sheet.querySelector("#lookup")) updateMatches();
  document.querySelector("#back").focus({preventScroll:true});
}
function updateMatches(){
  const q=sheet.querySelector("#lookup").value.trim().toLowerCase(),adding=screen==="add";
  const list=(adding?catalog.filter(s=>!Object.hasOwn(state.cards,s.id)):cards()).filter(s=>(s.name+s.market+s.id).toLowerCase().includes(q));
  sheet.querySelector("#matches").innerHTML=list.map(s=>stockRow(s,adding?"include":screen==="choose-alert"?"alert":"detail",adding?icon("add"):"")).join("") || '<div class="empty">没有匹配的股票</div>';
}
function close(){dialog.close();}
function back(){if(screen==="detail" && tab==="信息汇总" && articleKey){const key=articleKey;articleKey=null;openInfoEntry(key);return;}if(["alert","move","remove"].includes(screen)&&(tab==="看板"||tab==="信息汇总") && selected)show("detail",selected);else close();}
document.querySelector("#back").innerHTML=icon("back");
document.querySelector("#back").onclick=back;
dialog.addEventListener("cancel",e=>{e.preventDefault();back();});
dialog.addEventListener("click",e=>{if(e.target===dialog)close();});
dialog.addEventListener("close",()=>{screen=null;if(opener?.isConnected)opener.focus({preventScroll:true});else document.querySelector('nav [aria-current]')?.focus({preventScroll:true});});
document.querySelector("#theme").onclick=()=>{state.theme=document.documentElement.dataset.theme==="dark"?"light":"dark";save();appearance();};
document.addEventListener("change",e=>{if(e.target.id==="info-group"){infoGroup=e.target.value;render();}});
document.addEventListener("input",e=>{if(e.target.id==="lookup")updateMatches();else if(e.target.name==="name")e.target.setCustomValidity("");});
document.addEventListener("submit",e=>{
  e.preventDefault();const f=e.target,form=new FormData(f);
  if(f.id==="alert-form"){state.alerts[selected]={dir:form.get("dir"),price:Number(form.get("price"))};save();render();back();}
  if(f.id==="group-form"){const name=form.get("name").trim();if(!name || name==="全部" || state.groups.includes(name)){f.elements.name.setCustomValidity("请输入一个尚未使用的栏目名称");f.reportValidity();return;}state.groups.push(name);save();render();close();}
});
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-act]");if(!b)return;
  const {act,id,value}=b.dataset;
  switch(act){
    case "tab": tab=value;infoStock=null;infoType="全部";infoGroup="全部";fromStock=false;articleKey=null;render();window.scrollTo(0,0);break;
    case "stock-info":close();articleKey=null;fromStock=true;infoStock=id;infoGroup="全部";infoType="全部";tab="信息汇总";render();window.scrollTo(0,0);break;
    case "info-back":tab="看板";fromStock=false;render();show("detail",infoStock);break;
    case "all-info":infoStock=null;fromStock=false;render();break;
    case "info-type":infoType=value;render();break;
    case "read-info":articleKey=null;openInfoEntry(value);break;
    case "related-stock":articleKey=value;show("detail",id);break;
    case "filter":group=value;render();break;
    case "open-group":group=value;tab="看板";render();window.scrollTo(0,0);break;
    case "detail":case "remove":case "alert":case "add":case "search":case "move":case "choose-alert":case "new-group":show(act,id);break;
    case "include":state.cards[id]=group==="全部"?state.groups[0]:group;save();render();show("detail",id);break;
    case "focus":state.focus=state.focus===id?null:id;save();render();show("detail",id);break;
    case "set-group":state.cards[selected]=value;save();render();show("detail",selected);break;
    case "confirm-remove":delete state.cards[id];delete state.alerts[id];if(state.focus===id)state.focus=null;save();render();close();break;
    case "remove-alert":delete state.alerts[selected];save();render();back();break;
    case "order":{const i=Number(b.dataset.index),j=i+Number(b.dataset.step);[state.groups[i],state.groups[j]]=[state.groups[j],state.groups[i]];save();render();break;}
  }
});
render();
