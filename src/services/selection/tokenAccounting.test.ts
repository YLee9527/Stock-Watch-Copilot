import { describe, expect, it } from "vitest";
import { batchTokenUsage } from "./tokenAccounting";
import type { ResearchTokenUsage } from "../../components/research/ResearchUsage";
import type { SelectionReviewBatch } from "../../types/selection";
const tokens:ResearchTokenUsage={version:"root-tokens-1",scope:"rootAgent",steps:1,reportedSteps:1,complete:true,truncated:false,invalid:false,uncachedInputTokens:10,outputTokens:5,reportedTotalTokens:35,cacheReadTokens:20,cacheWriteTokens:0,reasoningTokens:3,actualCost:null};
const usage=(value:ResearchTokenUsage|null)=>({snapshot:null,events:[],tokens:value});
function batch(attempts:(ResearchTokenUsage|null)[], expected=attempts.length):SelectionReviewBatch {
 return {id:"batch",runId:"selection",createdAtMs:1,state:"completed",completed:1,failed:0,maximumDispatches:2,
  policy:{limit:5,includePreview:true,capabilities:[],language:"zh-CN",goal:"核查"},totalDispatches:expected,
  items:[{instrumentId:"CN:SH:600519",name:"贵州茅台",taskId:"task",runId:"r"+attempts.length,attempts:attempts.length,
   status:"completed",error:"",report:"",model:"test",sources:[],review:null,usage:usage(attempts.at(-1)??null),
   attemptUsage:attempts.map((tokens,i)=>({runId:"r"+(i+1),status:"completed",usage:usage(tokens)}))}]};
}
describe("batch token accounting",()=>{
 it("includes failed initial dispatch usage and retries without adding reasoning a second time",()=>{
  const result=batchTokenUsage(batch([tokens,tokens]));
  expect(result.recordedAttempts).toBe(2);expect(result.tokens?.reportedTotalTokens).toBe(70);
  expect(result.tokens?.uncachedInputTokens).toBe(20);expect(result.tokens?.reasoningTokens).toBe(6);
  expect(result.tokens?.complete).toBe(true);expect(result.tokens?.actualCost).toBeNull();
 });
 it("keeps missing attempt usage and optional cache buckets unknown",()=>{
  expect(batchTokenUsage(batch([null])).tokens).toBeNull();
  const partial=batchTokenUsage(batch([tokens,null]));expect(partial.tokens?.complete).toBe(false);
  const noCache=batchTokenUsage(batch([tokens,{...tokens,cacheReadTokens:null,reportedTotalTokens:null}]));
  expect(noCache.tokens?.cacheReadTokens).toBeNull();expect(noCache.tokens?.reportedTotalTokens).toBeNull();
  expect(batchTokenUsage(batch([tokens],2)).tokens?.complete).toBe(false);
 });
 it("does not double count duplicate dispatch identities or infer totals for old retries",()=>{
  const duplicate=batch([tokens,tokens]);duplicate.items[0].attemptUsage![1].runId="r1";
  const result=batchTokenUsage(duplicate);expect(result.tokens?.reportedTotalTokens).toBe(35);expect(result.tokens?.complete).toBe(false);
  const legacy=batch([tokens],2);delete legacy.items[0].attemptUsage;
  expect(batchTokenUsage(legacy).recordedAttempts).toBe(1);expect(batchTokenUsage(legacy).tokens?.complete).toBe(false);
 });
 it("preserves genuine zero counts and refuses unsafe aggregate integers",()=>{
  expect(batchTokenUsage(batch([{...tokens,uncachedInputTokens:0}])).tokens?.uncachedInputTokens).toBe(0);
  expect(batchTokenUsage(batch([{...tokens,outputTokens:Number.MAX_SAFE_INTEGER},tokens])).tokens?.outputTokens).toBeNull();
 });
});
