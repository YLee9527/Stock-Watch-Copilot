import type { StudyView, StudyInputView, StudyPlan, SelectionRun } from "../src/types/selection";
import type { Page } from "@playwright/test";

export async function installMarketCenterFixture(page: Page, withSelection = false) {
  await page.addInitScript((withSelection: boolean) => {
    type Callback = (payload: unknown) => void;
    type FixtureRow = {
      instrumentId: string;
      market: "SH" | "SZ" | "BJ";
      symbol: string;
      name: string;
      providerSymbol: string;
      price: number | null;
      previousClose: number | null;
      changeAmount: number | null;
      changePercent: number | null;
      volume: number | null;
      amount: number | null;
      turnoverRate: number | null;
      pe: { status: string; value: number | null; basis: "sourceReported" };
      pb: { status: string; value: number | null; basis: "sourceReported" };
      marketCap: number | null;
      floatMarketCap: number | null;
      tradingStatus: string;
      freshness: string;
      sourceUpdatedAt: string | null;
      fetchedAt: string;
    };

    const fetchedAt = "2026-08-29T01:00:00.000Z";
    const rows: FixtureRow[] = [
      {
        instrumentId: "CN:SH:600519", market: "SH", symbol: "600519", name: "贵州茅台", providerSymbol: "sh600519",
        price: 1688, previousClose: 1667.15, changeAmount: 20.85, changePercent: 1.25, volume: 3200000, amount: 5_400_000_000,
        turnoverRate: 0.26, pe: { status: "valid", value: 25.4, basis: "sourceReported" }, pb: { status: "valid", value: 8.2, basis: "sourceReported" },
        marketCap: 2_120_000_000_000, floatMarketCap: 2_120_000_000_000, tradingStatus: "Trading", freshness: "Fresh", sourceUpdatedAt: null, fetchedAt
      },
      {
        instrumentId: "CN:SZ:000001", market: "SZ", symbol: "000001", name: "平安银行", providerSymbol: "sz000001",
        price: 10.42, previousClose: 10.52, changeAmount: -0.1, changePercent: -0.95, volume: 82_000_000, amount: 860_000_000,
        turnoverRate: 0.42, pe: { status: "valid", value: 4.9, basis: "sourceReported" }, pb: { status: "valid", value: 0.52, basis: "sourceReported" },
        marketCap: 202_000_000_000, floatMarketCap: 202_000_000_000, tradingStatus: "Trading", freshness: "Fresh", sourceUpdatedAt: fetchedAt, fetchedAt
      },
      {
        instrumentId: "CN:BJ:430047", market: "BJ", symbol: "430047", name: "诺思兰德", providerSymbol: "bj430047",
        price: null, previousClose: 14.8, changeAmount: null, changePercent: null, volume: null, amount: null,
        turnoverRate: null, pe: { status: "missing", value: null, basis: "sourceReported" }, pb: { status: "missing", value: null, basis: "sourceReported" },
        marketCap: null, floatMarketCap: null, tradingStatus: "Suspended", freshness: "Aging", sourceUpdatedAt: null, fetchedAt
      }
    ];
    const callbacks = new Map<number, Callback>();
    const listeners = new Map<string, number[]>();
    const added = new Set<string>();
    let nextCallbackId = 1;
    let refreshAttempt = 0;
    let quoteGenerationId = "quote-generation-001";
    let membershipGenerationId = "membership-generation-001";
    const selectionCoverage = { universe:3,identityEligible:0,computable:0,riskChecked:0,matching:0,previewMatching:1,primaryExclusions:{board_unknown:3},missingByIndustry:{unknown:3},missingByMarket:{SH:1,SZ:1,BJ:1},missingBySize:{unknown:1,"100bnPlus":2} };
    const selectionRuns: Record<string, unknown>[] = [];
    let selectionDefaults: unknown = null;
    const companyBundles = new Map<string,unknown>();
    let failCompanyRequests = false;
    let selectionLanesAvailable=true;
    const selectionBoardCards: {cardId:string;laneId:string;laneName:string}[] = [];
    let selectionResearchTasks = 0;
    let selectionTime=1794553200000;
    const studyRecords:StudyView[]=[];const sealedInputs=new Map<string,StudyInputView[]>();
    const reviewBatches: Record<string,unknown>[] = [];
    const naturalDrafts: Record<string,unknown>[] = [];
    let selectionModelMissing=false;

    const syncStatus = (syncState: "running" | "cancelling" | "failed" | "complete", pagesCompleted: number, error: unknown = null) => ({
      taskId: "fixture-sync-run", providerId: "sina", nodeId: "hs_a", syncState,
      pagesCompleted, totalPages: 2, recordsLoaded: pagesCompleted >= 2 ? rows.length : pagesCompleted,
      sourceCount: rows.length, error, updatedAt: new Date().toISOString()
    });
    const universe = () => ({
      providerId: "sina", nodeId: "hs_a", quoteGenerationId, membershipGenerationId,
      codeSetHash: "fixture-code-set-hash", completedAt: fetchedAt,
      breadth: {
        instrumentCount: 3, validQuoteCount: 2, missingQuoteCount: 0, suspendedCount: 1,
        advanceCount: 1, declineCount: 1, flatCount: 0, totalAmount: 6_260_000_000, medianChangePercent: 0.15
      }
    });
    const emitEvent = (event: string, payload: unknown) => {
      for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id, payload });
    };
    const rangeValue = (row: FixtureRow, key: string) => {
      if (key === "pe" || key === "pb") return row[key].value;
      return row[key as keyof FixtureRow] as number | null;
    };

    const invoke = async (command: string, args: Record<string, unknown> = {}) => {
      if(withSelection && command === "fixture_selection_model_missing"){selectionModelMissing=!!args.missing;return;}
      if(withSelection && command === "fixture_selection_lanes_empty"){selectionLanesAvailable=false;return;}
      if(withSelection && command === "fixture_selection_lane_created"){selectionLanesAvailable=true;return;}
      if(withSelection && command === "fixture_selection_generation")return quoteGenerationId;
      if(withSelection && command === "fixture_selection_token_usage") {
        const batch=reviewBatches[0] as {items:{usage:Record<string,unknown>}[]};
        batch.items[0].usage.tokens={version:"root-tokens-1",scope:"rootAgent",steps:2,reportedSteps:1,complete:false,truncated:false,invalid:false,uncachedInputTokens:10,outputTokens:5,reportedTotalTokens:35,cacheReadTokens:20,cacheWriteTokens:0,reasoningTokens:3,actualCost:null};return;
      }
      if(withSelection && command === "fixture_complete_selection_review") {
        const batch=reviewBatches[0] as {state:string;completed:number;items:{status:string;report:string;model:string;review:unknown;sources:unknown[]}[]};
        batch.state="completed";batch.completed=1;batch.items[0].status="completed";batch.items[0].report="Fixture model opinion; original documents unavailable.";batch.items[0].model="fixture-only";
        batch.items[0].sources=[{url:"https://www.sse.com.cn/disclosure/fixture.pdf",excerpt:"Fixture annual report title only",published:"2026-11-14",period:"",verified:false}];
        batch.items[0].review={version:"selection-review-1",instrumentId:"CN:SH:600519",evidenceState:"insufficient",documents:[{evidenceIndex:0,kind:"financialReport",contentRead:false,reason:"仅有年度报告标题，尚未取得正文。"}],claims:[],conflicts:[],risks:[],gaps:["Fixture lacks primary documents"],invalidationConditions:[],checkedAtMs:Date.now()};return;
      }
      if (withSelection && command === "fixture_fail_company") { failCompanyRequests = true; return; }
      if (withSelection && command === "fetch_market_text") {
        if (failCompanyRequests) throw new Error("fixture company list unavailable");
        const {url}=(args as {request:{url:string}}).request;
        const text=url.includes("AllNewsStock") ? '<div>个股相关资讯</div>2026-11-14 15:01 <a href="https://finance.sina.com.cn/selection-news.shtml">公司资讯线索</a>'
          : url.includes("AllBulletin") ? '<div>快速通道</div>2026-11-14 <a href="https://vip.stock.finance.sina.com.cn/selection-announcement.phtml">公司公告线索</a>'
          : '<div>发布日期</div><table><tr><td>600519</td><td><a href="https://stock.finance.sina.com.cn/selection-report.phtml">公司研报线索</a></td><td>公司研究</td><td>2026-11-14</td><td>测试机构</td><td>测试作者</td></tr></table>';
        return {statusCode:200,text};
      }
      if (withSelection && command.startsWith("selection_")) {
        if(command === "selection_study_list")return studyRecords.map(view=>({...view,originalReferenceAvailable:selectionRuns.some(r=>r.id===view.study.protocol.baselineRunId)}));
        if(command === "selection_study_create") {
          const request=args.request as {baselineRunId:string;plan:StudyPlan};const base=selectionRuns.find(r=>r.id===request.baselineRunId) as unknown as SelectionRun;
          const study={id:"study-"+(studyRecords.length+1),fingerprint:"study-fixture-fingerprint",protocol:{...request.plan,version:"selection-forward-rules-1",createdAtMs:selectionTime+1,baselineRunId:base.id,baselineFingerprint:base.fingerprint,baselineQuoteGeneration:base.input.quoteGenerationId,baselineMembershipGeneration:base.input.membershipGenerationId,parameters:base.request,engineVersion:base.result.engineVersion,providerId:base.input.providerId,nodeId:base.input.nodeId,aiEvaluation:false as const}};
          studyRecords.unshift({study,inputCount:0,originalReferenceAvailable:true});return study;
        }
        if(command === "selection_study_inputs")return (sealedInputs.get(String(args.studyId))??[]).map(input=>({...input,originalReferenceAvailable:selectionRuns.some(r=>r.id===input.sourceRunId)}));
        if(command === "selection_study_seal") {
          const view=studyRecords.find(r=>r.study.id===args.studyId)!;const run=selectionRuns.find(r=>r.id===args.runId) as unknown as SelectionRun;
          if(run.input.informationCutoffMs<=view.study.protocol.createdAtMs||run.input.quoteGenerationId===view.study.protocol.baselineQuoteGeneration)throw new Error("study_input_not_eligible");
          const previous=sealedInputs.get(view.study.id)??[];const existing=previous.find(r=>r.sourceRunId===run.id);if(existing)return existing;
          const input:StudyInputView={id:"sealed-"+(previous.length+1),studyId:view.study.id,fingerprint:"sealed-fixture-fingerprint",sourceRunId:run.id,sealedAtMs:selectionTime+10,marketDate:null,formalInput:false,originalReferenceAvailable:true,sampling:{version:"selection-stratified-1",seed:view.study.protocol.seed,population:1,selected:[{instrumentId:"CN:SH:600519",stratum:"fixture-layer"}],strata:[{key:"fixture-layer",industry:null,industryVersion:null,riskState:"unknown",listBand:"front",population:1,selected:1,withinStratumExpansion:1}],allStrataCovered:true}};
          sealedInputs.set(view.study.id,[input,...previous]);view.inputCount++;return input;
        }
        if(command === "selection_study_delete") {const index=studyRecords.findIndex(r=>r.study.id===args.id);if(index>=0){sealedInputs.delete(studyRecords[index].study.id);studyRecords.splice(index,1);}return;}
        if(command === "selection_review_history")return reviewBatches;
        if(command === "selection_review_latest") {
          const latest=reviewBatches.find(batch=>batch.runId===args.runId) as {id:string;items:{instrumentId:string;taskId:string;runId:string;status:string;model:string;report:string;review:{evidenceState:string;checkedAtMs:number}|null}[]}|undefined;
          return latest?.items.map(item=>({instrumentId:item.instrumentId,batchId:latest.id,taskId:item.taskId,runId:item.runId,status:item.status,model:item.model,evidenceState:item.review?.evidenceState??null,checkedAtMs:item.review?.checkedAtMs??null,hasReport:!!item.report}))??[];
        }
        if(command === "selection_review_plan") {
          const policy=args.policy as {includePreview:boolean};const run=selectionRuns.find(r=>r.id===args.runId) as {result:{candidates:unknown[]}}|undefined;
          const candidates=policy.includePreview ? run?.result.candidates ?? [] : [];
          if(candidates.length && selectionModelMissing)throw new Error("Select a model in Settings → Models");
          return {candidates,initialDispatches:candidates.length,maximumDispatches:candidates.length*2,preview:policy.includePreview};
        }
        if(command === "selection_review_start") {
          const request=args.request as {runId:string;policy:unknown};
          if(!companyBundles.has(request.runId+":CN:SH:600519"))throw new Error("Company leads must be collected first");
          Object.assign(window,{selectionBatchDispatches:((window as unknown as {selectionBatchDispatches?:number}).selectionBatchDispatches??0)+1});
          const initialUsage={snapshot:null,events:[]};
          const batch={id:"review-batch",runId:request.runId,createdAtMs:Date.now(),state:"reviewing",policy:request.policy,completed:0,failed:0,totalDispatches:1,maximumDispatches:2,items:[{instrumentId:"CN:SH:600519",name:"贵州茅台",taskId:"batch-task",runId:"batch-run",attempts:1,status:"queued",error:"",report:"",model:"",sources:[],review:null,usage:initialUsage,attemptUsage:[{runId:"batch-run",status:"queued",usage:initialUsage}]}]};reviewBatches.unshift(batch);return batch;
        }
        if(command === "selection_review_cancel") {const batch=reviewBatches[0] as {state:string;failed:number;items:{status:string}[]};batch.state="cancelled";batch.failed=1;batch.items[0].status="cancelled";return;}
        if(command === "selection_review_retry") {
          const batch=reviewBatches[0] as {state:string;failed:number;totalDispatches:number;items:{runId:string;status:string;attempts:number;usage:unknown;attemptUsage:{runId:string;status:string;usage:unknown}[]}[]};
          const item=batch.items[0];item.attemptUsage[0].status=item.status;
          batch.state="reviewing";batch.failed=0;batch.totalDispatches=2;item.status="queued";item.attempts=2;item.runId="batch-run-retry";item.usage={snapshot:null,events:[]};item.attemptUsage.push({runId:item.runId,status:"queued",usage:item.usage});return batch;
        }
        if (command === "selection_draft_history") return naturalDrafts;
        if (command === "selection_draft_get") return naturalDrafts.find(job=>job.id===args.id);
        if (command === "selection_draft_start") {
          Object.assign(window,{selectionDraftCalls:((window as unknown as {selectionDraftCalls?:number}).selectionDraftCalls??0)+1});
          const text="成交额至少1亿元，利润增长";
          if(args.text!==text)throw new Error("unexpected draft fixture input");
          const parsed={conditions:[{field:"amount",min:100000000,max:null,unit:"cny",definition:"成交额至少1亿元，换算为100000000元"}],boards:["main"],scopeExplanation:"默认沪深主板",segments:[{text:"成交额至少1亿元",state:"supported",supports:[0],explanation:"成交额含边界下限"},{text:"利润增长",state:"unsupported",supports:[],explanation:"当前未具备可用结构化财务数据"}]};
          const job={id:"natural-fixture",createdAtMs:1794553200000,model:"fixture-model",requestText:text,status:"completed",error:"",attempted:true,draft:{version:"nl-conditions-1",draftId:"natural-fixture",requestText:text,model:"fixture-model",createdAtMs:1794553200000,parsed}};
          naturalDrafts.unshift(job);return job;
        }
        if (command === "selection_draft_delete") {const index=naturalDrafts.findIndex(job=>job.id===args.id);if(index>=0)naturalDrafts.splice(index,1);return;}
        if (command === "selection_delete_impact") return {researchTasks:selectionResearchTasks,companyBundles:companyBundles.size,studyReferences:studyRecords.filter(v=>v.study.protocol.baselineRunId===args.id).length+[...sealedInputs.values()].flat().filter(v=>v.sourceRunId===args.id).length};
        if (command === "selection_research_create") {selectionResearchTasks+=1;Object.assign(window,{selectionResearchRequest:args.request});return {task:"selection-public-task",market:"SH",symbol:"600519",draft:(args.request as {goal:string}).goal};}
        if (command === "selection_open_research") {Object.assign(window,{selectionOpenedResearch:args.task});return;}
        if (command === "selection_board_targets") return {lanes:selectionLanesAvailable?[{id:"selection-lane",name:"选股观察"}]:[],existing:selectionBoardCards};
        if (command === "selection_add_to_board") {
          const created=selectionBoardCards.length===0;
          if(created)selectionBoardCards.push({cardId:"existing-selection-card",laneId:"selection-lane",laneName:"选股观察"});
          return {created,targets:{lanes:[{id:"selection-lane",name:"选股观察"}],existing:selectionBoardCards}};
        }
        if (command === "selection_locate_card") {Object.assign(window,{selectionLocatedCard:args.cardId});return;}
        if (command === "selection_company_leads_latest") return companyBundles.get(`${args.runId}:${args.instrumentId}`) ?? null;
        if (command === "selection_company_leads_save") {
          const snapshot=args.snapshot as {sources:Record<string,{state:string;items:Record<string,unknown>[]}>};
          const leads=Object.values(snapshot.sources).flatMap(source=>source.items.map((item,index)=>({item,state:source.state,timing:"afterCutoff",referenceKey:`${item.kind}-${index}`,independentOriginVerified:false})));
          const bundle={id:"fixture-lead-bundle",runId:args.runId,instrumentId:args.instrumentId,reviewAtMs:Date.now(),originalCutoffMs:1794553200000,sourceId:"sina-company-lists-1",snapshot,leads};
          companyBundles.set(`${args.runId}:${args.instrumentId}`,bundle);return bundle;
        }
        if (command === "selection_catalogue") return { sources:[{id:"sina",name:"新浪完整市场快照（实验）",experimental:true,licenseVerified:false,capabilities:["quoteConditionsPreview"]}],strategies:[{id:"quote",name:"行情条件筛选（实验）",version:"quote-conditions-1",locked:false,dependencies:[]},{id:"qg",name:"质量成长",version:"research-0.2",locked:true,dependencies:["pitFinancials"]}],historyLimit:100 };
        if (command === "selection_defaults") return selectionDefaults;
        if (command === "selection_save_defaults") { selectionDefaults=args.defaults; return; }
        if (command === "selection_readiness") return { providerId:"sina",generationId:quoteGenerationId,capturedAtMs:1794553200000,formalReady:false,blockers:["provider_license_not_verified","quote_date_unknown"],coverage:selectionCoverage };
        if (command === "selection_run") {
          const selection = (args.request as { selection: unknown }).selection;
          const run = { id:`selection-${selectionRuns.length+1}`,createdAtMs:selectionTime,name:"",fingerprint:"fixture-only",request:selection,
            input:{version:1,providerId:"sina",nodeId:"hs_a",quoteGenerationId,membershipGenerationId,marketDate:null,informationCutoffMs:selectionTime,capturedAtMs:selectionTime,mode:"unverified",complete:true,completedSession:false,calendarVerified:false,licenseVerified:false,rows:[{quote:rows[0],board:null,listedTradingDays:null,industry:null,industryVersion:null,quoteDate:null,risks:[]}]},
            result:{engineVersion:"selection-1",formalReady:false,blockers:["provider_license_not_verified","quote_date_unknown"],coverage:selectionCoverage,candidates:[{instrumentId:rows[0].instrumentId,name:rows[0].name,market:"SH",symbol:rows[0].symbol,industry:null,rules:[{field:"price",value:1688,min:1000,max:null,state:"matching"}],ruleState:"matching",riskState:"unknown",risks:[{item:"audit",state:"unknown",source:null,checkedAtMs:null,validUntilMs:null,reason:"missing_or_duplicate_check"}],reasons:["board_unknown","risk_unknown"],formal:false,previewEligible:true,evidenceState:"notReviewed"}]} };
          selectionRuns.unshift(run); return run;
        }
        if (command === "selection_history") return selectionRuns.map(run => ({id:run.id,createdAtMs:run.createdAtMs,name:run.name,strategyId:"quote",marketDate:null,mode:"unverified",preview:true,matching:0,previewMatching:1}));
        if (command === "selection_load") return selectionRuns.find(r=>r.id===args.id);
        if (command === "selection_rename") { const run=selectionRuns.find(r=>r.id===args.id); if(run)run.name=args.name; return; }
        if (command === "selection_delete") { const index=selectionRuns.findIndex(r=>r.id===args.id); if(index>=0)selectionRuns.splice(index,1); return; }
      }
      if (withSelection && command === "research_plugins_status") return {runtime:{ready:false},plugins:[],mcp:null};
      if (command === "plugin:event|listen") {
        const eventArgs = args as { event: string; handler: number };
        listeners.set(eventArgs.event, [...(listeners.get(eventArgs.event) ?? []), eventArgs.handler]);
        return eventArgs.handler;
      }
      if (command === "plugin:event|unlisten") {
        const eventArgs = args as { event: string; eventId: number };
        listeners.set(eventArgs.event, (listeners.get(eventArgs.event) ?? []).filter((id) => id !== eventArgs.eventId));
        return null;
      }
      if (command.startsWith("plugin:window|")) return null;
      if (command === "load_business_state") return {
        state: { lanes: [{ id: "fixture-lane", name: "测试自选", sortOrder: 0, createdAt: fetchedAt, updatedAt: fetchedAt }], cards: [] },
        legacyImported: false
      };
      if (command === "load_market_nodes") return [
        { providerId: "sina", nodeId: "hs_a", parentId: null, name: "沪深京 A 股", kind: "market", path: [], fetchedAt },
        { providerId: "sina", nodeId: "bj_a", parentId: null, name: "北交所", kind: "market", path: [], fetchedAt }
      ];
      if (command === "load_market_universe") return universe();
      if (command === "get_market_sync_status") return null;
      if (command === "load_market_page") {
        const request = (args as { request: { page?: number; pageSize?: number } }).request;
        return { rows, fetchedAt, sourceCount: rows.length, page: request.page ?? 1, pageSize: request.pageSize ?? 50, cacheKey: "fixture:hs_a:1", consistency: "bestEffort", cached: false };
      }
      if (command === "query_market_snapshot") {
        const query = (args as { query: Record<string, unknown> }).query;
        let filtered = [...rows];
        const text = String(query.text ?? "").trim().toLowerCase();
        if (text) filtered = filtered.filter((row) => row.name.toLowerCase().includes(text) || row.symbol.includes(text));
        const markets = query.markets as string[] | undefined;
        if (markets?.length) filtered = filtered.filter((row) => markets.includes(row.market));
        for (const key of ["price", "changePercent", "turnoverRate", "amount", "pe", "pb", "marketCap", "floatMarketCap"]) {
          const range = query[key] as { min?: number; max?: number } | undefined;
          if (!range) continue;
          filtered = filtered.filter((row) => {
            const value = rangeValue(row, key);
            return value != null && (range.min == null || value >= range.min) && (range.max == null || value <= range.max);
          });
        }
        const sortBy = String(query.sortBy ?? "changePercent");
        const direction = query.sortDirection === "asc" ? 1 : -1;
        filtered.sort((left, right) => {
          const leftValue = rangeValue(left, sortBy);
          const rightValue = rangeValue(right, sortBy);
          if (leftValue == null && rightValue != null) return 1;
          if (leftValue != null && rightValue == null) return -1;
          if (leftValue !== rightValue) return ((leftValue ?? 0) - (rightValue ?? 0)) * direction;
          return left.instrumentId.localeCompare(right.instrumentId);
        });
        return { rows: filtered, total: filtered.length, page: 1, pageSize: 50, quoteGenerationId, membershipGenerationId, nodeId: "hs_a" };
      }
      if (command === "refresh_market_snapshot") {
        const attempt = ++refreshAttempt;
        window.setTimeout(() => { if (attempt === refreshAttempt) emitEvent("market-sync-progress", syncStatus("running", 1)); }, 150);
        window.setTimeout(() => {
          if (attempt !== refreshAttempt) return;
          selectionTime+=1000;
          quoteGenerationId = "quote-generation-002";
          membershipGenerationId = "membership-generation-002";
          emitEvent("market-sync-progress", syncStatus("complete", 2));
          emitEvent("market-snapshot-updated", { providerId: "sina", nodeId: "hs_a", quoteGenerationId, membershipGenerationId });
        }, 550);
        return syncStatus("running", 0);
      }
      if (command === "cancel_market_snapshot_refresh") {
        refreshAttempt += 1;
        return syncStatus("failed", 0, { code: "Cancelled", message: "fixture sync cancelled", providerId: "sina", operation: "refresh", retryable: false });
      }
      if (command === "add_market_stock_to_lane") {
        const request = (args as { request: { laneId: string; instrumentId: string } }).request;
        const key = `${request.laneId}:${request.instrumentId}`;
        if (added.has(key)) throw new Error("duplicate_instrument_in_lane");
        added.add(key);
        return { id: `fixture-${request.instrumentId}`, laneId: request.laneId, instrumentId: request.instrumentId };
      }
      return null;
    };

    Object.assign(globalThis, { isTauri: true });
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "market-center" } }, invoke,
        transformCallback(callback?: Callback, once = false) {
          const id = nextCallbackId++;
          callbacks.set(id, (payload) => {
            callback?.(payload);
            if (once) callbacks.delete(id);
          });
          return id;
        },
        unregisterCallback(id: number) { callbacks.delete(id); },
        runCallback(id: number, payload: unknown) { callbacks.get(id)?.(payload); }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener(event: string, id: number) {
          listeners.set(event, (listeners.get(event) ?? []).filter((listenerId) => listenerId !== id));
          callbacks.delete(id);
        }
      }
    });
  }, withSelection);
}
