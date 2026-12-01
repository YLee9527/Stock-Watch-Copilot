// 仅供界面评审。示例内容不对应真实新闻、公告或机构评级。
const informationExamples = [
  {key:"a01",stock:"002463",type:"新闻资讯",time:"15:10",title:"从订单到交付，观察高端 PCB 的产品结构",text:"这条示例展示行业新闻在手机上的阅读方式。阅读时可先区分行业需求和公司交付，再回到个股看板核对观察记录。"},
  {key:"a02",stock:"300750",type:"公司公告",time:"14:35",title:"投资者关系活动记录表",text:"公告样例。阅读记录表时，可以关注参与机构、交流主题，以及公司对产能利用率和海外业务的说明。"},
  {key:"a03",stock:"600519",type:"研究报告",time:"13:42",title:"渠道观察：从库存与回款跟踪经营质量",text:"研报样例。先看作者使用的样本范围，再核对渠道库存、回款节奏与财报口径是否一致。"},
  {key:"a04",stock:"002463",type:"公司公告",time:"11:26",title:"季度报告：经营数据与现金流附注",text:"公告样例。此处演示季度报告摘要，重点阅读项包括营业收入、应收账款变化和经营活动现金流。"},
  {key:"a05",stock:"601318",type:"新闻资讯",time:"10:08",title:"保险业观察：资产配置与长端利率",text:"新闻样例。长端利率变化会影响市场对险企的关注点，阅读时应区分行业背景与公司已披露事项。"},
  {key:"a06",stock:"002463",type:"研究报告",time:"09:15",title:"PCB 行业跟踪：毛利率变化的拆解思路",text:"研报样例。可从产品组合、产线利用率与原料成本三个维度阅读作者的推演，再核对其引用的报告期。"}
];
const infoTypes=["全部","新闻资讯","公司公告","研究报告"];
let infoType="全部",infoGroup="全部",infoStock=null,fromStock=false;
function infoRows(items){
  return items.map(entry=>`<button class="info-row" data-act="read-info" data-value="${entry.key}"><span class="info-meta"><b>${entry.type}</b><span>${byId[entry.stock].name}</span><time>${entry.time}</time></span><strong>${entry.title}</strong></button>`).join("") || '<div class="empty"><strong>暂无相关信息</strong><p class="muted">可以切换类型或查看全部自选股。</p></div>';
}
function infoPage(){
  const members=cards().filter(s=>(!infoStock||s.id===infoStock)&&(infoGroup==="全部"||state.cards[s.id]===infoGroup)).map(s=>s.id);
  const items=informationExamples.filter(n=>members.includes(n.stock)&&(infoType==="全部"||n.type===infoType));
  const options=state.groups.map(g=>`<option value="${escapeText(g)}" ${infoGroup===g?"selected":""}>${escapeText(g)}</option>`).join("");
  return `<div class="info-scope">${infoStock?`<button class="action" data-act="all-info">${byId[infoStock].name}　×</button>`:`<label>范围 <select id="info-group" aria-label="信息范围"><option value="全部">全部自选股</option>${options}</select></label>`}<small class="muted">示例内容</small></div>
    <div class="pills" aria-label="信息类型">${infoTypes.map(t=>`<button data-act="info-type" data-value="${t}" aria-pressed="${t===infoType}">${t}</button>`).join("")}</div>
    <div class="section-head"><h2>按时间浏览</h2><small>${items.length} 条</small></div>${infoRows(items)}`;
}
function openInfoEntry(key){
  const n=informationExamples.find(entry=>entry.key===key);
  if(!n)return;
  if(!dialog.open)opener=document.activeElement;
  screen="info-entry";selected=n.stock;
  document.querySelector("#sheet-title").textContent=n.type;
  sheet.innerHTML=`<article class="info-article"><p class="muted">示例内容 · ${n.time}</p><h3>${n.title}</h3><p>${n.text}</p><button class="action" data-act="related-stock" data-id="${n.stock}" data-value="${n.key}">查看${byId[n.stock].name}速览</button></article>`;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;document.querySelector("#back").focus({preventScroll:true});
}
