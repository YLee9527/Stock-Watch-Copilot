# 应用名称与标识

| 界面语言 | 应用名称 | 标语 |
| --- | --- | --- |
| 简体中文 | 观研 | 盯住关键变化，追踪研究线索。 |
| English | Guanyan Desk | Track what moves. Research what matters. |

欢迎页按应用语言显示名称与标语。桌面安装包使用 Guanyan Desk。原 Stock Watch Copilot Pro 的应用标识、数据目录、备份格式和钥匙串服务名继续用于升级兼容。

当前暂选「市场研究环」方案，以股票 → AI Agent → 盯盘为识别顺序：深灰蓝底板上突出红、白、绿三根 K 线，下方浅蓝轨道与节点表达 Agent 持续分析，末端黄色状态点表达监测。图标颜色为固定品牌图形，不表示当前市场涨跌或实时监测状态。

## 资源与使用

- `assets/branding/app-icon.svg`：按选定概念整理的矢量母版，保留 K 线、分析轨道与监测点，圆角底板外透明，无展示背景或投影。
- `assets/branding/app-icon.png`：从矢量母版导出的 1024px 图标，作为安装包、窗口、网页 favicon 和界面 Logo 的共同来源。
- `assets/branding/mark.svg`：同形简化单色图形，保留三根 K 线、轨道、节点和监测点，用于菜单栏的小尺寸模板图标。
- `src-tauri/icons/`：由 Tauri 生成的 PNG、ICNS、ICO 及平台图标；不要单独编辑导出文件。
- `public/favicon.png`：同一母版的 32px 导出。

标题栏、设置和 Agent 工作台统一使用 `app-logo` 样式与同一彩色图标，明暗主题不切换图形；图标自带底板与透明圆角，界面不再额外叠加圆角、描边或阴影。

macOS 菜单栏使用 `menu-template.png`，启用系统模板渲染，随菜单栏背景自动调整黑白，不跟随应用主题硬切换。其他桌面平台托盘及窗口使用彩色图标。

## 更新与生成

修改母版或单色图形后，在安装项目依赖的环境运行：

```sh
sh scripts/generate-icons.sh
```

脚本先从 SVG 导出 1024px PNG，再重新生成所有平台图标、36px 菜单栏模板及 favicon。应用包中的图标随下一次构建安装更新；仅更新网页资源不会修改已经安装的应用包。

验证包含源图尺寸、图标导出、前端类型检查与构建、Rust 编译检查。Dock、Finder 和菜单栏的最终系统显示需在重新构建的应用中确认。
