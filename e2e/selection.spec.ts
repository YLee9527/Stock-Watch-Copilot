import { expect, test } from "@playwright/test";
import { installMarketCenterFixture } from "./marketFixture";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("stock-watch-copilot-pro-ui-preferences-v1", JSON.stringify({ theme:"dark",language:"zh-CN",onboardingVersion:1 })));
  await installMarketCenterFixture(page,true);
  await page.goto("/#/market");
  await page.getByRole("button",{name:"AI 选股",exact:true}).click();
});

test("confirms conditions, preserves explicit preview semantics, then reopens and deletes history",async({page},testInfo)=>{
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  await expect(workspace.getByText("当前仅可生成条件预览")).toBeVisible();
  const run=workspace.getByRole("button",{name:"生成条件预览",exact:true});
  await expect(run).toBeDisabled();
  await workspace.getByText("数值条件（0 项）",{exact:true}).click();
  await workspace.getByRole("spinbutton",{name:"价格（元） 最小值",exact:true}).fill("1000");
  await workspace.getByRole("checkbox",{name:/确认以上范围/}).check();
  await run.click();
  await expect(workspace.getByRole("heading",{name:"已保存的筛选结果"})).toBeVisible();
  await expect(workspace.getByText("规则已保存 · AI 未核查",{exact:true})).toBeVisible();
  await expect(workspace.getByRole("row",{name:/贵州茅台/})).toBeVisible();
  await workspace.getByRole("row",{name:/贵州茅台/}).getByRole("button").click();
  await expect(workspace.getByRole("complementary",{name:"候选详情"})).toContainText("尚未核实");
  await workspace.getByRole("complementary",{name:"候选详情"}).scrollIntoViewIfNeeded();
  await page.screenshot({path:testInfo.outputPath("selection-dark.png")});
  await workspace.getByRole("button",{name:"正式候选",exact:true}).click();
  await expect(workspace.locator("tbody tr")).toHaveCount(0);
  await workspace.getByRole("textbox",{name:"运行名称"}).fill("固定样本研究");
  await workspace.getByRole("button",{name:"保存名称",exact:true}).click();
  await page.getByRole("button",{name:"市场概览 / 股票筛选",exact:true}).click();
  await page.getByRole("button",{name:"AI 选股",exact:true}).click();
  await workspace.getByText("运行历史（1/100）",{exact:true}).click();
  await workspace.getByRole("button",{name:/固定样本研究 · 预览 1/}).click();
  await workspace.getByRole("button",{name:"删除本次历史…",exact:true}).click();
  await expect(workspace.getByRole("alert")).toContainText("不会删除看板股票");
  await workspace.getByRole("button",{name:"确认删除历史",exact:true}).click();
  await expect(workspace.getByRole("heading",{name:"已保存的筛选结果"})).toHaveCount(0);
});

test("edits reset confirmation and saved defaults cannot authorize a new run",async({page})=>{
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  const confirmation=workspace.getByRole("checkbox",{name:/确认以上范围/});
  await expect(workspace.getByText("当前仅可生成条件预览")).toBeVisible();
  await confirmation.check();
  await workspace.getByRole("checkbox",{name:"科创板",exact:true}).check();
  await expect(confirmation).not.toBeChecked();
  await workspace.getByRole("button",{name:"保存条件",exact:true}).click();
  await expect(workspace.getByRole("status")).toContainText("条件已保存");
  await page.getByRole("button",{name:"市场概览 / 股票筛选",exact:true}).click();
  await page.getByRole("button",{name:"AI 选股",exact:true}).click();
  await expect(workspace.getByRole("checkbox",{name:"科创板",exact:true})).toBeChecked();
  await expect(confirmation).not.toBeChecked();
  await expect(workspace.getByRole("button",{name:"生成条件预览",exact:true})).toBeDisabled();
});

test("remains usable in a narrow light window with a keyboard accessible detail drawer",async({page},testInfo)=>{
  await page.setViewportSize({width:720,height:820});
  await page.evaluate(()=>document.documentElement.dataset.theme="light");
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  await expect(workspace.getByText("当前仅可生成条件预览")).toBeVisible();
  await workspace.getByRole("checkbox",{name:/确认以上范围/}).check();
  await workspace.getByRole("button",{name:"生成条件预览",exact:true}).click();
  const row=workspace.getByRole("row",{name:/贵州茅台/}).getByRole("button");
  await row.click();
  const detail=workspace.getByRole("complementary",{name:"候选详情"});
  await expect(detail).toBeFocused();
  await page.screenshot({path:testInfo.outputPath("selection-light-narrow.png")});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await detail.getByRole("button",{name:"关闭详情"}).click();
  await expect(row).toBeFocused();
});

