import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WeixinNotificationForm } from "./WeixinNotificationSettings";
import type { WeixinNotificationSettings } from "../services/notifications/WeixinNotifications";
const value: WeixinNotificationSettings = { enabled: false, allowPlanPrices: false, nearBuy: true, nearSell: true, buyReached: false, sellReached: false, technical: false, threshold: 0.01, cooldownMinutes: 30, scope: "all", laneId: null, stockIds: [], includeChange: true, includeDistance: true, includeTime: true, includeSource: true, startTime: "00:00", endTime: "23:59", dailyLimit: 30, eventTtlSeconds: 120, defaultTaskSuccess: false, defaultTaskFailure: false, defaultTaskContent: "summary" };
describe("WeChat notification settings ownership", () => {
  it("keeps technical subscription and task-owned delivery in their respective places", () => {
    const html = renderToStaticMarkup(<WeixinNotificationForm value={value} language="zh-CN" lanes={[]} stocks={[]} busy={false} onChange={() => {}} />);
    expect(html).toContain("具体技术条件在股票详情中订阅"); expect(html).toContain("已有任务的配置不会随默认值改变");
    expect(html).toContain("计划买卖价"); expect(html).toContain("不发送持仓、成本和交易记录");
  });
});
