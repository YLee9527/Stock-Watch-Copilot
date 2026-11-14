import type { ResearchPluginId } from "../../services/analysis/ResearchPluginService";
export const capabilityNames: Record<ResearchPluginId, [string,string]> = {
 web:["联网检索","Web"],mcp:["金融数据","MCP data"],skills:["研究模板","Research skill"],agents:["多角度研究","Subagents / Workflow"]
};
export interface ResearchUsageData {
 snapshot: { runtimeVersion?: string; plugins?: {id:ResearchPluginId;version:string|null;requested:boolean;allowed:boolean;privateBlocked:boolean}[] } | null;
 events: {tool:string;status:string;created:number}[];
}
export function ResearchUsage({usage, running, zh}:{usage?:ResearchUsageData;running:boolean;zh:boolean}) {
 const l=(cn:string,en:string)=>zh?cn:en;
 if(!usage?.snapshot?.plugins) return null;
 const events=usage.events;
 return <details className="research-usage" open={running || undefined}>
  <summary>{l(running?"研究过程":"本次能力与使用记录",running?"Research activity":"Capabilities & usage")} · {events.length} {l("次工具调用","tool calls")}</summary>
  <p className="research-meta">DSH {usage.snapshot.runtimeVersion} · {l("以下记录为主 Agent 工具调用；委派内部明细暂不展开。","Root-agent calls; delegated internal calls are not expanded.")}</p>
  <ul>{usage.snapshot.plugins.map(p=><li key={p.id}>{capabilityNames[p.id][zh?0:1]} · {p.version ?? "—"} · {l(!p.requested?"本次关闭":p.privateBlocked?"私有资料限制":p.allowed?"允许使用":"未就绪",!p.requested?"Off for this run":p.privateBlocked?"Blocked for private data":p.allowed?"Allowed":"Unavailable")}</li>)}</ul>
  {!events.length && <p>{l(running?"尚无工具调用记录，正在处理研究请求。":"本次未记录到工具调用，不代表已完成外部核验。",running?"No tool calls yet. Processing the request.":"No tool calls recorded; external verification is not established.")}</p>}
  <ol>{events.map((e,i)=><li key={i}><time>{new Date(e.created*1000).toLocaleTimeString(zh?"zh-CN":"en-US")}</time> <code>{e.tool}</code> · {l(e.status==="completed"?"完成":e.status==="failed"?"失败":running?"调用中":"未确认完成",e.status==="completed"?"Completed":e.status==="failed"?"Failed":running?"Running":"Completion unconfirmed")}</li>)}</ol>
 </details>;
}
