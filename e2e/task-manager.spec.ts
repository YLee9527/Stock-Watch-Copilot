import { expect, test } from "@playwright/test";

test("manages custom schedules and reviews a cloud draft before saving", async ({ page }) => {
  await page.goto("/e2e/task-manager-preview.html");
  const dialog = page.getByRole("dialog", { name: "任务管理" });
  await expect(dialog.getByText("每个 A 股交易日 16:00 · 北京时间", { exact: true })).toBeVisible();
  const card = dialog.locator(".managed-task");
  const openMenu = () => card.click({ button: "right" });
  const enabled = card.getByText("已启用", { exact: true });
  await expect(enabled).toHaveClass(/managed-task-status enabled/);
  await expect(card.locator(".managed-task-heading")).toHaveCSS("align-items", "center");
  await expect(card).toContainText("股票 · 沪电股份 SZ 002463");
  await expect(card).toContainText("DeepSeek · deepseek-flash");
  await expect(card).toContainText("结果摘要");
  await openMenu();
  await dialog.getByRole("menuitem", { name: "暂停", exact: true }).click();
  await expect(card.getByText("已暂停", { exact: true })).toHaveClass(/managed-task-status paused/);
  await openMenu();
  await dialog.getByRole("menuitem", { name: "恢复", exact: true }).click();
  await card.getByRole("button", { name: "任务操作" }).click();
  await dialog.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await dialog.getByLabel("用自然语言描述任务").fill("每个交易日下午4点半整理沪电股份复盘");
  await dialog.getByRole("button", { name: "生成计划草案" }).click();
  await expect(dialog.getByRole("status")).toContainText("云端已生成草案，请核对时间");
  await expect(dialog.getByLabel("执行时间（北京时间）")).toHaveValue("16:30");
  await expect(page.locator(".managed-task")).toHaveCount(1);
  await dialog.getByRole("button", { name: "保存计划", exact: true }).click();
  await expect(dialog.getByText("每个 A 股交易日 16:30 · 北京时间", { exact: true })).toBeVisible();
  await openMenu();
  await dialog.getByRole("menuitem", { name: "立即执行" }).click();
  await expect(card.getByText("排队中", { exact: true })).toBeVisible();
  await openMenu();
  await dialog.getByRole("menuitem", { name: "删除计划", exact: true }).click();
  await expect(page.locator(".managed-task")).toHaveCount(1);
  await dialog.getByRole("button", { name: "确认删除计划（保留报告）" }).click();
  await expect(page.locator(".managed-task")).toHaveCount(0);
});

test("identifies a local draft without saving a schedule", async ({ page }) => {
  await page.goto("/e2e/task-manager-preview.html?local");
  const dialog = page.getByRole("dialog", { name: "任务管理" });
  await dialog.locator(".managed-task").getByRole("button", { name: "任务操作" }).click();
  await dialog.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await dialog.getByLabel("用自然语言描述任务").fill("每个交易日下午4点半整理沪电股份复盘");
  await dialog.getByRole("button", { name: "生成计划草案" }).click();
  await expect(dialog.getByRole("status")).toContainText("本机已生成草案");
  await expect(dialog.getByLabel("执行时间（北京时间）")).toHaveValue("16:30");
  await expect(dialog.locator(".managed-task")).toContainText("16:00");
});
