# Stock Watch Copilot UI Prototype Spec

> 适用状态：V1 UI 设计基线。布局建议、模型示例和原型提示不代表当前全部实现；相关专题及差异见[文档索引](../README.md)。

版本：v0.1  
文档类型：UI Prototype Spec  
目标平台：macOS Desktop App  
技术方向：React + Tauri v2  
核心形态：Kanban-style 股票分类盯盘板

---

## 1. 产品定位

Stock Watch Copilot 是一款面向个人投资者的 macOS 股票盯盘 App。

它不是交易软件，不接券商，不提供买入 / 卖出下单能力。它的核心价值是：

> 用户可以按行业、主题或个人策略创建多个股票分类卡片栏，并在每个卡片栏中添加股票卡片。App 自动实时刷新行情，让用户第一眼看到所有关注股票的价格、涨跌幅与状态。

---

## 2. UI 核心原则

### 2.1 一眼扫盘

主窗口必须让用户在打开后快速看到：

- 有哪些股票分类
- 每个分类下有哪些股票
- 每只股票当前价格
- 每只股票涨跌幅
- 每只股票当前状态：观察中 / 接近买入价 / 接近卖出价

### 2.2 默认信息极简

股票卡片默认只展示核心信息：

- 股票名称
- 当前价格
- 涨跌幅
- 市场类型 + 股票代码
- 仅异常或触及计划价时显示紧凑状态提示，正常“观察中”隐藏

当前实现新增卡片右侧当日分时迷你图：无坐标轴，细折线与淡色渐变填充，相对昨收上涨用红色、下跌用绿色、平盘或缺昨收用灰色。交易中随卡片行情刷新更新真实分钟点，按完整交易时段定位，午休不占图宽，未交易部分留白。收盘后补取当天完整走势，完整后保留；非交易日（周末、交易所假日）与开盘前显示中性灰色虚线，悬停分别提示“非交易日”或“尚未开盘”。当天走势图不混入前一交易日曲线。悬停可查看日期和实际来源；取消“缓存”“分时暂无数据”等常驻文字。每次成功获取后将当天分钟序列合并保存到本地；重启先恢复当天已保存的走势，再联网更新。失败保留当天已有曲线（包括本地恢复的曲线），错误及收盘数据不完整的说明放入悬停提示；无曲线时用小型异常图标表示，不以平线伪装交易日请求失败。仅在主看板股票卡片启用，浮窗与期货暂不显示。

原有名称、价格、涨跌幅、市场代码、状态、交易摘要与卡片操作均保留。渲染、缓存和源选择通过固定样本测试；真实供应商响应、盘中刷新及原生明暗主题布局仍待实机验收。

不要在默认卡片中展示完整行情字段，例如今开、最高、最低、成交额、K 线图等。

### 顶部悬挂置顶卡片（当前实现）

置顶集合是顶部悬挂功能的唯一启用依据：只要存在置顶股票，预览就自动进入待触发状态；标题栏与托盘不提供独立开启入口。启动应用或导入数据后按置顶集合恢复，不受旧浮窗隐藏状态影响。鼠标在任一显示器中向上移动并进入顶部 2 个逻辑像素范围时，从该显示器顶部落下悬挂卡片：一条两端固定在屏幕顶部左右顶点、中央自然下垂的弧形晾衣绳，穿过各卡片右上角的金属圆孔；穿孔两侧采用不同遮挡层级：右侧绳段从圆孔沿卡片正面延伸至卡片边缘，左侧绳段藏在不透明卡片背后；卡片外接回连续主绳。以圆孔为支点，按实际卡片尺寸与均匀重心计算静止角，使重心落在支点正下方（常规宽卡约倾斜 60°），再叠加错峰小幅风摆；孔内绳段反向补偿卡片旋转，保持与主绳方向一致。沿顶部移动时保持展开；离开顶部 7 个逻辑像素保持区后，卡片上收，约 320ms 后隐藏原生窗口。检测使用全局指针位置轮询，适用于主窗隐藏或其他应用处于前台的场景，边界与 DPI 采用同一物理坐标系。

