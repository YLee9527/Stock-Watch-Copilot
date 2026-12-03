# 桌面应用自动构建与发布

工作流：[release.yml](../../.github/workflows/release.yml)。PR 与 `main` 推送运行独立的 [ci.yml](../../.github/workflows/ci.yml)。只有 Tag 推送触发发布资格检查，没有手动或定时发布入口。

## 触发与版本

Tag 指向的提交必须可从远程 `main` 到达，可以是 `main` 当前提交或其历史提交。Tag 事件本身没有“来自哪个分支”的可靠属性，因此先完整拉取历史并执行祖先校验；不属于 `main` 的 Tag 仅产生一个资格检查记录，后续检查、编译和发布全部跳过。轻量 Tag 和附注 Tag 均支持，删除 Tag 不发布。

版本来源仍是 `version.properties`。Tag 必须为 `vX.Y.Z` 或 `X.Y.Z`，也支持 `vX.Y.Z-rc.N`；CI 校验版本必须与 package.json、Tauri 配置和 Cargo.toml 一致。不一致时失败，不在 CI 中静默改版本。含预发布后缀的版本自动标记为 prerelease，不设置为 latest。

## 本地版本发布脚本

项目脚本参考 Medex 的“版本源 → 同步 → 提交 → Tag → 推送”流程，增加本项目的 Widget 版本同步、远程校验与只读预演。本节描述本地脚本，不改变现有 Actions 工作流。

先合并功能代码并切换到 main，修改 `version.properties` 的 `VERSION`，再预演和发布：

```sh
git switch main
git pull --ff-only
# 编辑 version.properties，例如 VERSION=0.1.8
pnpm deploy:dry-run
pnpm deploy
```

`pnpm deploy` 会实际创建本地提交和附注 Tag，并推送到 origin。开发脚本不等于执行发布；仅在确定要发布版本时运行。脚本不在本地编译安装包，推送成功也不等于远端构建成功。

| 命令 | 行为 |
| --- | --- |
| `pnpm sync-version` | 从唯一 VERSION 同步配置和根包锁版本，不提交或联网 |
| `pnpm sync-version --check` | 只检查所有目标是否一致，不写入 |
| `pnpm sync-version --dry-run` | 展示待同步文件，不写入 |
| `pnpm deploy:dry-run` | 只读校验 Git 与版本、查询远程并展示计划，跳过 Rust 格式检查 |
| `pnpm deploy` | 校验 Git 与版本，检查 Rust 格式，再同步并提交版本文件、创建附注 Tag、原子推送 |
| `pnpm test:release` | 在临时本地仓库执行脚本测试，不连接 GitHub |

同步目标：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 中应用根包、`src-tauri/macos/project.yml`。依赖包版本不改，无需等待 Cargo 或联网生成锁文件。原生 macOS `MARKETING_VERSION` 使用不含预发布后缀的三段版本；可选正整数 `BUILD_NUMBER` 同步 `CURRENT_PROJECT_VERSION`，留空保留现值，不自动递增。App Store 分发仍须自行保证构建号满足对应要求。

版本格式使用无前导零的 `X.Y.Z`，可带合法 SemVer 预发布标识，如 `0.2.0-rc.1`；本地脚本不接受 `+build` 元数据、重复 VERSION 或不合法数字预发布标识。

发布前置条件：

- 当前分支必须是 main；不提供非 main 的绕过确认。
- origin 有唯一且相同的 fetch/push 地址，远程 main 存在，本地 HEAD 包含远程 main。普通发布会 fetch 最新 main 后验证；预演若缺少远程提交对象，需先手动 `git fetch origin`。
- 工作区/暂存区只能有上述版本文件和 `version.properties` 的改动；无关文件须先单独提交或整理，版本文件须已跟踪。脚本不会 `git add .`。
- 本地与远程均不存在 `vVERSION` 或 `VERSION` 两种形式的同版本 Tag。
- 本地已安装 Cargo 和 rustfmt。若格式检查失败，运行 `cargo fmt --manifest-path src-tauri/Cargo.toml` 并提交修复后再发布。
- 具有提交身份、远程推送权限；分支保护要求 PR 的仓库仍须遵守保护规则，脚本不会绕过。

