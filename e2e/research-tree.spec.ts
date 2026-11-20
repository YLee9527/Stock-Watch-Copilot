import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"]) {
  test(`uses one row background, blue selection and separated items in ${theme}`, async ({ page }, testInfo) => {
    await page.goto(`/e2e/research-tree-preview.html?theme=${theme}`);
    const stock = page.getByRole("region", { name: "沪电股份", exact: true });
    const rows = stock.locator(".task-tree-row");
    const selected = rows.nth(0), hovered = rows.nth(1);
    await selected.locator(".task-tree-select").click();
    const selectedBackground = await selected.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(selectedBackground).toContain("0.18");
    await hovered.locator(".task-tree-select").hover();
    const hoverBackground = await hovered.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(hoverBackground).not.toBe(selectedBackground);
    const more = hovered.locator(".task-tree-more");
    await expect(more).toHaveCSS("opacity", "1");
    await more.hover();
    await expect(hovered).toHaveCSS("background-color", hoverBackground);
    for (const control of [hovered.locator(".task-tree-select"), more]) await expect(control).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(more.locator("svg circle")).toHaveCount(3);
    const firstBounds = await selected.boundingBox(), secondBounds = await hovered.boundingBox();
    expect(secondBounds!.y - firstBounds!.y - firstBounds!.height).toBeGreaterThanOrEqual(6);
    await page.screenshot({ path: testInfo.outputPath(`research-hover-${theme}.png`) });
    await selected.hover();
    await expect(selected).toHaveCSS("background-color", selectedBackground);

    await page.goto(`/e2e/task-manager-preview.html?multiple=1&theme=${theme}`);
    const managerRows = page.locator(".managed-task");
    await expect(managerRows).toHaveCount(2);
    await managerRows.nth(1).hover();
    await expect(page.locator(".task-tree-more")).toHaveCount(0);
    await expect(managerRows.nth(1)).toContainText("栏目 · 半导体");
    await expect(managerRows.nth(1)).toContainText("不调用模型");
    await page.screenshot({ path: testInfo.outputPath(`manager-hover-${theme}.png`) });
  });
}

test("groups research by stock/lane and persists pin, rename, archive and restore", async ({ page }, testInfo) => {
  await page.goto("/e2e/research-tree-preview.html");
  const stock = page.getByRole("region", { name: "沪电股份", exact: true });
  const chips = page.getByRole("region", { name: "半导体", exact: true });
  await expect(stock.locator(".task-tree-row")).toHaveCount(2);
  await expect(chips.locator(".task-tree-row")).toHaveCount(2);
  await stock.getByRole("button", { name: "沪电股份 SZ 002463 2" }).click();
  await expect(stock.locator(".task-tree-row")).toHaveCount(0);
  await page.reload();
  await expect(stock.locator(".task-tree-row")).toHaveCount(0);
  await page.getByRole("searchbox").fill("跟踪公告风险");
  await expect(stock.locator(".task-tree-row")).toHaveCount(1);
  await page.getByRole("searchbox").clear();
  await stock.getByRole("button", { name: "沪电股份 SZ 002463 2" }).click();
  const more = stock.getByRole("button", { name: "任务操作: 跟踪公告风险", exact: true });
  await more.focus();
  await expect(more).toHaveCSS("opacity", "1");
  await more.click();
  await page.screenshot({ path: testInfo.outputPath("research-tree-light.png") });
  await stock.getByRole("button", { name: "置顶", exact: true }).click();
  await expect(stock.locator(".task-tree-select").first()).toHaveText("跟踪公告风险");
  await more.click();
  await stock.getByRole("button", { name: "重命名", exact: true }).click();
  await stock.getByRole("textbox", { name: "任务名称" }).fill("公告跟踪");
  await stock.getByRole("button", { name: "保存", exact: true }).click();
  await stock.getByRole("button", { name: "公告跟踪", exact: true }).click();
  await expect(page.getByRole("heading", { name: "公告跟踪", exact: true })).toBeVisible();
  await page.reload();
  await expect(stock.locator(".task-tree-select").first()).toHaveText("公告跟踪");
  await stock.getByRole("button", { name: "任务操作: 公告跟踪" }).click();
  await stock.getByRole("button", { name: "归档", exact: true }).click();
  await expect(stock.locator(".task-tree-row")).toHaveCount(1);
  await page.getByRole("button", { name: "已归档 1" }).click();
  await expect(stock.locator(".task-tree-select")).toHaveText("公告跟踪");
  await expect(page.getByText("归档仅整理列表，定时计划仍按原设置执行。")).toBeVisible();
  await stock.getByRole("button", { name: "任务操作: 公告跟踪" }).click();
  await stock.getByRole("button", { name: "恢复到列表" }).click();
  await page.getByRole("button", { name: "未归档", exact: true }).click();
  await expect(stock.locator(".task-tree-row")).toHaveCount(2);
});

test("supports keyboard menus and readable grouped navigation in dark split view", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 800, height: 750 });
  await page.goto("/e2e/research-tree-preview.html?theme=dark&mode=split&lang=en");
  const nav = page.getByRole("navigation", { name: "Research tasks" });
  await expect(nav.locator(".task-tree-group")).toHaveCount(4);
  await page.screenshot({ path: testInfo.outputPath("research-tree-dark-split.png") });
  const more = nav.getByRole("button", { name: "Task actions: 分析季度业绩" });
  await more.focus(); await more.press("Enter");
  await expect(nav.getByRole("button", { name: "Pin", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(nav.getByRole("button", { name: "Rename", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(nav.locator(".task-tree-menu")).toHaveCount(0);
  const bounds = await nav.boundingBox();
  expect(bounds?.height).toBeLessThanOrEqual(240);
  expect(await nav.locator(".task-tree-select").first().evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(800);
});

test("opens the conversation outline and follows the current research entry", async ({ page }) => {
  await page.goto("/e2e/research-tree-preview.html?outline=1");
  const taskNav = page.getByRole("navigation", { name: "研究任务" });
  await taskNav.getByRole("button", { name: "分析季度业绩", exact: true }).click();
  const outline = page.getByRole("navigation", { name: "对话索引" });
  const first = outline.getByRole("button", { name: "分析季度业绩" });
  const second = outline.getByRole("button", { name: "复核现金流" });
  const last = outline.getByRole("button", { name: "整理风险结论" });
  await expect(first).toHaveAttribute("aria-current", "location");
  await expect(second.locator("span").first()).toBeHidden();
  const currentColor = await first.evaluate(element => getComputedStyle(element).color);
  await expect(second).not.toHaveCSS("color", currentColor);
  await second.hover();
  await expect(second.locator("span").first()).toBeVisible();
  await expect(second).toHaveCSS("color", currentColor);
  await second.click();
  await expect(second).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "复核现金流" })).toBeInViewport();

  const content = page.locator(".research-scroll");
  await content.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(last).toHaveAttribute("aria-current", "location");
  await taskNav.getByRole("searchbox").hover();
  await expect(second.locator("span").first()).toBeHidden();
  await last.focus();
  await last.press("Shift+Tab");
  await expect(second).toBeFocused();
  await expect(second.locator("span").first()).toBeVisible();
  await second.press("Enter");
  await expect(second).toHaveAttribute("aria-current", "location");

  await taskNav.getByRole("button", { name: "栏目每日复盘", exact: true }).click();
  await expect(outline.getByRole("button")).toHaveText(["栏目快照", "栏目跟踪"]);
  await expect(outline.getByRole("button", { name: "栏目快照" })).toHaveAttribute("aria-current", "location");
});