悬挂层不抢焦点、鼠标穿透，不在卡片上提供点击、拖动、关闭或取消置顶操作；置顶集合仍在主看板管理，取消最后一只置顶股票会停用预览。悬挂卡片展示名称、实时价格、涨跌幅与代码，正常观察状态不展示徽标。多只股票沿同一条绳按屏宽均分排列，圆孔位置按绳子的曲线计算；预览层高度为 340px，最多占当前屏幕 75%。遵循系统“减少动态效果”设置，停用晃动。

旧浮窗位置、尺寸字段保留兼容，但新布局自动沿鼠标所在显示器的顶部定位，不再应用自由拖动位置；设置中移除旧的初始位置选择。旧持久可见标记不再作为启用条件；鼠标离开或关闭窗口只临时收起，取消最后一张置顶卡片才停用。新增 `floating-edge-visibility` 布尔事件和 `floating_edge_expanded` 状态查询同步前后端动画，避免窗口加载时漏过展开事件。

验证范围：触顶方向、离开收起、边缘防抖与多屏负坐标有自动化测试。真实 macOS 菜单栏、全屏 Space、显示器切换、动画和不抢焦点/鼠标穿透仍需实机验收。

### 2.3 分类优先

主界面不是传统股票表格，而是分类卡片栏。

- 卡片栏横向排列
- 股票卡片在每个卡片栏中纵向排列
- 分类栏过多时，主内容区域出现横向滚动
- 单个分类栏内股票过多时，该分类栏内部出现纵向滚动

### 2.4 监控提醒，不做交易

计划买入价和计划卖出价只用于提醒和状态判断，不代表交易动作。

界面中禁止出现：

- 买入按钮
- 卖出按钮
- 券商交易入口
- 下单弹窗
- 持仓交易面板

---

## 3. 整体布局

主窗口采用 macOS 桌面应用结构：

```text
┌──────────────────────────────────────────────────────────────┐
│ macOS Window Bar                                              │
├──────────────────────────────────────────────────────────────┤
│ Top Toolbar                                                   │
├──────────────────────────────────────────────────────────────┤
│ Horizontally Scrollable Stock Lane Board                      │
│                                                              │
│  Lane 1        Lane 2        Lane 3        Lane 4        ... │
│  新能源        AI / 算力     ETF           港股              │
│  Card          Card          Card          Card              │
│  Card          Card          Card          Card              │
│  Card          Card          Card          Card              │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│ Bottom Status Bar                                             │
└──────────────────────────────────────────────────────────────┘
```

---

## 4. macOS Window Bar

### 4.1 内容

窗口顶部保留 macOS 原生窗口栏视觉：

- 左侧：红 / 黄 / 绿窗口控制按钮
- 中间或左侧：应用标题 `Stock Watch Copilot`
- 右侧：简要运行状态

### 4.2 右侧状态示例

```text
数据源 Sina / Tencent    自动刷新 开启    09:42:18
```

### 4.3 视觉要求

- 深色模式
- 半透明或近黑背景
- 高度紧凑
- 不抢主内容视觉焦点

---

## 5. Top Toolbar

### 5.1 目的

顶部工具栏用于快速搜索、创建卡片栏、控制刷新和筛选状态。

当前 Header 分为两层：标题栏右侧使用统一分段控件切换股票看板 / Agent 工作台，其后是时间，以及市场中心、设置图标按钮。原“更多”菜单取消，齿轮图标直接打开设置；原 AI 分析快捷入口由 Agent 工作台切换按钮承担。各图标均提供悬停提示、可访问名称与键盘焦点样式。

搜索框右侧增加“累计收益”与眼睛图标按钮，汇总当前所有股票卡片的累计收益（已实现收益 + 有效行情估值的持仓收益），包括已清仓卡片，不受搜索词或分类过滤影响；已移除卡片的归档交易不计入。复用卡片收益计算，将每张卡片显示的两位小数按整数分累加；多币种分别展示，不做隐式汇率换算。有持仓且行情缺失或延迟时，相应币种总额显示 `--`，不将缺失估值当成 0。

