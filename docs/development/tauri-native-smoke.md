# Tauri 原生 Smoke 验收

Playwright 覆盖 React/UI，不作为原生能力验收。构建结束也不代表桌面交互、通知或模型验收通过。

## 通用发布检查

在 macOS 上运行 `pnpm smoke:tauri`，再完成脚本列出的四项人工检查：SQLite/IPC 往返、通知权限与投递、Outbox 退出恢复、休眠唤醒后的有限 catch-up。记录应用版本、macOS 版本、权限状态、休眠起止及结果。

## 隔离 AI 选股验收

运行 `pnpm smoke:selection`。脚本先校验测试配置与生产标识/链接协议不同，再构建 debug app、检查产物标识；不自动启动或删除数据，不要求模型密钥。

```sh
pnpm smoke:selection
open "src-tauri/target/debug/bundle/macos/Stock Watch Copilot Pro Selection Smoke.app"
```

配置：[tauri.selection-smoke.conf.json](../../src-tauri/tauri.selection-smoke.conf.json)，脚本：[selection-native-smoke.sh](../../scripts/selection-native-smoke.sh)。标识为 `com.stockwatch.copilot.pro.selection-smoke`，数据位于 `~/Library/Application Support/com.stockwatch.copilot.pro.selection-smoke`，链接协议为 `stockwatch-selection-smoke`。开机启动插件名称取当前产品名，避免测试产物复用正式名称。不要用正式应用数据目录替代此隔离目录。

无需调用模型的检查顺序：

1. 首次启动/重启时，原生看板与 SQLite 一致。空库显示空看板，默认设置持久化；浏览器独立演示可使用示例。实际已有分栏/卡片和旧版迁移数据不得被默认值覆盖。
2. 进入市场中心、更新完整快照。实际记录数量和错误/限制；完整 generation 不等于许可、交易日或风险已核实。缺数据只能生成明确预览。
3. 确认条件后生成预览，核对漏斗、未知风险与实际指标，命名、退出重启、重新打开同一记录。较长小数、市值和金额必须保持原指纹，不能通过重算旧哈希或绕过校验修复。
4. 候选详情获取三类公司列表，保留原始/后续/时点不明标记；成功抓取不代表已核查原文或已取得全市场金融数据许可。
5. 新建实际分栏后回到候选，刷新看板位置、加入一次、再定位已有卡片，验证计划价/持仓/置顶及位置不被覆盖。卡片空库与已有示例演示不能混淆。
6. 简洁页面不展示前向观察/协议/封存入口；这些能力留待后续。已有观察记录的底层与备份兼容保留，不计为本次产品交付。
7. 备份/恢复对照筛选、资料线索、研究任务和引用；恢复不重发模型或恢复任务调度。原生文件选择器、异常进程和真实大历史量单独验收。

需要模型的自然语言草案/批次核查另行验收，记录实际供应商、模型/工具版本、费用/用量、失败/取消及恢复。无密钥/无实际调用时不得填写“已通过真实模型验收”。

## 本轮实际记录

应用 1.0.0 debug，Apple Silicon arm64，macOS 27.2.1；只在上述隔离目录操作。完整过程和修复证据见[选股开发记录](ai-stock-selection-readiness.md)。

- 已实际验证：真实市场同步得到 5578 只；价格条件预览得到 1 只、正式候选为 0、风险未知；修复前创建的约 10 MB 冻结记录在修复后原样重开、中文命名成功；候选详情三类列表各 10 项归档。
- 验证中发现并修复：JSON 小数往返精度导致历史指纹失败；空库回退浏览器示例导致界面分栏与数据库不同步。前者已在原生旧记录复验；后者及新建分栏后的原生加入/定位仍待重启复验。
- 当前桌面验收阻塞：Mac 锁定，需用户手动解锁。未绕过系统锁定；后续原生操作、观察封存、系统备份选择器和真实模型均未计为通过。隔离库模型配置/研究运行数检查为 0，没有配置密钥或发起模型请求。

这些是有限范围的真实样本证据，不证明完整发布验收、数据授权、专业策略或历史效果通过。

## 微信深度集成隔离检查（2026-11-17）

使用独立标识 `com.stockwatch.copilot.pro.messaging-smoke`、独立深链接 `stockwatch-messaging-smoke` 和产品名 `Stock Watch Copilot Pro Messaging Smoke` 的 debug app，避免使用已有微信凭据和用户任务。已通过桌面操作核验通知配置保存/读取、任务自由描述提示、全自选范围、本地行情快照、暂停计划保存、立即执行和工作台报告。实例未绑定微信、未配置模型；无真实微信投递和模型调用。任务运行的 `model=local-data-snapshot`，报告明确显示空范围/缓存数据边界。具体配置与限制见[微信通信](../reference/weixin-channel.md)。
