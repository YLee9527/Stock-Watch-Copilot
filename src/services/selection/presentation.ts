import type { SelectionField } from "../../types/selection";

export const selectionFields: SelectionField[] = ["price", "changePercent", "amount", "turnoverRate", "marketCap", "floatMarketCap", "pe", "pb"];
const labels: Record<string, [string, string]> = {
  quote:["行情条件筛选（实验）","Quote conditions (experimental)"],sina:["新浪行情","Sina quotes"],tencent:["腾讯行情","Tencent quotes"],
  study_protocol_invalid:["请检查名称、评价窗口、基准口径、抽样上限与费用假设", "Check the name, horizons, benchmark, sample limit and costs"],
  study_input_not_eligible:["只能封存登记之后的新行情，且来源和执行条件须一致；未核实输入还需协议明确允许", "Seal only new post-registration data with matching source and execution parameters; unverified inputs require explicit protocol permission"],
  study_clock_order_unknown:["本机时序无法确认，请核对系统时间和输入时间", "Local ordering cannot be confirmed; check the system and input times"],
  study_history_full:["已达 250 份观察协议，请先清理记录", "250 protocols reached; delete unwanted records first"],
  study_input_history_full:["封存输入已达 1000 份或 256 MiB，请先清理观察记录", "Sealed inputs reached 1000 records or 256 MiB; clean observation records first"],
  study_input_too_large:["单份封存输入超过 16 MiB，无法保存", "A sealed input exceeds 16 MiB"],
  study_generation_already_sealed:["该行情与成员版本已经封存，不重复计为新样本", "This quote and membership generation is already sealed; it is not another sample"],
  study_inputs_changed:["封存数量已变化，请刷新记录后重新确认删除", "Input count changed; refresh and confirm deletion again"],
  study_source_changed:["相同运行的输入指纹发生变化，原封存副本不覆盖", "The source fingerprint changed; the sealed copy is retained"],
  study_integrity_failed:["观察协议校验失败，无法使用", "Protocol integrity validation failed"],
  selection_reference_changed:["原运行已删除或输入指纹已变化，请重新打开历史运行", "Original run was removed or its fingerprint changed; reopen the saved run"],
  pitFinancials:["按公开时点保留版本的财务数据","Financials with publication versions"], comparableValuation:["同口径估值","Comparable valuation"], revisedFormulaValidation:["修订公式验证","Revised formula validation"], adjustedHistory:["权益事件一致的历史行情","Event-consistent price history"], industryTotalReturn:["行业总收益","Industry total return"], pitDividends:["按时点区分状态的分红历史","Dated dividend history"], capitalExpenditure:["资本开支口径","Capital expenditure"], cashFlow:["可比现金流","Comparable cash flow"], enterpriseValue:["企业价值口径","Enterprise value"], formulaValidation:["公式与参数验证","Formula validation"], pitQuarterlyFinancials:["按公开时点保留的单季财务","Dated quarterly financials"], benchmarkTotalReturn:["一致基准总收益","Comparable benchmark return"], cashCoverage:["可归属的现金覆盖","Attributable cash coverage"], primaryEventDocuments:["事件原始披露","Primary event disclosures"], eventStateValidation:["事件阶段验证","Event state validation"], sectorFinancials:["行业专用财务口径","Sector financial definitions"], sectorRiskRules:["行业专用风险规则","Sector risk rules"],
  selection_review_no_eligible_candidates: ["本次范围没有可核查候选，请重新查看范围", "No review candidates; check the scope"],
  selection_review_history_full: ["已达 250 个核查批次，请先清理选股历史", "Review history reached 250 batches; delete selection history first"],
  selection_review_retry_not_allowed: ["此项仍在进行、已完成或已用完一次重试", "Item is active, complete, or its single retry is used"],
  selection_review_task_changed_create_new_batch: ["该任务的问题或能力已在工作台修改，请重新预览并确认新批次", "Task settings changed in the workspace; preview and confirm a new batch"],
  selection_review_missing_structured_output: ["模型未返回可核查的结构化结果；原筛选保留，可单独确认重试", "Model omitted structured review; screening is retained and retry requires confirmation"],
  confirm_model_draft_call: ["请先确认本次模型草案任务及费用未知状态", "Confirm the model draft task and unknown usage first"],
  condition_draft_dropped_requirement: ["草案遗漏了原文要求，请改写或重新生成后审核", "The draft omitted part of the original request; revise or regenerate and review"],
  condition_draft_source_not_verbatim: ["草案没有保留原文片段，未应用任何条件", "Draft source phrases were not verbatim; no conditions applied"],
  unsupported_condition_was_applied: ["模型将不支持的要求映射为可执行条件，草案已拒绝", "The model mapped an unsupported requirement to an executable condition; draft rejected"],
  invalid_condition_draft_format: ["模型没有返回有效条件草案，可明确要求后重试", "The model did not return a valid condition draft; clarify and retry"],
  condition_draft_unit_or_definition_invalid: ["草案单位或定义不符合当前字段口径，未应用", "Draft units or definitions do not match available fields; not applied"],
  condition_draft_history_full: ["草案历史已达1000份，请先删除已结束的草案", "Draft history reached 1000 jobs; delete completed history first"],
  condition_draft_metadata_mismatch: ["草案原文或模型记录不一致，无法应用", "Draft source or model metadata differs; cannot apply"],
  selection_references_changed: ["研究引用数量已变化，请重新查看删除影响并确认", "Research references changed; review deletion impact again"],
  price: ["价格（元）", "Price (CNY)"], changePercent: ["涨跌幅（%）", "Change (%)"], amount: ["成交额（元）", "Amount (CNY)"],
  turnoverRate: ["换手率（%）", "Turnover (%)"], marketCap: ["总市值（元）", "Market cap (CNY)"], floatMarketCap: ["流通市值（元）", "Float cap (CNY)"], pe: ["来源市盈率", "Reported PE"], pb: ["来源市净率", "Reported PB"],
  "100bnPlus": ["≥1000 亿元", "≥CNY 100bn"], "10to100bn": ["100亿–1000亿元", "CNY 10–100bn"], below10bn: ["低于100亿元", "Below CNY 10bn"],
  main: ["沪深主板", "SH/SZ main boards"], growth: ["创业板", "ChiNext"], star: ["科创板", "STAR"], beijing: ["北交所", "Beijing"],
  user: ["用户指定", "User specified"], template: ["模板默认", "Template default"], model: ["模型推断", "Model inferred"],
  matching: ["规则匹配", "Matching"], unmatched: ["不匹配", "Unmatched"], insufficientData: ["数据不足", "Insufficient data"],
  checked: ["已检查", "Checked"], unknown: ["待核实", "Unverified"], excluded: ["排除", "Excluded"], notApplicable: ["不适用", "Not applicable"],
  listing: ["上市状态", "Listing"], riskWarning: ["风险警示", "Risk warning"], suspension: ["停复牌", "Suspension"], audit: ["审计意见", "Audit opinion"], disclosure: ["披露异常", "Disclosure"], solvency: ["偿债", "Solvency"],
  close: ["收盘截止", "Close cutoff"], evening: ["晚间研究", "Evening research"], intraday: ["盘中临时", "Intraday preview"], unverified: ["时点未核实", "Time not verified"],
  provider_license_not_verified: ["数据源使用许可未核实", "Provider usage rights unverified"], calendar_not_verified: ["交易日未校验", "Trading calendar not verified"],
  close_not_verified: ["收盘一致性未校验", "Completed session not verified"], quote_date_unknown: ["行情交易日未知", "Quote trading date unknown"],
  mixed_or_unknown_quote_date: ["存在未知或不一致的行情交易日", "Unknown or mixed quote dates"], snapshot_time_not_verified: ["快照采集不代表同一收盘时点", "Collection does not prove a common close"],
  intraday_preview_only: ["盘中仅供临时预览", "Intraday preview only"], future_information_cutoff: ["信息截止时间超前", "Information cutoff is in the future"], empty_universe: ["证券池为空", "Empty universe"],
  board_unknown: ["板块范围待核实", "Board unverified"], board_out_of_scope: ["不在所选板块", "Board out of scope"], listing_age_unknown: ["上市交易日数未知", "Listing age unknown"], listing_age_below_250: ["上市不足 250 个交易日", "Listed fewer than 250 trading days"],
  risk_unknown: ["关键风险待核实", "Required risk facts unknown"], risk_excluded: ["已知风险排除", "Excluded by known risk"], conditions_unmatched: ["未满足条件", "Conditions not met"], quote_or_condition_data_missing: ["行情或条件字段缺失", "Quote or condition data missing"],
  invalid_security_identity: ["证券身份无效", "Invalid security identity"], snapshot_not_ready: ["快照未通过正式门禁", "Snapshot not formally ready"],
  missing_or_duplicate_check: ["缺少唯一有效检查记录", "Missing or duplicate check"], unverified_expired_or_future_check: ["来源、有效期或检查时点未通过校验", "Source, validity or check time not verified"],
  strategy_data_or_formula_not_ready: ["策略数据或公式尚未就绪", "Strategy data or formula not ready"], confirm_conditions_before_running: ["请先确认本次条件", "Confirm conditions before running"], select_at_least_one_board: ["至少选择一个板块", "Select at least one board"],
  minimum_exceeds_maximum: ["最小值不能大于最大值", "Minimum exceeds maximum"], invalid_numeric_bound: ["请输入有效数值", "Enter a finite number"], selection_history_quota_reached: ["历史已达到 100 次或 256 MiB 上限，请先清理", "History reached 100 runs or 256 MiB; remove old runs"],
  snapshot_integrity_error: ["快照完整性校验失败，请重新更新市场数据", "Snapshot integrity failed; refresh market data"], snapshot_generation_not_queryable: ["快照尚未完成或已不可用", "Snapshot is incomplete or unavailable"],
  selection_input_integrity_error: ["保存的输入完整性校验失败", "Saved input integrity failed"], selection_result_integrity_error: ["保存的结果完整性校验失败", "Saved result integrity failed"],
};
export function selectionLabel(key: string, zh: boolean): string { return labels[key]?.[zh ? 0 : 1] ?? key; }
export function selectionError(error: unknown, zh: boolean): string {
  const text = error instanceof Error ? error.message : String(error);
  return labels[text]?.[zh ? 0 : 1] ?? (zh ? `操作未完成：${text}` : `Operation failed: ${text}`);
}
export function selectionNumber(value: number | null | undefined): string { return value == null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 2 }); }
