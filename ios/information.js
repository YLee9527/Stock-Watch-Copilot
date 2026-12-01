// 仅供界面评审。示例内容不对应真实新闻、公告或机构评级。
const informationExamples = [
  {provider:"sina",key:"a01",stock:"002463",type:"新闻资讯",time:"15:10",title:"从订单到交付，观察高端 PCB 的产品结构",text:"这条示例展示行业新闻在手机上的阅读方式。阅读时可先区分行业需求和公司交付，再回到个股看板核对观察记录。"},
  {provider:"sina",key:"a02",stock:"300750",type:"公司公告",time:"14:35",title:"投资者关系活动记录表",text:"公告样例。阅读记录表时，可以关注参与机构、交流主题，以及公司对产能利用率和海外业务的说明。"},
  {provider:"sina",key:"a03",stock:"600519",type:"研究报告",time:"13:42",title:"渠道观察：从库存与回款跟踪经营质量",text:"研报样例。先看作者使用的样本范围，再核对渠道库存、回款节奏与财报口径是否一致。"},
  {provider:"sina",key:"a04",stock:"002463",type:"公司公告",time:"11:26",title:"季度报告：经营数据与现金流附注",text:"公告样例。此处演示季度报告摘要，重点阅读项包括营业收入、应收账款变化和经营活动现金流。"},
  {provider:"sina",key:"a05",stock:"601318",type:"新闻资讯",time:"10:08",title:"保险业观察：资产配置与长端利率",text:"新闻样例。长端利率变化会影响市场对险企的关注点，阅读时应区分行业背景与公司已披露事项。"},
  {provider:"sina",key:"a06",stock:"002463",type:"研究报告",time:"09:15",title:"PCB 行业跟踪：毛利率变化的拆解思路",text:"研报样例。可从产品组合、产线利用率与原料成本三个维度阅读作者的推演，再核对其引用的报告期。"},
  {provider:"eastmoney",key:"e01",stock:"002463",type:"公司公告",time:"14:20",title:"定期报告：主要经营指标一览",text:"公告摘要示例。核对报告期、对照期间及相关财务指标。"},
  {provider:"tencent",key:"t01",stock:"002463",type:"新闻资讯",time:"13:10",title:"PCB 产业链观察：关注下游需求",text:"新闻摘要示例。阅读时注意报道日期与所引用的行业数据。"},
  {provider:"tonghuashun",key:"h01",stock:"002463",type:"研究报告",time:"10:30",title:"行业研究：产品结构与盈利弹性",text:"研报摘要示例。关注假设条件、数据口径与风险因素。"}
];
const infoTypes = ["全部","新闻资讯","公司公告","研究报告"];
// 与桌面 CompanyInformationService 的注册顺序和 providerDisplay 的名称一致。
const providers = {sina:"新浪财经", eastmoney:"东方财富", tencent:"腾讯财经", tonghuashun:"同花顺"};

function infoPage(stock, provider, type) {
  const items = informationExamples.filter(entry => entry.stock === stock.id && entry.provider === provider && (type === "全部" || entry.type === type));
  const options = Object.entries(providers).map(([id,name]) =>
    `<option value="${id}" ${id === provider ? "selected" : ""}>${name}</option>`).join("");
  const filters = infoTypes.map(name =>
    `<button data-act="info-type" data-value="${name}" aria-pressed="${name === type}">${name}</button>`).join("");
  const rows = items.map(entry =>
    `<button class="info-row" data-act="read-info" data-value="${entry.key}"><span class="info-meta"><b>${entry.type}</b><time>${entry.time}</time></span><strong>${entry.title}</strong></button>`).join("");
  return `<div class="section-head"><h2>信息汇总</h2><small>示例内容</small></div>
    <div class="info-scope"><label>信息源 <select id="info-provider">${options}</select></label></div>
    <div class="pills" aria-label="信息类型">${filters}</div>
    ${rows || '<div class="empty">该来源暂无匹配的示例资料</div>'}`;
}
