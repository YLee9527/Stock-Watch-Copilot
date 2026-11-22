import { expect, test } from "@playwright/test";

test("manages custom schedules and reviews a cloud draft before saving", async ({ page }) => {
  await page.goto("/e2e/task-manager-preview.html");
  const manager = page.getByRole("region", { name: "任务管理" });
  await expect(manager.getByText("每个 A 股交易日 16:00 · 北京时间", { exact: true })).toBeVisible();
  const card = manager.locator(".managed-task");
  const openMenu = () => card.click({ button: "right" });
  const enabled = card.getByText("已启用", { exact: true });
  await expect(enabled).toHaveClass(/managed-task-status enabled/);
  await expect(card.locator(".managed-task-heading")).toHaveCSS("align-items", "center");
  await expect(card).toContainText("股票 · 沪电股份 SZ 002463");
  await expect(card).toContainText("DeepSeek · deepseek-flash");
  await expect(card).toContainText("结果摘要");
  await openMenu();
  await manager.getByRole("menuitem", { name: "暂停", exact: true }).click();
  await expect(card.getByText("已暂停", { exact: true })).toHaveClass(/managed-task-status paused/);
  await openMenu();
  await manager.getByRole("menuitem", { name: "恢复", exact: true }).click();
  await card.getByRole("button", { name: "任务操作" }).click();
  await manager.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await manager.getByLabel("用自然语言描述任务").fill("每个交易日下午4点半整理沪电股份复盘");
  await manager.getByRole("button", { name: "生成计划草案" }).click();
  await expect(manager.getByRole("status")).toContainText("云端已生成草案，请核对时间");
  await expect(manager.getByLabel("执行时间（北京时间）")).toHaveValue("16:30");
  await expect(page.locator(".managed-task")).toHaveCount(1);
  await manager.getByRole("button", { name: "保存计划", exact: true }).click();
  await expect(manager.getByText("每个 A 股交易日 16:30 · 北京时间", { exact: true })).toBeVisible();
  await openMenu();
  await manager.getByRole("menuitem", { name: "立即执行" }).click();
  await expect(card.getByText("排队中", { exact: true })).toBeVisible();
  await openMenu();
  await manager.getByRole("menuitem", { name: "删除计划", exact: true }).click();
  await expect(page.locator(".managed-task")).toHaveCount(1);
  await manager.getByRole("button", { name: "确认删除计划（保留报告）" }).click();
  await expect(page.locator(".managed-task")).toHaveCount(0);
});

for (const source of ["cloud", "local"]) {
test(`shows a ${source} Sunday draft and WeChat delivery without saving a schedule`, async ({ page }) => {
  await page.goto(`/e2e/task-manager-preview.html?${source}`);
  const manager = page.getByRole("region", { name: "任务管理" });
  await manager.locator(".managed-task").getByRole("button", { name: "任务操作" }).click();
  await manager.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await manager.getByLabel("用自然语言描述任务").fill("每周日 22:00 研判沪电股份下周走势，完成后发微信摘要。\n\n正文覆盖下周一至周五，列出支撑和风险。");
  await manager.getByRole("button", { name: "生成计划草案" }).click();
  await expect(manager.getByRole("status")).toContainText(source === "local" ? "内置模型已生成草案" : "云端已生成草案");
  await expect(manager.getByLabel("执行时间（北京时间）")).toHaveValue("22:00");
  const weekdays = manager.getByRole("group", { name: "执行星期" });
  await expect(weekdays.getByRole("checkbox", { name: "日", exact: true })).toBeChecked();
  await expect(weekdays.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(manager.getByRole("checkbox", { name: "完成后发送结果" })).toBeChecked();
  await expect(manager.getByRole("group", { name: "发送结果到微信" })).toContainText("结果摘要");
  await expect(manager.getByLabel("任务要求（自由描述）")).toHaveValue(/正文覆盖下周一至周五，列出支撑和风险。/);
  await expect(manager.locator(".managed-task")).toContainText("16:00");
});
}


test("opens task management in the main content and returns to the Agent workspace", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("stock-watch-launch-entered", "true");
    localStorage.setItem("stock-watch-copilot-pro-ui-preferences-v1", JSON.stringify({
      onboardingVersion: 1, language: "zh-CN",
    }));
  });
  await page.goto("/");
  const agent = page.getByRole("button", { name: "Agent 工作台", exact: true });
  await agent.click();
  const entry = page.getByRole("button", { name: "任务管理", exact: true });
  await entry.click();
  const manager = page.getByRole("region", { name: "任务管理" });
  await expect(manager).toBeVisible();
  await expect(page.locator(".app-window > .task-manager")).toBeVisible();
  await expect(page.locator(".app-window > .statusbar")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".research-workspace")).toBeHidden();
  await expect(agent).toBeVisible();
  await manager.getByRole("button", { name: "返回原工作区" }).click();
  await expect(manager).toHaveCount(0);
  await expect(agent).toHaveAttribute("aria-pressed", "true");
  await expect(entry).toBeFocused();
});
