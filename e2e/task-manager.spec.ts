import { expect, test } from "@playwright/test";

test("manages custom schedules and reviews a DSH draft before saving", async ({ page }) => {
  await page.goto("/e2e/task-manager-preview.html");
  const dialog = page.getByRole("dialog", { name: "任务管理" });
  await expect(dialog.getByText("每个 A 股交易日 16:00 · 北京时间", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "暂停", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "恢复", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "恢复", exact: true }).click();
  await dialog.getByRole("button", { name: "编辑", exact: true }).click();
  await dialog.getByLabel("用自然语言描述任务").fill("每个交易日下午4点半整理沪电股份复盘");
  await dialog.getByRole("button", { name: "使用 DSH 生成计划草案" }).click();
  await expect(dialog.getByRole("status")).toContainText("请核对时间");
  await expect(dialog.getByLabel("执行时间（北京时间）")).toHaveValue("16:30");
  await expect(page.locator(".managed-task")).toHaveCount(1);
  await dialog.getByRole("button", { name: "保存计划", exact: true }).click();
  await expect(dialog.getByText("每个 A 股交易日 16:30 · 北京时间", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "删除计划", exact: true }).click();
  await expect(page.locator(".managed-task")).toHaveCount(1);
  await dialog.getByRole("button", { name: "确认删除计划（保留报告）" }).click();
  await expect(page.locator(".managed-task")).toHaveCount(0);
});