金额默认隐藏为 `***`，不渲染实际金额或涨跌颜色；睁眼时显示、闭眼时隐藏，开关状态以设备 UI 偏好 `showTotalProfit` 保存，重启保留。此开关为全局持仓与收益可见状态，由工具栏与全部股票卡片共享：闭眼时，汇总金额、持仓股数、成本、持仓收益、持仓收益率和累计收益统一渲染为 `***`，已清仓卡片的累计收益也隐藏，且移除收益方向颜色；睁眼时同步恢复。隐藏值不写入 DOM、可访问名称或悬停提示。股票实时价格、涨跌幅等公开行情保持可见。眼睛按钮采用 28px 方形、零内边距与 Flex 双向居中，SVG 固定 17px，避免小按钮内边距挤偏图标。

看板工具栏右侧依次为“新增卡片栏”“新增股票”和“立即刷新”图标按钮；刷新沿用原行情刷新逻辑。标题栏图标为 28px，工具栏按钮统一为 30px；明暗主题均使用现有主题令牌。完整 Agent 工作台继续隐藏看板工具栏。

### 5.2 工具栏内容

从左到右：

1. 搜索框
2. `+ 新增卡片栏` 按钮
3. 自动刷新开关
4. 刷新频率下拉
5. 筛选 Chips
6. 手动刷新按钮

### 5.3 具体控件

#### 搜索框

占位文字：

```text
搜索股票 / 代码
```

作用：

- 搜索当前已添加股票
- 支持股票名称搜索
- 支持股票代码搜索

#### 新增卡片栏按钮

按钮文案：

```text
+ 新增卡片栏
```

点击后出现新增卡片栏弹窗或 Popover。

#### 自动刷新开关

文案：

```text
自动刷新
```

状态：

- 开启
- 关闭

#### 刷新频率下拉

默认值：

```text
3s
```

可选值建议：

- 1s
- 3s
- 5s
- 10s
- 30s

#### 筛选 Chips

默认筛选项：

```text
全部
重点
已触发
接近计划价
```

说明：

- `全部`：显示所有股票卡片
- `重点`：仅显示标记为重点的股票卡片
- `已触发`：仅显示触发提醒状态的股票卡片
- `接近计划价`：显示接近计划买入价或计划卖出价的股票卡片

#### 手动刷新按钮

图标按钮，点击后立即刷新所有股票行情。

---

## 6. 主内容区：Stock Lane Board

### 6.1 布局规则

主内容区是一个横向滚动的卡片栏 Board。

规则：

- 股票分类卡片栏横向排列
- 每个卡片栏固定宽度
- 卡片栏高度跟随主内容区
- 当卡片栏数量超出屏幕宽度时，出现横向滚动条
- 横向滚动条位于主内容区底部

### 6.2 建议尺寸

```text
Lane width: 260px - 300px
Lane gap: 12px - 16px
Board padding: 16px - 20px
```

### 6.3 视觉要求

- 每个 Lane 是一个独立圆角容器
- Lane 背景略高于主背景
- 边框使用低透明白色或深灰描边
- 不使用强烈阴影
- 不使用复杂网格背景，或将背景网格透明度降到极低

---

## 7. 股票卡片栏 Stock Lane

### 7.1 定义

Stock Lane 是用户自定义的股票分类栏。

典型分类：

- 新能源
- AI / 算力
- 半导体
- ETF
- 港股
- 美股
- 自选观察
- 长期持有

### 7.2 Lane Header

每个 Lane 顶部包含：

- 卡片栏名称
- 股票数量徽标
- 编辑按钮
- 新增股票按钮

示例：

```text
新能源   4    编辑图标    +
```

### 7.3 Lane Body

Lane Body 中股票卡片纵向排列。

规则：

- 股票卡片从上到下排列
- 卡片之间有固定间距
- 如果股票卡片数量超过 Lane 可见高度，Lane Body 内部出现纵向滚动条
- 不影响整个 Board 的横向滚动

