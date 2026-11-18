import type { ResearchPluginId } from "../../services/analysis/ResearchPluginService";
export const capabilityNames: Record<ResearchPluginId, [string,string]> = {
 web:["联网检索","Web"],mcp:["金融数据","MCP data"],skills:["研究模板","Research skill"],agents:["多角度研究","Subagents / Workflow"]
};
export interface ResearchTokenUsage {
 version: string; scope: "rootAgent"; steps: number; reportedSteps: number; complete: boolean;
 truncated: boolean; invalid: boolean; uncachedInputTokens: number | null; outputTokens: number | null;
 reportedTotalTokens: number | null; cacheReadTokens: number | null; cacheWriteTokens: number | null;
 reasoningTokens: number | null; actualCost: null;
}
export interface ResearchUsageData {
 snapshot: { runtimeVersion?: string; openaiSearch?: "completed" | "unavailable"; plugins?: {id:ResearchPluginId;version:string|null;requested:boolean;allowed:boolean;privateBlocked:boolean}[] } | null;
 events: {tool:string;status:string;created:number}[];
 tokens?: ResearchTokenUsage | null;
}
export function ResearchTokens({tokens,zh}:{tokens?:ResearchTokenUsage|null;zh:boolean}) {
 const l=(cn:string,en:string)=>zh?cn:en;
 const value=(n:number|null|undefined)=>n==null?l("未知","Unknown"):n.toLocaleString(zh?"zh-CN":"en-US");
 return <div className="research-token-usage">
  <p>{tokens ? l(`主研究过程：${tokens.reportedSteps}/${tokens.steps} 步有用量记录${tokens.complete?"（已完整报告这些步骤）":"（记录不完整）"}。`,`Root research: ${tokens.reportedSteps}/${tokens.steps} steps reported${tokens.complete?" (these steps fully reported)":" (incomplete records)"}.`) : l("Token 用量未知，未收到可核验记录。","Token usage unknown; no verifiable record received.")}</p>
  {tokens && <p>{l("已报告计数：未缓存输入","Reported counters: uncached input")} {value(tokens.uncachedInputTokens)} · {l("输出","output")} {value(tokens.outputTokens)} · {l("总计","total")} {value(tokens.reportedTotalTokens)}<br/>{l("缓存读取","Cache read")} {value(tokens.cacheReadTokens)} · {l("缓存写入","cache write")} {value(tokens.cacheWriteTokens)} · {l("推理（已含于输出）","reasoning (included in output)")} {value(tokens.reasoningTokens)}</p>}
  <p>{l("仅含主研究过程已报告步骤；委派内部调用和未返回用量可能缺失。实际金额未知，不能据此视为费用为零或金额预算已受控。","Only reported root-agent steps; delegated calls and unreported usage may be missing. Actual charges are unknown; this does not establish zero fees or a monetary cap.")}</p>
 </div>;
}
export function ResearchUsage({usage, running, zh}:{usage?:ResearchUsageData;running:boolean;zh:boolean}) {
 const l=(cn:string,en:string)=>zh?cn:en;
 if(!usage?.snapshot?.plugins && !usage?.tokens) return null;
 const events=usage.events;
 return <details className="research-usage" open={running || undefined}>
  <summary>{l(running?"研究过程":"本次能力与使用记录",running?"Research activity":"Capabilities & usage")} · {events.length} {l("次工具调用","tool calls")}</summary>
  <ResearchTokens tokens={usage.tokens} zh={zh}/>
  <p className="research-meta">DSH {usage.snapshot?.runtimeVersion} · {l("以下记录为主 Agent 工具调用；委派内部明细暂不展开。","Root-agent calls; delegated internal calls are not expanded.")}</p>
  <ul>{usage.snapshot?.plugins?.map(p=><li key={p.id}>{capabilityNames[p.id][zh?0:1]} · {p.version ?? "—"} · {p.id === "web" && usage.snapshot?.openaiSearch ? (usage.snapshot.openaiSearch === "completed" ? l("OpenAI 搜索已完成，独立于 DSH 用量记录", "OpenAI search completed; separate from DSH usage") : l("OpenAI 搜索未返回可用来源", "OpenAI search returned no usable sources")) : l(!p.requested?"本次关闭":p.privateBlocked?"私有资料限制":p.allowed?"允许使用":"未就绪",!p.requested?"Off for this run":p.privateBlocked?"Blocked for private data":p.allowed?"Allowed":"Unavailable")}</li>)}</ul>
  {!events.length && <p>{l(running?"尚无工具调用记录，正在处理研究请求。":"本次未记录到工具调用，不代表已完成外部核验。",running?"No tool calls yet. Processing the request.":"No tool calls recorded; external verification is not established.")}</p>}
  <ol>{events.map((e,i)=><li key={i}><time>{new Date(e.created*1000).toLocaleTimeString(zh?"zh-CN":"en-US")}</time> <code>{e.tool}</code> · {l(e.status==="completed"?"完成":e.status==="failed"?"失败":running?"调用中":"未确认完成",e.status==="completed"?"Completed":e.status==="failed"?"Failed":running?"Running":"Completion unconfirmed")}</li>)}</ol>
 </details>;
}
