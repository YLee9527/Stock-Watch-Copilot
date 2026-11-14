# 桌面应用自动构建与发布

工作流：[release.yml](../../.github/workflows/release.yml)。普通分支推送和 PR 不再运行原独立 CI；只有 Tag 推送触发发布资格检查，没有手动或定时触发入口。

## 触发与版本

Tag 指向的提交必须可从远程 `main` 到达，可以是 `main` 当前提交或其历史提交。Tag 事件本身没有“来自哪个分支”的可靠属性，因此先完整拉取历史并执行祖先校验；不属于 `main` 的 Tag 仅产生一个资格检查记录，后续检查、编译和发布全部跳过。轻量 Tag 和附注 Tag 均支持，删除 Tag 不发布。

版本来源仍是 `version.properties`。Tag 必须为 `vX.Y.Z` 或 `X.Y.Z`，也支持 `vX.Y.Z-rc.N`；版本必须与 package.json、Tauri 配置和 Cargo.toml 一致。不一致时失败，不在 CI 中静默改版本。含预发布后缀的版本自动标记为 prerelease，不设置为 latest。

先同步版本、提交并推送到 main，再在相应提交打 Tag 并推送。例如已准备好 0.1.7 版本且远程没有同名 Tag 时：

```sh
git switch main
git pull --ff-only
pnpm sync-version
# 将版本变更提交并推送 main 后：
git tag -a v0.1.7 -m "Release v0.1.7"
git push origin v0.1.7
```

工作流文件与发布脚本必须包含在 Tag 指向的提交中；不要给旧版尚未包含该工作流的提交打 Tag 来启动新流程。`pnpm deploy` 仍会执行提交、分支推送与 Tag 推送；本次配置不运行该命令。

## 执行顺序

1. **资格检查**：确认 Tag 是 `main` 历史中的提交，校验版本，记录准确提交 SHA。
2. **代码检查**：macOS 运行发布门禁回归测试、前端类型与单元测试、Rust 格式/Clippy/测试、前端构建和 Playwright 功能检查。pnpm 从 packageManager 字段读取，Node.js 使用 24。
3. **并行构建**：三个矩阵任务始终检出已验证 SHA；任意代码检查失败不开始打包，任意构建失败不发布。
4. **统一发布**：再次确认 Tag 未被移动且提交仍属于 `main`，收集全部产物并计算 SHA-256；先创建草稿、上传全部文件，再公开到 GitHub Releases。只有该任务拥有 contents:write，使用内置 GITHUB_TOKEN，无需 PAT。

Playwright 发布门禁执行功能检查；现有 `visual baseline` 截图对比不在发布门禁中，避免托管 macOS/字体差异影响发布。视觉测试仍保留，可单独运行并维护已审阅基线；CI 不自动更新截图基线来掩盖差异。

## 产物

| 平台 | 架构 | 下载文件 |
| --- | --- | --- |
| macOS | Apple Silicon / arm64 | DMG、保留应用包结构的 `.app.zip` |
| macOS | Intel / x64 | DMG、保留应用包结构的 `.app.zip` |
| Windows | x64 | NSIS `.exe`、WiX `.msi` |
| 全部 | — | `SHA256SUMS.txt` |

构建产物先存为 Actions Artifact，保留 7 天；三组构建均成功才进入发布任务。重跑可替换未公开草稿附件；已公开的同名 Release 会被拒绝覆盖。失败时可在 Actions 查看相应阶段并重跑；如已公开需发布新版本，不移动旧 Tag。

## 签名与范围

默认 macOS 使用 ad-hoc 签名，Windows 安装包不做证书签名；未配置证书时不代表已获得 Apple 公证或 Windows 可信发布者身份，系统可能提示来源未验证。

可选仓库 Secrets：

- `APPLE_CERTIFICATE`：Developer ID 证书的 base64；`APPLE_CERTIFICATE_PASSWORD`：导出密码；`APPLE_SIGNING_IDENTITY`：对应签名身份。
- `APPLE_ID`、`APPLE_PASSWORD`（应用专用密码）、`APPLE_TEAM_ID`：用于 Apple 公证；配置时需保证完整有效。

未配置的可选凭据不会作为空字符串传给打包工具。本流程不配置 Windows 证书、应用自动更新、App Store 提交或原生 Widget 扩展打包；Widget 分发继续使用既有独立流程。

本地可验证资格脚本：`node --test scripts/release/check-tag.test.mjs`。完整跨平台编译、公证与 GitHub Release 上传需要实际推送 Tag 后由 Actions 验证；仅修改工作流不会触发发布。

参考：[GitHub Tag 触发过滤](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)、[Tauri GitHub 构建](https://tauri.app/distribute/pipelines/github/)、[macOS 签名](https://tauri.app/distribute/sign/macos/)。
