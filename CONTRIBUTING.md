# 贡献指南 · Contributing

## 本地开发 · Local development

使用 Node.js 24、项目指定的 pnpm 和 Rust stable。前端预览无需模型账号，原生编译和系统功能调试见[开发指南](docs/development/getting-started.md)。

Use Node.js 24, the pnpm version in `package.json`, and stable Rust for desktop development. You can try the browser demo without a model account.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

在终端显示的地址后打开 `/prototypes/ui/index.html` 查看离线演示。Open that path on the local dev server for the offline demo.

## 提交改动 · Submitting changes

- 用一个 PR 说明一个问题或功能，描述复现步骤、预期行为和实际跑过的检查。界面改动可附使用示例数据的截图。
- 数据源改动需通过统一 Provider 接口接入；新增依赖、数据源或素材时，请在 PR 中列出来源及许可。
- 常用验证包括 `pnpm build`、`pnpm test`。涉及原生代码时运行 `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib`。
- 使用合成数据，提交前确认附件和日志已剔除真实交易、账户资料、API Key、微信二维码和回调地址。安全问题请走[私密报告渠道](SECURITY.md)。

Keep each PR focused. Describe repro steps, expected behavior, and the checks you ran. Use synthetic data in fixtures and screenshots. Include the source and license of any new dependency, data source, or asset. Report vulnerabilities through the private channel in [SECURITY.md](SECURITY.md).