### 7.4 Lane Empty State

当卡片栏为空时，显示空状态：

```text
+ 新增股票
```

视觉：

- 虚线边框
- 低强调
- 点击可打开新增股票 Popover

---

## 8. 股票卡片 Stock Card

### 8.1 默认展示信息

每张股票卡片默认只展示：

- 股票名称
- 当前价格
- 涨跌幅
- 市场类型 + 股票代码
- 仅异常或触及计划价时显示紧凑状态提示，正常“观察中”隐藏

### 8.2 默认卡片布局

有交易记录的卡片额外显示持仓摘要：未清仓时显示持仓数量、成本、持仓收益、持仓收益率，以及“未清仓”和累计收益。累计收益为持仓收益加已实现收益；行情不可用或过期时，持仓收益、持仓收益率和累计收益显示 `--`。

清仓后显示“已清仓”和累计收益（已实现收益）。没有交易记录的卡片不显示持仓摘要。

```text
┌────────────────────────┐
│ 三花智控        +2.34% │
│ 44.57                  │
│ SZ 002050    接近买入价 │
└────────────────────────┘
```

### 8.3 字体层级

#### 股票名称

- 中等字号
- 半粗体
- 位于左上

#### 涨跌幅

- 位于右上
- 颜色强区分
- 红色：上涨
- 绿色：下跌

#### 当前价格

- 最大字号
- 数字使用等宽字体或等宽数字
- 位于中部左侧

#### 市场类型 + 股票代码

- 小字号
- 辅助灰色
- 位于左下

#### 状态徽标

- 正常“观察中”不展示，也不保留占位
- 数据延迟、数据异常及接近计划价时，显示 10px 文字配 4px 圆点，无胶囊背景和边框
- 与市场代码同行靠左排列；数据延迟不另占一行，悬停查看最近更新时间，异常详情也通过悬停提供

### 8.4 建议尺寸

```text
Card height: 72px - 88px
Card width: fill lane width
Card padding: 12px
Card border radius: 12px - 14px
Card gap: 8px - 10px
```

### 8.5 颜色规则

#### 涨跌幅颜色

采用中国股票习惯：

- 上涨：红色
- 下跌：绿色

#### 状态 Badge 颜色

状态颜色独立于涨跌幅颜色。

| 状态 | 文案 | Badge 颜色 |
|---|---|---|
| 观察中 | 不显示 | 无 |
| 接近买入价 | 接近买入价 | 绿色 |
| 接近卖出价 | 接近卖出价 | 红色 |
| 数据延迟 | 数据延迟 | 灰色 / 黄色低强调 |
| 错误 | 数据异常 | 灰色 / 红色低强调 |

### 8.6 卡片状态优先级

默认状态判断：

1. 如果数据异常，显示 `数据异常`
2. 如果数据延迟，显示 `数据延迟`
3. 如果当前价接近计划买入价，显示 `接近买入价`
4. 如果当前价接近计划卖出价，显示 `接近卖出价`
5. 其他情况内部状态为 `观察中`，卡片不显示状态提示

接近规则建议：

```text
abs(currentPrice - targetPrice) / targetPrice <= 0.01
```

即默认 1% 以内视为接近。后续可在设置中调整。

---

## 9. 右键菜单 Context Menu

### 9.1 触发方式

用户右键点击任意股票卡片时，弹出 macOS 风格浮层菜单。

### 9.2 菜单样式

- 原生 macOS context menu 风格
- 圆角
- 半透明或深色浮层
- 紧凑行高
- 出现在被右键点击的卡片附近

### 9.3 菜单项

菜单顺序固定：

```text
设置计划买入价
设置计划卖出价
标记为重点
移动到其他卡片栏
查看详情
删除
```

### 9.4 删除项规则

- `删除` 必须是菜单最后一项
- 使用 destructive 样式
- 文案可使用红色
- 与上方菜单项之间可以有分割线
- 点击后删除当前股票卡片

