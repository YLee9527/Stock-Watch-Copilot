# 观研 · Guanyan Desk

**盯住关键变化，追踪研究线索。**

**Track what moves. Research what matters.**

股票看板、行情提醒与个股研究桌面应用。按分类管理自选股、设置价格或技术提醒，在研究工作台跟进问题和报告。支持用户按需下载本地模型，也可以使用自行配置的云端服务。

A desktop app for stock watchlists, alerts, and research. Organize a watchlist, configure price or technical alerts, and follow research questions in a dedicated workspace. Local models are available as optional downloads, alongside user-configured cloud providers.

## 快速体验 · Quick start

```sh
pnpm install --frozen-lockfile
pnpm dev
```

在终端显示的地址后打开 `/prototypes/ui/index.html` 即可体验离线看板。演示使用固定样本，无需账号、模型下载或桌面签名。桌面开发使用 `pnpm tauri dev`，环境和平台要求见[开发指南](docs/development/getting-started.md)。

Open `/prototypes/ui/index.html` on the local dev server to try the offline watchlist demo. For desktop development, run `pnpm tauri dev` after setting up the toolchain in the [developer guide](docs/development/getting-started.md).

## 文档 · Documentation

- [项目文档索引 · Docs](docs/README.md)
- [贡献指南 · Contributing](CONTRIBUTING.md)
- [数据与隐私 · Data and privacy](docs/user/privacy.md)
- [安全报告 · Security](SECURITY.md)
