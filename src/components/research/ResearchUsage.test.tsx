import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResearchUsage, type ResearchUsageData } from "./ResearchUsage";
const usage:ResearchUsageData={snapshot:{runtimeVersion:"0.2.2-rc.2",plugins:[{id:"web",version:"0.2.2-rc.2",requested:true,allowed:true,privateBlocked:false}]},events:[]};
describe("research usage evidence",()=>{
 it("does not claim that allowed tools were used",()=>{
  const html=renderToStaticMarkup(<ResearchUsage usage={usage} running={false} zh />);
  expect(html).toContain("允许使用");expect(html).toContain("未记录到工具调用");
 });
 it("preserves failed calls and marks unfinished calls honestly after interruption",()=>{
  const html=renderToStaticMarkup(<ResearchUsage usage={{...usage,events:[{tool:"web_search",status:"failed",created:1},{tool:"web_fetch",status:"running",created:2}]}} running={false} zh />);
  expect(html).toContain("失败");expect(html).toContain("未确认完成");expect(html).toContain("web_fetch");
 });
 it("does not fabricate usage for historical runs",()=>{
  expect(renderToStaticMarkup(<ResearchUsage running={false} zh />)).toBe("");
 });
});
