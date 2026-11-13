# 开发指南

## 环境与启动

在仓库根目录执行。使用 macOS；CI 使用 Node.js 22 与 Rust stable，包管理器版本以 [package.json](../../package.json) 的 `packageManager` 为准（本次核对为 pnpm 11.2.2）。桌面构建需 Rust/Cargo 与 Xcode 工具链；Widget 另需完整 Xcode，详见 [Widget 架构](../architecture/macos-widget.md)。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 启动 Vite 前端预览。需要原生 IPC、SQLite 或系统能力时，使用：

```sh
pnpm tauri dev
```

首次运行 Agent 新版会执行一次性数据库迁移：仅保留分类栏、股票卡片和交易记录，其余旧数据库业务数据清空，设置恢复默认值。迁移失败会回滚，成功后不会在重启时再次清理，详情见[数据归属、迁移与备份](../product/a-share-agent-v1.md#11-数据归属迁移与备份)。

若旧版启动报 `research_runs` 缺少 `task_id`，更新至包含上述迁移的代码后重新执行启动命令；无需删除数据库。`~/.cargo/config` 的弃用警告与此崩溃无关。

模型配置入口为「设置 → 模型 → 添加供应商」。目前选择 DeepSeek，填写配置名称、模型 ID、API Key 后保存；列表支持编辑、删除和设为当前。编辑时密钥留空表示不更换。第一条配置自动启用，删除当前项后需手动选择其他项，再返回研究工作台重试。密钥保存到系统钥匙串，供应商配置与凭据处理细节见[模型设置](../product/a-share-agent-v1.md#92-模型设置)。

提示词、上传 K 线图、分析超时、默认分析类型与周期位于「设置 → AI 分析」，仅作用于普通分析和股票详情中的技术解读，不影响研究工作台。默认提示词为简体中文；已有自定义内容继续保留，可点击「恢复默认」切换到新的默认提示词。

## 验证

按改动选择最小检查；完整 CI 定义见 [ci.yml](../../.github/workflows/ci.yml)。以下为现有命令，不表示本轮已执行。

| 命令 | 范围 |
| --- | --- |
| `pnpm typecheck` | TypeScript 类型 |
| `pnpm test` | 前端单元测试 |
| `pnpm build` | 类型检查与生产前端构建 |
| `pnpm test:e2e` | Playwright 固定样本 UI；先运行 `pnpm exec playwright install chromium` |
| `cargo check --manifest-path src-tauri/Cargo.toml` | Rust 编译检查 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust 测试 |
| `pnpm test:widget` | Bridge 与 Widget Reader 原生测试 |
| `pnpm smoke:tauri` | 原生测试与 debug app 构建，之后仍需人工验收 |

浏览器测试不能替代[原生 Smoke 验收](tauri-native-smoke.md)。失败时保留命令输出，分别检查依赖安装、工具链和系统权限；脚本结束不代表人工检查通过。

## 构建与版本

- 普通桌面构建：`pnpm tauri build`。
- Widget 构建：`pnpm tauri:build:widget`；签名、App Group 与系统版本要求见 [Widget 架构](../architecture/macos-widget.md)。
- `pnpm tauri:build:appstore` 实际构建后替换本机已安装应用、注册 Widget 并启动；名称不代表完成 App Store 分发。
- 版本以 [version.properties](../../version.properties) 为来源；修改后执行 `pnpm sync-version`。具体同步目标以[脚本](../../scripts/sync-version.js)为准。
- `pnpm deploy` 会同步版本、创建提交和标签并尝试推送；使用前审查[发布脚本](../../scripts/deploy.js)。文档整理无需执行此命令。

主应用构建目标与产品支持承诺的差异见[差异记录](documentation-maintenance.md)。本指南不声明 macOS 11–13 已通过实机验收。
