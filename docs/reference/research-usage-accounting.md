# 研究用量记录

当前实现针对锁定的 DSH `0.2.2-rc.2`。入口为工作台每次运行的“本次能力与使用记录”，以及选股批次的“本批次累计用量（包含重试）”。这是已报告 Token 计数，不是账单或金额预算。

## 来源与范围

依据官方版本的 [JSON 事件投影](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.2/packages/bundle/headless/src/json-stream.ts) 和 [用量口径](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.2/packages/llm/token-meter/src/turn-usage.ts)：

- 只消费当前主 Agent 的 `session`、`status/step_start`、`status/step_end` 和 `final` 元数据。使用 `(turn, step)` 去重，不保存思考、报告正文、工具参数或结果。
- 上游 `step_end.usage` 已合计该步骤内有完整用量的重试尝试；本应用不再次相加上游内部重试。任一尝试未报告用量时，上游可省略整步用量，本应用保留未知。
- `inputTokens` 是未缓存输入；`cacheReadTokens` / `cacheWriteTokens` 另列，`reasoningTokens` 已含于输出，不重复相加。只有提供有效 `totalTokens`，或两个缓存桶均明确报告时，才有该步总量。缺缓存桶时不能简单用输入加输出冒充总量。
- 所有计数须为非负安全整数；矛盾总量、推理大于输出、负数/小数等拒绝。重复同一步同一计数幂等，冲突重复、不同会话或缺失生命周期标记不称完整。
- 这条流不包含全部委派内部模型调用，也没有可信金额/单价。未报告部分、取消后的在途消耗、工具服务收费和实际账单均可能未知。

## 保存与汇总

`research_runs.plugin_usage.tokenAccounting` 保存 `root-tokens-1` 元数据，每次运行最多 256 个步骤；超限只保留已有步骤并标记截断。它不是可信外部存证，不能防止有数据库权限者重写本地数据。

历史接口将原始逐步结构去除，仅在 `usage.tokens` 返回主研究范围、步骤/已报告步骤数、是否完整/截断/异常及各项已报告计数。`actualCost` 为 `null`。缺失、没有样本、没有完整可加口径或安全整数溢出返回未知，真实报告的零保留为零。完整仅指主过程这些步骤完整报告，不代表研究成功、全部子调用或金额完整。

批次队列事务为每次应用派发记录 `selectionAttempt={batchId,instrumentId,attempt}`，初次及一次手动重试分别标为 1/2；领取任务时更新能力快照保留该关联和用量。批次读取按任务及精确批次/证券关联返回 `attemptUsage`，工作台后来追加的普通追问不计入原批次。最新尝试仍独立显示；此前用量和失败/取消状态保留。

批次累计按运行 ID 去重，汇总已报告步骤，显示已关联派发数与预期数；缺可选计数桶不推断补足。旧记录只返回仍有明确身份的尝试，不从历史顺序猜出重试关联，缺失关联时累计不称完整。金额未知，派发次数上限不能称金额预算。

## 备份、删除与限制

现有 v6 备份已包含 `plugin_usage`，无需新表或版本迁移；旧备份缺新字段仍可读取，不自动付费补查。恢复校验步骤上限、计数、版本、尝试关联及同一候选重复尝试号；恢复未完成运行仍标中断，不自动重发。删除原选股历史后独立研究运行保留已记录用量与历史关联标识，原批次消失，标识不构成有效外键。

自然语言条件草案走独立 120 秒执行通道，当前没有 `research_runs` 用量记录，仍显示未知。实际模型/账单核对、委派内部用量、可配置金额上限和证据复用缓存尚未完成。

实现：`src-tauri/src/research/token_usage.rs`、`usage.rs`、`runtime.rs`、`src-tauri/src/selection/batches.rs`；前端汇总为 `src/services/selection/tokenAccounting.ts`。自动化证据见 [开发记录节点 15](../development/ai-stock-selection-readiness.md)。
