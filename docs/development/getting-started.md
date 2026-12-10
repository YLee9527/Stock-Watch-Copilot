# 开发指南

## 环境与启动

在仓库根目录执行。主要开发平台为 macOS；Windows 本机构建与安装见下文。Tag 发布流程使用 Node.js 24 与 Rust stable，包管理器版本以 [package.json](../../package.json) 的 `packageManager` 为准（当前为 pnpm 12.20.0）。macOS 桌面构建需 Rust/Cargo 与 Xcode 工具链；Widget 另需完整 Xcode，详见 [Widget 架构](../architecture/macos-widget.md)。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 启动 Vite 前端预览。在终端显示的地址后加 `/prototypes/ui/index.html` 可体验离线股票看板演示，使用固定样本和仅在页面内保存的操作状态。需要原生 IPC、SQLite 或系统能力时，使用：

```sh
pnpm tauri dev
```

首次运行 Agent 新版会执行一次性数据库迁移：仅保留分类栏、股票卡片和交易记录，其余旧数据库业务数据清空，设置恢复默认值。迁移失败会回滚，成功后不会在重启时再次清理，详情见[数据归属、迁移与备份](../product/a-share-agent-v1.md#11-数据归属迁移与备份)。

若旧版启动报 `research_runs` 缺少 `task_id`，更新至包含上述迁移的代码后重新执行启动命令；无需删除数据库。`~/.cargo/config` 的弃用警告与此崩溃无关。

模型配置入口为「设置 → 模型 → 添加供应商」。目前选择 DeepSeek，填写配置名称、模型 ID、API Key 后保存；列表支持编辑、删除和设为当前。编辑时密钥留空表示不更换。第一条配置自动启用，删除当前项后需手动选择其他项，再返回研究工作台重试。密钥保存到系统钥匙串，供应商配置与凭据处理细节见[模型设置](../product/a-share-agent-v1.md#92-模型设置)。

「设置 → 模型应用」按功能展示任务指令。卡片默认收起提示词正文，点击标题展开；宽窗口每行两张，窄窗口每行一张。编辑、恢复默认和模型来源在收起时仍可操作。点击「编辑」打开弹框，可保存或取消；「恢复默认」恢复当前界面语言的默认指令。研究标题、微信研究摘要、筛选条件草稿和定时计划草稿可逐项切换云端或内置，切换后共用该卡片的提示词。研究报告格式识别固定使用内置模型，其余功能固定使用云端模型。内置模式显示逐项差异。模型来源偏好和补充指令保存在本机，普通和技术分析提示词沿用现有备份规则。

上传 K 线图、分析超时、默认分析类型与周期仍位于「设置 → AI 分析」。

首次使用研究工作台前，在「设置 → 研究组件」点击「下载运行时」。页面显示版本、下载量和安装阶段，可取消、重试、检查更新或重新下载修复。组件仅支持 Apple Silicon Mac，当前支持 DSH `0.2.2-rc.3`，无需另装 DSH/Node/npm。下载官方完整桌面 ZIP 后由应用校验并保存到私有目录；下载可能较大，失败后重试会重新下载。更新期间研究继续排队，已有研究运行期间拒绝替换组件。旧 `rc.1` / `rc.2` 用户需在此更新；升级后，到「设置 → 插件」为已安装的官方插件点击「安装兼容版本」，保留原配置、报告和定时计划。

若官方滚动清单已升级到应用尚未支持的版本，安装会停止并提示升级应用；当前尚无历史版本独立校验清单。下载、签名或 CLI 版本校验错误会显示在该页，未通过校验的包不会启用；可刷新状态后重新下载。运行时文件不包含在股票数据备份中。详细契约见[DSH 专用环境](../product/a-share-agent-v1.md#91-dsh-专用环境)。

若旧构建提示「官方清单中没有匹配的 macOS Apple Silicon ZIP 包」，可能是清单中的长地址使用 YAML 换行写法（如 `url: >-`），旧解析器未识别。当前解析器已兼容单行内容的换行字段及无缩进文件列表，仍严格校验官方地址、包版本、架构与 SHA-512；重新启动更新后的应用再下载。此修复由清单解析回归测试验证，真实下载与安装仍待联网验收。

## 提交前检查

每个新克隆在仓库根目录启用一次版本化的 Git 钩子：

```sh
git config --local core.hooksPath .githooks
```

提交时先检查暂存差异。前端改动运行类型检查和单元测试，原生改动运行 Rust 格式检查和 Clippy，脚本改动运行 Shell 与 JavaScript 语法检查及发布脚本测试。代码检查使用暂存内容，工作区中未暂存的修复不会掩盖错误。前端检查复用本机已安装的依赖，Rust 检查复用本机的构建缓存。任一检查失败时，修复并重新暂存后再提交。

## 验证

按改动选择最小检查；Tag 发布门禁定义见 [release.yml](../../.github/workflows/release.yml)，普通 PR 与推送到 `main` 运行 [ci.yml](../../.github/workflows/ci.yml)，涵盖前端构建、单元测试、选定的浏览器测试和 macOS Rust 格式检查、Clippy 及测试。发布流程见[桌面自动发布](../operations/desktop-release.md)。以下为现有命令，不表示本轮已执行。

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
| `pnpm smoke:selection` | 独立应用标识/数据目录的选股 debug 产物构建，之后执行隔离桌面验收 |

浏览器测试不能替代[原生 Smoke 验收](tauri-native-smoke.md)。失败时保留命令输出，分别检查依赖安装、工具链和系统权限；脚本结束不代表人工检查通过。

外部数据服务的 Rust 测试核对接入包生成契约并启动临时回环监听，仅使用合成数据。修改公开 DTO 或路由后，运行 `GUANYAN_WRITE_CONTRACTS=1 cargo test --manifest-path src-tauri/Cargo.toml --locked --lib external_data::kit::tests::generated_contracts` 重新生成。CI 比较生成文件并运行示例契约检查。性能与平台验收见[外部数据服务架构](../architecture/external-data-service.md)。

## 构建与版本

- 普通桌面构建：`pnpm tauri build`。
- Widget 构建：`pnpm tauri:build:widget`；签名、App Group 与系统版本要求见 [Widget 架构](../architecture/macos-widget.md)。
- Widget 构建与测试共用 Xcode 发现逻辑：优先显式 `DEVELOPER_DIR`，其次当前选中的完整 Xcode，再查找 `/Applications/Xcode.app`、`/Applications/Xcode-beta.app`；不会修改系统的 `xcode-select`。仅选中 Command Line Tools 但已安装完整 Xcode 时也能自动构建。非标准安装路径可显式设置 `DEVELOPER_DIR`。链接器仍通过 `xcrun --find clang` 查找，可用 `STOCKWATCH_CARGO_LINKER` 覆盖。
- 默认复用 Xcode 为 Widget 选择的签名证书指纹，避免同名证书歧义；可用 `STOCKWATCH_CODE_SIGN_IDENTITY` 显式指定签名身份。
- `pnpm tauri:build:appstore` 实际构建后替换本机已安装应用、注册 Widget 并启动；名称不代表完成 App Store 分发。
- 版本以 [version.properties](../../version.properties) 为来源；修改后执行 `pnpm sync-version`。具体同步目标以[脚本](../../scripts/sync-version.js)为准。
- `pnpm deploy` 会同步版本、创建提交和标签并尝试推送；使用前审查[发布脚本](../../scripts/deploy.js)。文档整理无需执行此命令。

主应用构建目标与产品支持承诺的差异见[差异记录](documentation-maintenance.md)。本指南不声明 macOS 11–13 已通过实机验收。

GitHub Releases 自动构建仅由包含于 `main` 历史的版本 Tag 推送触发，先检查后打包，详情见[桌面自动发布](../operations/desktop-release.md)。

## Windows 本机构建与安装

Windows release 主程序使用 GUI 子系统，打开已安装应用不会附带控制台窗口。开发模式保留控制台日志。旧安装若出现随应用打开的终端窗口，需重新构建并安装包含此入口配置的版本。

Tauri 前端 API 与插件依赖固定版本，并与 `src-tauri/Cargo.lock` 保持相同主/次版本。若构建报告 `Found version mismatched Tauri packages`，先执行 `pnpm install --frozen-lockfile` 恢复锁定依赖；升级 Tauri 时同时核对前后端版本，不跳过 CLI 的兼容检查。

先安装 Node.js 24、项目指定的 pnpm、Rust stable（MSVC 工具链）、Visual Studio Build Tools 的“使用 C++ 的桌面开发”（含 Windows SDK）和 WebView2 Runtime。在仓库根目录执行 `pnpm install`，然后运行：

```powershell
pnpm tauri:build:windows
```

[脚本](../../scripts/build-install-windows.ps1)构建 release 版 NSIS 安装程序，成功后打开安装向导并等待完成；升级前从系统托盘退出观研。构建或安装失败会返回非零退出码，构建失败不会启动旧安装包。安装向导由用户选择安装位置与完成升级；脚本不会删除应用数据。

安装包位于 `src-tauri/target/windows-install/release/bundle/nsis/*-setup.exe`，可复制到其他 Windows 电脑安装。首次打包可能需要联网下载 NSIS 与 WebView2 引导程序。仅生成安装包、不打开向导时运行 `pnpm tauri:build:windows -SkipInstall`。脚本临时使用独立 Cargo 输出目录，结束后恢复原 `CARGO_TARGET_DIR`。

此命令不构建 macOS Widget；研究运行时目前仅支持 Apple Silicon Mac。Windows 原生功能仍需实机验收，生成安装包不代表全部功能已通过验证。

## 备份兼容回归

旧格式导入需同时校验和恢复已知缺失字段，不能只改变备份的版本号进行测试。`legacy_v6_task_backup` 构造缺少新版任务/通知字段的真实旧结构；损坏的现行格式、显式空值和其他缺失必填字段仍应拒绝。备份界面保留原生字符串错误，避免只显示“备份操作失败”。

对用户提供的文件，可用 `STOCKWATCH_BACKUP_TEST_PATH=/path/to/backup.json cargo test --manifest-path src-tauri/Cargo.toml external_backup_import_in_memory --lib -- --ignored` 只读验证及内存恢复。该检查不修改源文件或应用数据库，也不输出股票、交易或报告正文。2026-11-18 已用用户提供的 v6 文件复现旧字段拒绝问题，修复后完成内存校验与恢复，并核对主要数据表行数和源文件未变。