test("reuses card company-list parsing, persists unverified leads, and retains cached lists after refresh failure",async({page})=>{
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  await expect(workspace.getByText("当前仅可生成条件预览")).toBeVisible();
  await workspace.getByRole("checkbox",{name:/确认以上范围/}).check();
  await workspace.getByRole("button",{name:"生成条件预览",exact:true}).click();
  await workspace.getByRole("row",{name:/贵州茅台/}).getByRole("button").click();
  const leads=workspace.getByRole("region",{name:"公司资料线索",exact:true});
  await leads.getByRole("button",{name:"获取公司资料",exact:true}).click();
  await expect(leads.getByText("已保存线索（3）",{exact:true})).toBeVisible();
  await expect(leads.getByRole("button",{name:"公司公告线索",exact:true})).toBeVisible();
  await expect(leads.getByText("后续资料：晚于原运行截止时点，不回填原始结果。",{exact:true})).toHaveCount(3);
  await expect(leads.getByText("未核查 · 不计入独立支持证据",{exact:true})).toHaveCount(3);
  await page.evaluate(async()=>{const native=(window as unknown as {__TAURI_INTERNALS__:{invoke:(command:string)=>Promise<unknown>}}).__TAURI_INTERNALS__;await native.invoke("fixture_fail_company");});
  await leads.getByRole("button",{name:"刷新公司资料",exact:true}).click();
  await expect(leads.getByText(/旧缓存（刷新失败）/)).toHaveCount(3);
  await expect(leads.getByRole("button",{name:"公司资讯线索",exact:true})).toBeVisible();
  await workspace.getByRole("button",{name:"关闭详情",exact:true}).click();
  await workspace.getByRole("row",{name:/贵州茅台/}).getByRole("button").click();
  await expect(leads.getByText("已保存线索（3）",{exact:true})).toBeVisible();
  await expect(workspace.getByText("规则已保存 · AI 未核查",{exact:true})).toBeVisible();
});

test("adds once then locates the existing watchboard card without overwriting it",async({page})=>{
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  await expect(workspace.getByText("当前仅可生成条件预览")).toBeVisible();
  await workspace.getByRole("checkbox",{name:/确认以上范围/}).check();
  await workspace.getByRole("button",{name:"生成条件预览",exact:true}).click();
  await workspace.getByRole("row",{name:/贵州茅台/}).getByRole("button").click();
  const action=workspace.getByRole("region",{name:"加入或定位看板",exact:true});
  await action.getByRole("button",{name:"加入看板",exact:true}).click();
  await expect(action.getByRole("status")).toContainText("已加入看板");
  await expect(action.getByRole("button",{name:"加入看板",exact:true})).toHaveCount(0);
  await action.getByRole("button",{name:"定位已有卡片",exact:true}).click();
  expect(await page.evaluate(()=>(window as unknown as {selectionLocatedCard:string}).selectionLocatedCard)).toBe("existing-selection-card");
});

test("creates a public research draft without a card or a model call and explains reference deletion",async({page})=>{
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  await expect(workspace.getByText("当前仅可生成条件预览")).toBeVisible();
  await workspace.getByRole("checkbox",{name:/确认以上范围/}).check();
  await workspace.getByRole("button",{name:"生成条件预览",exact:true}).click();
  await workspace.getByRole("row",{name:/贵州茅台/}).getByRole("button").click();
  const action=workspace.getByRole("region",{name:"转交研究工作台",exact:true});
  await action.getByRole("button",{name:"交给工作台研究…",exact:true}).click();
  await action.getByRole("textbox",{name:"研究问题",exact:true}).fill("核查增长来源和反证");
  await action.getByRole("button",{name:"保存研究草案并打开工作台",exact:true}).click();
  await expect(action.getByRole("status")).toContainText("尚未调用模型");
  const request=await page.evaluate(()=>(window as unknown as {selectionResearchRequest:Record<string,unknown>}).selectionResearchRequest);
  expect(request.instrumentId).toBe("CN:SH:600519");expect(request).not.toHaveProperty("card");expect(request).not.toHaveProperty("position");
  expect(await page.evaluate(()=>(window as unknown as {selectionOpenedResearch:string}).selectionOpenedResearch)).toBe("selection-public-task");
  await workspace.getByRole("button",{name:"关闭详情",exact:true}).click();
  await workspace.getByRole("button",{name:"删除本次历史…",exact:true}).click();
  await expect(workspace.getByRole("alert")).toContainText("有 1 个研究任务引用本记录");
  await expect(workspace.getByRole("alert")).toContainText("独立冻结上下文会保留");
});