### 9.5 设置计划买入价

点击 `设置计划买入价` 后，出现小型输入弹窗或 Popover。

字段：

```text
计划买入价
```

操作：

```text
取消
保存
```

保存后更新该股票卡片的 plannedBuyPrice。

### 9.6 设置计划卖出价

点击 `设置计划卖出价` 后，出现小型输入弹窗或 Popover。

字段：

```text
计划卖出价
```

操作：

```text
取消
保存
```

保存后更新该股票卡片的 plannedSellPrice。

### 9.7 计划价说明

计划买入价和计划卖出价只是用户自定义提醒价格，不是交易指令。

界面中不出现：

- 立即买入
- 立即卖出
- 下单
- 委托
- 交易确认

---

## 10. 新增卡片栏

### 10.1 入口

入口位置：顶部工具栏 `+ 新增卡片栏`。

### 10.2 交互

点击后出现 Popover 或 Modal。

标题：

```text
新增卡片栏
```

字段：

```text
卡片栏名称
```

占位：

```text
请输入卡片栏名称，例如 AI / 算力
```

按钮：

```text
取消
创建
```

### 10.3 校验规则

- 名称不能为空
- 名称建议不超过 20 个字符
- 同名允许与否可后续配置；MVP 可允许同名，但建议提示用户

---

## 11. 新增股票卡片

### 11.1 入口

入口位置：每个 Lane Header 右侧的 `+` 或 `+ 新增股票`。

### 11.2 交互

点击后出现 Popover。

标题：

```text
新增股票
```

字段：

1. 股票类型
2. 股票号

### 11.3 股票类型

下拉选项：

```text
SZ
SH
HK
US
ETF
```

### 11.4 股票号

输入框占位：

```text
例如 002050
```

### 11.5 按钮

```text
取消
添加
```

### 11.6 添加后的行为

用户只输入股票类型和股票号。

添加成功后，系统自动：

- 创建股票卡片
- 请求行情数据
- 自动补全股票名称
- 显示当前价格
- 显示涨跌幅
- 默认状态为 `观察中`

### 11.7 添加失败

失败时显示错误提示：

```text
未找到该股票，请检查股票类型和股票号
```

---

## 12. 底部状态栏

### 12.1 内容

底部状态栏展示系统运行状态：

```text
数据源：Sina / Tencent ｜ 自动刷新：开启 ｜ 刷新频率：3 秒 ｜ 上次更新：09:42:18 ｜ 成功：18 / 18 ｜ 失败：0 ｜ 市场状态：盘中
```

### 12.2 视觉要求

- 高度较低
- 使用辅助灰色文字
- 重要状态可使用轻微强调色
- 不影响主内容区视觉

---

## 13. 示例界面数据

### 13.1 Lane：新能源

股票卡片：

```text
宁德时代
203.40    +2.18%
SZ 300750    接近卖出价

三花智控
44.57    +2.34%
SZ 002050    接近买入价

比亚迪
238.90    -0.72%
SZ 002594    观察中

阳光电源
88.62    +1.16%
SZ 300274    观察中
```

### 13.2 Lane：AI / 算力

```text
中际旭创
187.20    +3.19%
SZ 300308    接近卖出价

新易盛
121.80    +1.86%
SZ 300502    观察中

工业富联
26.42    -1.15%
SH 601138    观察中

浪潮信息
41.85    +0.96%
SZ 000977    观察中
```

### 13.3 Lane：ETF

```text
沪深300ETF
3.782    -0.47%
SH 510300    观察中

纳指ETF
1.482    +0.35%
SH 513100    接近卖出价

科创50ETF
0.924    +1.15%
SH 588000    观察中

创业板ETF
1.832    -0.82%
SZ 159915    接近买入价
```

### 13.4 Lane：港股

```text
腾讯控股
388.20    +1.42%
HK 00700    观察中

小米集团
18.74    -0.64%
HK 01810    观察中

美团
112.60    +0.88%
HK 03690    观察中
```

### 13.5 Lane：美股

