export type StockStatus = "strong" | "watch" | "risk" | "calm";

export interface MockQuote {
  symbol: string;
  name: string;
  group: string;
  price: number;
  changePercent: number;
  amountText: string;
  updatedAt: string;
  status: StockStatus;
  tags: string[];
}

export interface MockEvent {
  id: string;
  symbol: string;
  name: string;
  time: string;
  title: string;
  summary: string;
  risk: string;
  status: StockStatus;
  changePercent: number;
  tags: string[];
}

export interface MockHolding {
  symbol: string;
  name: string;
  cost: number;
  price: number;
  target: number;
  riskLine: number;
  plan: string;
  status: StockStatus;
}

export const disclaimer = "仅供研究和复盘参考，不构成投资建议。";

export const quotes: MockQuote[] = [
  {
    symbol: "sz002463",
    name: "沪电股份",
    group: "AI PCB",
    price: 74.1,
    changePercent: 4.8,
    amountText: "38.2 亿",
    updatedAt: "10:42:18",
    status: "strong",
    tags: ["放量拉升", "板块联动"],
  },
  {
    symbol: "sz300017",
    name: "网宿科技",
    group: "AI 算力",
    price: 9.82,
    changePercent: 2.9,
    amountText: "12.6 亿",
    updatedAt: "10:42:12",
    status: "watch",
    tags: ["午后回流", "量能观察"],
  },
  {
    symbol: "sz000066",
    name: "中国长城",
    group: "国产算力",
    price: 13.4,
    changePercent: -0.8,
    amountText: "16.1 亿",
    updatedAt: "10:41:58",
    status: "risk",
    tags: ["冲高回落", "计划偏离"],
  },
  {
    symbol: "sh601138",
    name: "工业富联",
    group: "AI 算力",
    price: 28.31,
    changePercent: 3.5,
    amountText: "41.7 亿",
    updatedAt: "10:42:03",
    status: "strong",
    tags: ["接近日内高点", "板块联动"],
  },
  {
    symbol: "sz000977",
    name: "浪潮信息",
    group: "服务器",
    price: 48.62,
    changePercent: 0.4,
    amountText: "22.4 亿",
    updatedAt: "10:41:47",
    status: "calm",
    tags: ["窄幅震荡"],
  },
];

export const events: MockEvent[] = [
  {
    id: "evt-1",
    symbol: "sz002463",
    name: "沪电股份",
    time: "10:12",
    title: "放量拉升 / 板块联动",
    summary: "5 分钟涨幅扩大，成交额同步放大，当前接近日内高点。",
    risk: "若后续量能无法延续，需要关注冲高回落风险。",
    status: "strong",
    changePercent: 4.8,
    tags: ["快速拉升", "成交额放大"],
  },
  {
    id: "evt-2",
    symbol: "sz000066",
    name: "中国长城",
    time: "10:48",
    title: "冲高回落 / 计划偏离",
    summary: "从日内高点回落，短线强度低于同组标的。",
    risk: "需要复核原计划中的支撑观察条件是否仍成立。",
    status: "risk",
    changePercent: -0.8,
    tags: ["冲高回落", "风险提醒"],
  },
  {
    id: "evt-3",
    symbol: "sz300017",
    name: "网宿科技",
    time: "13:20",
    title: "午后资金回流",
    summary: "午后成交活跃度提升，价格重新回到分时均线附近。",
    risk: "仍需观察持续放量条件，避免单次脉冲误判。",
    status: "watch",
    changePercent: 2.9,
    tags: ["量能观察", "复盘参考"],
  },
];

export const holdings: MockHolding[] = [
  {
    symbol: "sz002463",
    name: "沪电股份",
    cost: 68.2,
    price: 74.1,
    target: 77.3,
    riskLine: 64.5,
    plan: "回踩观察区且板块不转弱时继续跟踪，接近压力区时复核计划。",
    status: "watch",
  },
  {
    symbol: "sz000066",
    name: "中国长城",
    cost: 13.95,
    price: 13.4,
    target: 15.2,
    riskLine: 13.1,
    plan: "若跌破风险线，记录计划偏离并纳入复盘。",
    status: "risk",
  },
];

export const focusItems = [
  "沪电股份：AI PCB 分组最强，观察是否有效站稳前高。",
  "网宿科技：午后资金回流，观察量能是否持续。",
  "中国长城：冲高回落，复核昨日收盘价附近支撑。",
];
