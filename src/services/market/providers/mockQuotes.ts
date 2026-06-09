import type { MarketType } from "../../../types/domain";

export type MockQuoteSeed = {
  name: string;
  basePrice: number;
  previousClose: number;
  currency?: string;
};

export const mockQuoteSeeds: Record<string, MockQuoteSeed> = {
  "SZ:300750": { name: "宁德时代", basePrice: 203.4, previousClose: 199.05 },
  "SZ:002050": { name: "三花智控", basePrice: 44.57, previousClose: 43.55 },
  "SZ:002594": { name: "比亚迪", basePrice: 238.9, previousClose: 240.63 },
  "SZ:300274": { name: "阳光电源", basePrice: 88.62, previousClose: 87.6 },
  "SZ:300308": { name: "中际旭创", basePrice: 187.2, previousClose: 181.41 },
  "SZ:300502": { name: "新易盛", basePrice: 121.8, previousClose: 119.58 },
  "SH:601138": { name: "工业富联", basePrice: 26.42, previousClose: 26.73 },
  "SZ:000977": { name: "浪潮信息", basePrice: 41.85, previousClose: 41.45 },
  "SH:510300": { name: "沪深300ETF", basePrice: 3.782, previousClose: 3.8 },
  "SH:513100": { name: "纳指ETF", basePrice: 1.482, previousClose: 1.477 },
  "SH:588000": { name: "科创50ETF", basePrice: 0.924, previousClose: 0.913 },
  "SZ:159915": { name: "创业板ETF", basePrice: 1.832, previousClose: 1.847 },
  "HK:00700": { name: "腾讯控股", basePrice: 388.2, previousClose: 382.76, currency: "HKD" },
  "HK:01810": { name: "小米集团", basePrice: 18.74, previousClose: 18.86, currency: "HKD" },
  "HK:03690": { name: "美团", basePrice: 112.6, previousClose: 111.62, currency: "HKD" },
  "US:AAPL": { name: "Apple", basePrice: 192.4, previousClose: 191.43, currency: "USD" },
  "US:NVDA": { name: "NVIDIA", basePrice: 905.2, previousClose: 880.9, currency: "USD" },
  "US:MSFT": { name: "Microsoft", basePrice: 428.7, previousClose: 430.34, currency: "USD" },
  "FUTURES:AU0": { name: "黄金连续", basePrice: 949.5, previousClose: 951.42 }
};

export function quoteKey(market: MarketType, symbol: string): string {
  return `${market}:${symbol.toUpperCase()}`;
}