test("requires separate model consent, exposes unsupported financial clauses and applies without running",async({page})=>{
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  await expect(workspace.getByText("当前仅可生成条件预览")).toBeVisible();
  await workspace.getByText("用自然语言生成条件草案",{exact:true}).click();
  await workspace.getByRole("textbox",{name:"自然语言选股要求",exact:true}).fill("成交额至少1亿元，利润增长");
  const generate=workspace.getByRole("button",{name:"调用模型生成草案",exact:true});
  await expect(generate).toBeDisabled();
  expect(await page.evaluate(()=>(window as unknown as {selectionDraftCalls?:number}).selectionDraftCalls??0)).toBe(0);
  await workspace.getByRole("checkbox",{name:/确认.*草案/}).check();
  await generate.click();
  const review=workspace.getByRole("region",{name:"条件草案审核",exact:true});
  await expect(review.getByText(/利润增长 · 不支持，未应用/)).toBeVisible();
  const apply=review.getByRole("button",{name:"应用已审核条件（不运行）",exact:true});
  await expect(apply).toBeDisabled();
  await workspace.getByRole("checkbox",{name:/确认以上范围/}).check();
  await review.getByRole("checkbox",{name:/已逐项核对原文与映射/}).check();
  await apply.click();
  await expect(workspace.getByRole("checkbox",{name:/确认以上范围/})).not.toBeChecked();
  await expect(workspace.getByRole("button",{name:"生成条件预览",exact:true})).toBeDisabled();
  await expect(workspace.getByRole("heading",{name:"已保存的筛选结果"})).toHaveCount(0);
  expect(await page.evaluate(()=>(window as unknown as {selectionDraftCalls?:number}).selectionDraftCalls)).toBe(1);
  await workspace.getByText("数值条件（1 项）",{exact:true}).click();
  await expect(workspace.getByRole("spinbutton",{name:"成交额（元） 最小值",exact:true})).toHaveValue("100000000");
  await expect(workspace.getByText("模型推断",{exact:true})).toHaveCount(1);
});

test("batch review requires explicit preview and budget consent, saves leads before queueing and retries only once",async({page},testInfo)=>{
  const workspace=page.getByRole("region",{name:"AI 选股",exact:true});
  await workspace.getByRole("checkbox",{name:/确认以上范围/}).check();
  await workspace.getByRole("button",{name:"生成条件预览",exact:true}).click();
  await workspace.getByRole("button",{name:"批次 AI 核查…",exact:true}).click();
  const batch=workspace.getByRole("region",{name:"批次 AI 核查",exact:true});
  await batch.getByRole("button",{name:"预览候选与调用上限",exact:true}).click();
  await expect(batch.getByText(/该范围没有候选/)).toBeVisible();
  await expect(batch.getByRole("button",{name:"采集资料并提交核查",exact:true})).toBeDisabled();
  await batch.getByRole("checkbox",{name:/包含风险未核实/}).check();
  await batch.getByRole("button",{name:"预览候选与调用上限",exact:true}).click();
  await expect(batch.getByText(/初次最多派发 1 个/)).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("batch-confirmation-dark.png"),animations:"disabled"});
  await expect(batch.getByRole("button",{name:"采集资料并提交核查",exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>(window as unknown as {selectionBatchDispatches?:number}).selectionBatchDispatches??0)).toBe(0);
  await batch.getByRole("checkbox",{name:/我已核对候选/}).check();
  await batch.getByRole("button",{name:"采集资料并提交核查",exact:true}).click();
  await expect(batch.getByText(/累计应用派发 1\/2/)).toBeVisible();
  await batch.getByRole("button",{name:"取消本批次未完成核查",exact:true}).click();
  await batch.getByText("贵州茅台 · 已取消 · 尚无核查结论",{exact:true}).click();
  await batch.getByRole("button",{name:"重试此项…",exact:true}).click();
  await expect(batch.getByRole("alert")).toContainText("可能继续产生费用");
  await batch.getByRole("button",{name:"确认重试一次",exact:true}).click();
  await expect(batch.getByText(/累计应用派发 2\/2/)).toBeVisible();
  await batch.getByRole("button",{name:"取消本批次未完成核查",exact:true}).click();
  await expect(batch.getByRole("button",{name:"重试此项…",exact:true})).toHaveCount(0);
  await page.setViewportSize({width:720,height:820});
  await page.evaluate(()=>document.documentElement.dataset.theme="light");
  await expect(batch.getByText(/累计应用派发 2\/2/)).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("batch-cancelled-light.png"),animations:"disabled"});
  await expect(workspace.getByRole("heading",{name:"已保存的筛选结果"})).toBeVisible();
});
