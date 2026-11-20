import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ContextMenu } from "./ContextMenu";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../services/i18n/I18nService";
import { getFloatingWindowMenuLabel } from "./ContextMenu";

describe("ContextMenu", () => {
  it("unifies reminder entry and retains deletion as the last destructive item", () => {
    const html = renderToStaticMarkup(createElement(ContextMenu, {
      state: { cardId: "one", x: 0, y: 0 },
      card: { id: "one", laneId: "lane", name: "测试", market: "SH", symbol: "600000", plannedBuyPrice: 10, plannedSellPrice: 12, sortOrder: 0, createdAt: "", updatedAt: "" },
      fixedToScreen: false, onSetAlerts: () => {}, onOpenTrading: () => {}, onToggleFloatingWindow: () => {}, onDetails: () => {}, onStockPage: () => {}, onDelete: () => {},
    }));
    expect(html).toContain("设置提醒");
    expect(html).not.toContain("设置计划买入价");
    expect(html).not.toContain("计划卖出价");
    expect(html).toContain(">信息汇总</button>");
    expect(html).not.toContain(">图表与分析</button>");
    expect(html.slice(html.lastIndexOf("<button"))).toContain('class="menu-item destructive"');
  });
  it("uses screen floating labels instead of the legacy pinned label", () => {
    const t = createTranslator("zh-CN");

    expect(getFloatingWindowMenuLabel(false, t)).toBe("置顶窗口");
    expect(getFloatingWindowMenuLabel(true, t)).toBe("取消置顶窗口");
  });
});