```text
Apple
192.40    +0.51%
US AAPL    观察中

NVIDIA
905.20    +2.76%
US NVDA    接近卖出价

Microsoft
428.70    -0.38%
US MSFT    观察中
```

---

## 14. 视觉风格规范

### 14.1 风格关键词

- macOS native
- Dark mode
- Apple Design
- Linear
- Raycast
- Compact
- Clean
- Professional
- Glanceable

### 14.2 背景

建议：

```text
主背景：#0B1117 / #0D1218
卡片栏背景：#121A22
股票卡片背景：#151E27
边框：rgba(255,255,255,0.08)
辅助文字：rgba(255,255,255,0.55)
主文字：rgba(255,255,255,0.9)
```

### 14.3 涨跌颜色

```text
上涨红：#FF5A5F
下跌绿：#3DDC84
```

### 14.4 状态 Badge 颜色

```text
观察中：灰色
接近买入价：绿色
接近卖出价：红色
数据延迟：黄色 / 灰色
数据异常：灰色 / 红色低强调
```

### 14.5 字体

建议：

- 系统字体：SF Pro Text / SF Pro Display
- 数字：使用 tabular numbers
- 股票价格可使用等宽数字特性

---

## 15. UI 状态

### 15.1 正常状态

- 数据正常刷新
- 股票卡片显示最新价格和涨跌幅
- 底部状态栏显示成功数量

### 15.2 加载状态

股票刚添加后：

```text
加载中...
```

可显示 Skeleton 或灰色占位。

### 15.3 数据延迟

当单只股票长时间未更新：

- 卡片状态显示 `数据延迟`
- 卡片整体降低透明度
- 保留上一笔价格

### 15.4 数据异常

当行情获取失败：

- 卡片状态显示 `数据异常`
- 保留上一笔缓存
- 不清空股票卡片

### 15.5 空 Board

当没有任何卡片栏时，显示：

```text
还没有卡片栏
创建一个分类，例如 新能源 / AI / ETF
[+ 新增卡片栏]
```

### 15.6 空 Lane

当卡片栏无股票时，显示：

```text
+ 新增股票
```

---

## 16. 组件拆分建议

```text
AppShell
├── WindowFrame
├── TopToolbar
│   ├── SearchInput
│   ├── AddLaneButton
│   ├── AutoRefreshToggle
│   ├── RefreshIntervalSelect
│   ├── FilterChips
│   └── ManualRefreshButton
├── StockLaneBoard
│   ├── StockLane
│   │   ├── StockLaneHeader
│   │   ├── StockCardList
│   │   └── EmptyLaneState
│   └── AddLanePlaceholder
├── StockCard
├── StockCardContextMenu
├── AddLanePopover
├── AddStockPopover
├── SetPlanPricePopover
└── BottomStatusBar
```

---

## 17. 数据模型建议

### 17.1 StockLane

```ts
type StockLane = {
  id: string
  name: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}
```

### 17.2 StockCard

```ts
type StockCard = {
  id: string
  laneId: string
  market: "SZ" | "SH" | "HK" | "US" | "ETF"
  symbol: string
  name?: string
  plannedBuyPrice?: number
  plannedSellPrice?: number
  pinned?: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}
```

### 17.3 StockQuote

```ts
type StockQuote = {
  market: "SZ" | "SH" | "HK" | "US" | "ETF"
  symbol: string
  name: string
  price: number
  changeAmount: number
  changePercent: number
  updatedAt: string
  source: string
}
```

### 17.4 StockCardStatus

```ts
type StockCardStatus =
  | "watching"
  | "near_buy_price"
  | "near_sell_price"
  | "stale"
  | "error"
```

---

## 18. 状态计算逻辑

```ts
function getStockCardStatus(
  currentPrice: number,
  plannedBuyPrice?: number,
  plannedSellPrice?: number,
  threshold = 0.01
): StockCardStatus {
  if (
    plannedBuyPrice &&
    Math.abs(currentPrice - plannedBuyPrice) / plannedBuyPrice <= threshold
  ) {
    return "near_buy_price"
  }

  if (
    plannedSellPrice &&
    Math.abs(currentPrice - plannedSellPrice) / plannedSellPrice <= threshold
  ) {
    return "near_sell_price"
  }

  return "watching"
}
```

