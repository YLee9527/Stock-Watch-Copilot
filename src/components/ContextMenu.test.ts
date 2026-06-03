import { describe, expect, it } from "vitest";
import { createTranslator } from "../services/i18n/I18nService";
import { getFloatingWindowMenuLabel, getPlannedPriceMenuItem } from "./ContextMenu";

describe("ContextMenu", () => {
  it("shows set labels when planned prices are empty", () => {
    const t = createTranslator("zh-CN");
    const card = { plannedBuyPrice: null, plannedSellPrice: null };

    expect(getPlannedPriceMenuItem(card, "plannedBuyPrice", t)).toEqual({
      label: "设置计划买入价",
      className: ""
    });
  });

  it("shows planned prices with buy and sell classes", () => {
    const t = createTranslator("zh-CN");
    const card = { plannedBuyPrice: 44, plannedSellPrice: 52 };

    expect(getPlannedPriceMenuItem(card, "plannedBuyPrice", t)).toEqual({
      label: "计划买入价 44.00",
      className: "menu-item-buy"
    });
    expect(getPlannedPriceMenuItem(card, "plannedSellPrice", t)).toEqual({
      label: "计划卖出价 52.00",
      className: "menu-item-sell"
    });
  });

  it("uses screen floating labels instead of the legacy pinned label", () => {
    const t = createTranslator("zh-CN");

    expect(getFloatingWindowMenuLabel(false, t)).toBe("固定到屏幕最上层");
    expect(getFloatingWindowMenuLabel(true, t)).toBe("取消屏幕置顶");
  });
});
