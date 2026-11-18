import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ResearchWorkspace } from "./ResearchWorkspace";
import type { StockCard, StockLane } from "../../types/domain";

it("offers individual A-shares and populated lanes as research targets", () => {
  const lane = (id: string, name: string): StockLane => ({ id, name, sortOrder: 0, createdAt: "", updatedAt: "" });
  const card: StockCard = {
    id: "card", laneId: "chips", market: "SZ", symbol: "002463", name: "沪电股份",
    plannedBuyPrice: null, plannedSellPrice: null, sortOrder: 0, createdAt: "", updatedAt: "",
  };
  const html = renderToStaticMarkup(<ResearchWorkspace
    cards={[card]} lanes={[lane("chips", "半导体"), lane("empty", "空栏目")]} quotes={new Map()}
    language="zh-CN" mode="agent" onMode={() => {}} target={null} onManageTasks={() => {}}
  />);
  expect(html).toContain('label="单只股票"');
  expect(html).toContain('value="CN:SZ:002463"');
  expect(html).toContain('label="看板栏目"');
  expect(html).toContain('value="LANE:chips">半导体');
  expect(html).toContain('value="LANE:empty" disabled="">空栏目 · 无 A 股');
});
