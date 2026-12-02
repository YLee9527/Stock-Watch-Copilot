// Bundled for the local, offline-loadable WKWebView. Source adapters are shared with desktop.
import { CompanyInformationService } from "../../../src/services/information/CompanyInformationService";
import { parseTencentIntraday } from "../../../src/services/market/providers/TencentIntradayParser";
import type { MarketTextRequest, MarketTextResponse } from "../../../src/services/market/marketTransport";
import type { CompanyInformationKind, CompanyInformationProviderId, StockIdentity } from "../../../src/types/domain";

declare global {
  interface Window {
    webkit: { messageHandlers: { market: { postMessage(request: MarketTextRequest): Promise<MarketTextResponse> } } };
    startStock: (market: StockIdentity["market"], symbol: string) => void;
  }
}
const request = (input: MarketTextRequest) => window.webkit.messageHandlers.market.postMessage(input);
const names = { companyNews:"新闻资讯", companyAnnouncement:"公司公告", researchReport:"研究报告" };
const statuses = { empty:"暂无资料", error:"读取失败", unsupported:"该来源暂不支持此股票", cached:"显示上次成功读取的资料", fresh:"" };
const source = document.querySelector<HTMLSelectElement>("select")!;
const providers = new Map<CompanyInformationProviderId, CompanyInformationService>();
const result = document.querySelector("#result")!;
const chart = document.querySelector("#chart")!;
const kinds = Object.keys(names) as CompanyInformationKind[];
let stock: StockIdentity;
let version = 0;
let category: CompanyInformationKind = "companyNews";
let snapshot: Awaited<ReturnType<CompanyInformationService["loadSnapshot"]>> | null = null;
function node(tag: string, text: string) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}
function render() {
  result.replaceChildren();
  document.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach(b => b.setAttribute("aria-pressed",String(b.dataset.kind === category)));
  if (!snapshot) { result.append(node("p","正在读取…")); return; }
  const section = snapshot.sources[category];
  if (statuses[section.state]) result.append(node("p",statuses[section.state]));
  for (const item of [...section.items].sort((a,b)=>(b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))) {
    const title = node(item.url ? "a" : "strong",item.title);
    if (item.url) title.setAttribute("href",item.url);
    const article = document.createElement("article");
    article.append(title,node("small",[item.sourceName,item.publishedAt].filter(Boolean).join(" · ")));
    result.append(article);
  }
}
async function load(force: boolean) {
  const current = ++version;
  const id = source.value as CompanyInformationProviderId;
  if (!providers.has(id)) providers.set(id,new CompanyInformationService({provider:id,fetchText:request}));
  snapshot = null; render();
  const next = await providers.get(id)!.loadSnapshot(stock,force,20);
  if (version === current) { snapshot = next; render(); }
}
async function intraday(input: StockIdentity) {
  const code = input.market.toLowerCase()+input.symbol;
  for (const path of ["minute","day"]) {
    try {
      const response = await request({url:`https://web.ifzq.gtimg.cn/appstock/app/${path}/query?code=${code}`,headers:[{name:"Referer",value:"https://gu.qq.com/"}],timeoutMs:5000});
      if (response.statusCode !== 200) continue;
      const parsed = parseTencentIntraday(response.text,input);
      if (!parsed.ok || !parsed.data.points.length) continue;
      if (stock !== input) return;
      const points = parsed.data.points.map(p=>p.price);
      const min = Math.min(...points), max = Math.max(...points);
      const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 320 70"); svg.setAttribute("preserveAspectRatio","none");
      svg.setAttribute("aria-label","分时价格走势");
      const line = document.createElementNS(svg.namespaceURI,"polyline");
      line.setAttribute("points",points.map((p,i)=>`${320*i/Math.max(1,points.length-1)},${max===min?35:68-66*(p-min)/(max-min)}`).join(" "));
      svg.append(line);
      chart.replaceChildren(svg,node("small","腾讯财经 · 分时 · "+parsed.data.tradingDate));
      return;
    } catch { /* 尝试备用分时端点 */ }
  }
  if (stock === input) chart.textContent = "分时数据暂不可用";
}
window.startStock = (market,symbol) => {
  stock = {market,symbol};
  const saved = localStorage.getItem("ios.companyInformationProvider");
  if (saved && Array.from(source.options).some(o=>o.value===saved)) source.value=saved;
  void intraday(stock); void load(false);
};
source.onchange = () => { localStorage.setItem("ios.companyInformationProvider",source.value); void load(false); };
document.querySelector("#refresh")!.addEventListener("click",()=>{void intraday(stock);void load(true);});
for (const kind of kinds) {
  const b = node("button",names[kind]); b.dataset.kind=kind;
  b.onclick=()=>{category=kind;render();};
  document.querySelector("#types")!.append(b);
}