---

## 19. Open Design Prompt 摘要版

可用于生成 UI 参考图：

```text
Create a high-fidelity macOS dark mode UI prototype for “Stock Watch Copilot”.

This is a personal stock monitoring app using a Kanban-style board.

Main layout:
- Stock category lanes are arranged horizontally.
- Each lane is a fixed-width vertical column.
- Stock cards inside each lane are arranged vertically.
- If there are too many lanes, show horizontal scrolling in the main board.
- If there are too many cards in one lane, show vertical scrolling inside that lane.

Each lane:
- Lane name, for example 新能源, AI / 算力, ETF, 港股, 美股.
- Stock count badge.
- Small edit icon.
- Small + 新增股票 button.

Default stock card:
Only show primary information:
- Stock name
- Current price
- Change percent
- Market tag + symbol
- Status badge

Status rules:
- 接近买入价: green badge
- 接近卖出价: red badge
- 观察中: gray badge

Right-click context menu:
When right-clicking a stock card, show a native macOS-style floating menu with:
- 设置计划买入价
- 设置计划卖出价
- 标记为重点
- 移动到其他卡片栏
- 查看详情
- 删除

The last item must be 删除, styled as destructive red text.

Use China stock color convention:
- Red means up.
- Green means down.

Style:
macOS native, dark mode, Apple Design + Linear + Raycast, clean, compact, rounded cards, subtle borders, production-ready.

Avoid:
- No spreadsheet table
- No right-side detail panel
- No candlestick chart
- No buy/sell buttons
- No broker UI
- No large detailed cards
- No complex analytics dashboard
```

---

## 20. MVP UI 验收标准

### 20.1 布局验收

- [ ] 主窗口是横向排列的卡片栏 Board
- [ ] 股票卡片在每个栏内纵向排列
- [ ] 卡片栏过多时主内容区可横向滚动
- [ ] 卡片过多时对应卡片栏内部可纵向滚动
- [ ] 无右侧详情面板
- [ ] 无股票表格主视图

### 20.2 卡片验收

- [ ] 默认股票卡片只展示名称、价格、涨跌幅、市场 + 代码、状态
- [ ] 上涨为红色
- [ ] 下跌为绿色
- [ ] 接近买入价为绿色 Badge
- [ ] 接近卖出价为红色 Badge
- [ ] 观察中为灰色 Badge

### 20.3 交互验收

- [ ] 可以新增卡片栏，只需填写卡片栏名称
- [ ] 可以在任意卡片栏新增股票，只需填写股票类型和股票号
- [ ] 右键股票卡片出现 context menu
- [ ] context menu 包含设置计划买入价
- [ ] context menu 包含设置计划卖出价
- [ ] context menu 最后一项是删除
- [ ] 点击删除可以删除该股票卡片

### 20.4 状态栏验收

- [ ] 显示数据源
- [ ] 显示自动刷新状态
- [ ] 显示刷新频率
- [ ] 显示上次更新时间
- [ ] 显示成功 / 失败数量
- [ ] 显示市场状态

---

## 21. 不做范围

MVP 阶段不做：

- K 线图
- 分时图
- 五档盘口
- 券商交易
- 买卖按钮
- 下单能力
- 复杂财务指标
- AI 自动交易建议
- 大型分析仪表盘
- 多窗口联动

---

## 22. 总结

本 UI 原型的核心不是做一个复杂金融终端，而是做一个：

> 横向分类、纵向卡片、实时刷新、状态清晰、适合一眼扫盘的 macOS 股票盯盘板。

第一版最重要的体验是：

```text
打开 App 后，用户可以立刻看到不同分类下所有股票的实时价格、涨跌幅和是否接近自己的计划买入 / 卖出价格。
```
