import { expect, test } from "@playwright/test";

test("compares a validated backup and only restores after confirmation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/e2e/storage-settings-preview.html");
  const overview = page.getByRole("region", { name: "本机数据概览" });
  await expect(overview.getByText("4 MiB")).toBeVisible();
  await expect(overview.getByText("12", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "选择备份文件" }).click();
  await expect(page.getByText("user-backup.json")).toBeVisible();
  await expect(page.getByText(/格式 v7.*应用版本 1.0.0/)).toBeVisible();
  const compare = page.getByRole("table", { name: "恢复数据对比" });
  await expect(compare.getByRole("row", { name: /股票卡片/ }).getByRole("cell")).toHaveText(["12", "5"]);
  expect(await page.evaluate(() => Reflect.get(window, "importPaths"))).toEqual([]);

  await page.getByRole("button", { name: "继续恢复" }).click();
  const confirm = page.getByRole("alertdialog", { name: "替换当前数据？" });
  await confirm.getByRole("button", { name: "取消" }).click();
  await expect(compare).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "importPaths"))).toEqual([]);
  await page.getByRole("button", { name: "继续恢复" }).click();
  await confirm.getByRole("button", { name: "替换并导入" }).click();

  await expect(compare).toBeHidden();
  await expect(page.getByText("/local/backups/recovery.json")).toBeVisible();
  await expect(overview.locator(".storage-metrics > div").filter({ hasText: "股票卡片" }).locator("dd")).toHaveText("5");
  expect(await page.evaluate(() => Reflect.get(window, "importPaths"))).toEqual([["/mock/user-backup.json", "known-fingerprint"]]);
  expect(await page.locator(".storage-settings").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("keeps backup validation errors visible and requires reinspection when the file changes", async ({ page }) => {
  await page.goto("/e2e/storage-settings-preview.html?lang=en");
  const choose = page.getByRole("button", { name: "Choose backup file" });
  await page.evaluate(() => Reflect.set(window, "rejectInspection", true));
  await choose.click();
  await expect(page.getByRole("alert")).toHaveText("backup JSON is invalid");
  await expect(page.getByRole("table")).toHaveCount(0);

  await page.evaluate(() => {
    Reflect.set(window, "rejectInspection", false);
    Reflect.set(window, "replaceAfterInspection", true);
  });
  await choose.click();
  await page.getByRole("button", { name: "Continue to restore" }).click();
  await page.getByRole("button", { name: "Replace and import" }).click();
  await expect(page.getByRole("alert")).toHaveText(/backup changed after preview/);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByText("Latest local recovery backup")).toHaveCount(0);

  await page.getByRole("button", { name: "Export full backup" }).click();
  await expect(page.getByRole("status")).toHaveText("Full backup exported.");
  await expect(page.getByText("/mock/user-backup.json", { exact: true })).toBeVisible();
});