同步先完成全部文件读取和格式校验，再开始写入；它不是跨文件事务，磁盘写入失败时需检查差异并重跑同步。发布只提交版本文件；已经同步并提交时直接给当前 HEAD 打 Tag，不创建空提交。main 与指定 Tag 使用 Git `--atomic` 推送，不强推、不推其他本地 Tag；服务端不支持原子推送或任一引用被拒绝时整体失败，不自动降级为分次推送。原子语义参见 [Git push 文档](https://git-scm.com/docs/git-push)。

### 失败与恢复

- 校验失败在同步之前停止；修复分支、版本、无关改动或网络问题后重试。
- 同步/提交失败保留已发生的本地修改，检查 `git status` 和 `git diff`，不会自动重置工作区。
- Tag 创建后推送失败或连接中断，保留本地提交与 Tag；先按错误提示使用 `git ls-remote` 核对远程 main、Tag 及其剥离后的提交（附注 Tag 的 `^{}` 引用），确认是否已接收。
- 确认远程尚未接收、权限/分支问题已排除后，按错误输出的准确 SHA 和引用执行原子推送恢复。重复执行 deploy 会拒绝已有本地 Tag，不会误建第二个版本。
- 已公开版本不移动、不覆盖、不自动删 Tag；需要更正时发布新版本。脚本不自动回滚已推送的 main。

工作流文件与发布脚本必须包含在 Tag 指向的提交中；不要给旧版尚未包含该工作流的提交打 Tag 来启动新流程。代码检查、macOS/Windows 安装包编译和 GitHub Releases 上传继续由以下现有工作流承担。

## 执行顺序

1. **资格检查**：确认 Tag 是 `main` 历史中的提交，校验版本，记录准确提交 SHA。
2. **代码检查**：macOS 运行发布门禁回归测试、前端类型与单元测试、Rust 格式/Clippy/测试、前端构建和 Playwright 功能检查。pnpm 从 packageManager 字段读取，Node.js 使用 24。
3. **并行构建**：三个矩阵任务始终检出已验证 SHA；任意代码检查失败不开始打包，任意构建失败不发布。
4. **统一发布**：再次确认 Tag 未被移动且提交仍属于 `main`，收集全部产物并计算 SHA-256；先创建草稿、上传全部文件，再公开到 GitHub Releases。只有该任务拥有 contents:write，使用内置 GITHUB_TOKEN，无需 PAT。

Playwright 发布门禁执行功能检查；现有 `visual baseline` 截图对比不在发布门禁中，避免托管 macOS/字体差异影响发布。视觉测试仍保留，可单独运行并维护已审阅基线；CI 不自动更新截图基线来掩盖差异。

## 产物

| 平台 | 架构 | 下载文件 |
| --- | --- | --- |
| macOS | Apple Silicon / arm64 | DMG、保留应用包结构的 `Guanyan-Desk_*.app.zip` |
| macOS | Intel / x64 | DMG、保留应用包结构的 `Guanyan-Desk_*.app.zip` |
| Windows | x64 | NSIS `.exe`、WiX `.msi` |
| 全部 | — | `SHA256SUMS.txt` |

发布标题及桌面安装包使用 Guanyan Desk。Windows MSI 保留旧版 WiX 升级代码。手动升级 macOS 时，用 `Guanyan Desk.app` 替换旧应用包；已有数据继续从原目录读取。

构建产物先存为 Actions Artifact，保留 7 天；三组构建均成功才进入发布任务。重跑可替换未公开草稿附件；已公开的同名 Release 会被拒绝覆盖。临时故障可直接重跑原工作流。若修复需要新增代码提交，先将修复合入 `main`，再用新版本 Tag 发布；重跑旧 Tag 仍会检查原提交。

## 签名与范围

默认 macOS 使用 ad-hoc 签名，Windows 安装包不做证书签名；未配置证书时不代表已获得 Apple 公证或 Windows 可信发布者身份，系统可能提示来源未验证。

可选仓库 Secrets：

- `APPLE_CERTIFICATE`：Developer ID 证书的 base64；`APPLE_CERTIFICATE_PASSWORD`：导出密码；`APPLE_SIGNING_IDENTITY`：对应签名身份。
- `APPLE_ID`、`APPLE_PASSWORD`（应用专用密码）、`APPLE_TEAM_ID`：用于 Apple 公证；配置时需保证完整有效。

未配置的可选凭据不会作为空字符串传给打包工具。本流程的桌面更新签名独立于操作系统证书和公证。App Store 提交与原生 Widget 扩展打包沿用其独立流程。

本地可验证资格脚本：`node --test scripts/release/check-tag.test.mjs`。完整跨平台编译、公证与 GitHub Release 上传需要实际推送 Tag 后由 Actions 验证；仅修改工作流不会触发发布。

参考：[GitHub Tag 触发过滤](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)、[Tauri GitHub 构建](https://tauri.app/distribute/pipelines/github/)、[macOS 签名](https://tauri.app/distribute/sign/macos/)。


## 桌面应用内更新

在「设置 → 通用 → 应用更新」可检查当前版本和稳定更新。签名发行版启动后检查一次。发现新版时只提示，下载与安装各由用户操作触发。下载完成后可选择安装并重启，有已知的模型研究或分析正在运行时，界面提示等待。Windows 安装器接管进程退出与重启。

首次启用更新时，用 Tauri CLI 在可信环境生成长期密钥。把公钥文件内容放入 Actions 变量 `TAURI_UPDATER_PUBLIC_KEY`，私钥文件内容和密码分别放入 Secrets `TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。保留离线私钥备份，后续版本继续使用同一密钥。密钥变更需要单独规划已安装客户端的迁移。本地普通构建沿用基础 Tauri 配置，直接启动并显示更新不可用。只有配置了更新公钥和端点的发行构建才加载更新插件。发布矩阵在临时目录生成更新配置。缺少密钥时发布打包失败。Tauri 更新签名与 Apple 签名、公证及 Windows 发布者签名分别验证。

发布任务检查 Apple Silicon、Intel、Windows NSIS 和 Windows MSI 的产物及签名。正式版随同安装包发布 `latest.json`，其 URL 指向该版本固定 Tag 下的更新包。预发布版不上稳定通道。Windows 按现有安装器类型选择更新包；解包运行或更新来源无法识别时可从 Releases 重新安装相应安装包。首个支持更新的版本仍需从 Releases 手动安装一次。

验证包括发布清单、客户端更新状态、验签失败和两个连续版本的覆盖安装。本地测试用临时密钥与独立应用标识。发布前分别在 macOS Apple Silicon、Intel 及 Windows NSIS/MSI 上检查启动、更新、重启和既有自选及设置保留。
