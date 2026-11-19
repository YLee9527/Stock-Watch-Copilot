import { expect, test } from "@playwright/test";
async function openSettings(page: import("@playwright/test").Page) {
  await page.locator(".stock-card").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "设置提醒", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "设置计划买入价", exact: true })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "设置提醒", exact: true }).click();
  return page.getByRole("dialog", { name: "设置提醒", exact: true });
}
for (const theme of ["light", "dark"]) test(`configures both price and technical alerts and shows tooltip icons in ${theme}`, async ({ page }, testInfo) => {
  await page.goto(`/e2e/alert-settings-preview.html?theme=${theme}`);
  let dialog = await openSettings(page);
  await dialog.getByLabel("计划价格", { exact: true }).fill("10");
  await dialog.getByLabel("计划买入股数", { exact: true }).fill("100");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".card-alert-icon.buy")).toHaveAttribute("title", /10.00.*100 股/);
  await dialog.getByRole("button", { name: "卖出提醒", exact: true }).click();
  await expect(dialog.getByLabel("计划卖出股数", { exact: true })).toHaveValue("100");
  await dialog.getByLabel("计划价格", { exact: true }).fill("12");
  await dialog.getByLabel("计划卖出股数", { exact: true }).fill("101");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("不能超过当前持仓");
  await dialog.getByLabel("计划卖出股数", { exact: true }).fill("50");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".card-alert-icon.sell")).toHaveAttribute("title", /12.00.*50 股/);
  await page.screenshot({ path: testInfo.outputPath(`price-alert-${theme}.png`) });
  await dialog.getByRole("button", { name: "技术提醒", exact: true }).click();
  await dialog.getByRole("combobox", { name: "技术周期", exact: true }).click();
  await page.getByRole("option", { name: "日线", exact: true }).click();
  await dialog.getByRole("button", { name: "+ 成交量放大", exact: true }).click();
  await expect(dialog.locator(".technical-subscription-row")).toHaveCount(1);
  await expect(page.locator(".card-alert-icon.technical")).toHaveAttribute("title", /日线.*量比.*1.5/);
  await page.screenshot({ path: testInfo.outputPath(`technical-alert-${theme}.png`) });
  await dialog.getByRole("button", { name: "暂停", exact: true }).click();
  await expect(page.locator(".card-alert-icon.technical")).toHaveCount(0);
  await dialog.getByRole("button", { name: "启用", exact: true }).click();
  await expect(page.locator(".card-alert-icon.technical")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".card-alert-icon")).toHaveCount(3);
  dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "撤销买入计划" }).click();
  await expect(page.locator(".card-alert-icon.buy")).toHaveCount(0);
  await dialog.getByRole("button", { name: "技术提醒", exact: true }).click();
  await dialog.getByRole("combobox", { name: "技术周期", exact: true }).click();
  await page.getByRole("option", { name: "日线", exact: true }).click();
  await dialog.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page.locator(".card-alert-icon.technical")).toHaveCount(0);
});

test("allows managing saved alerts when chart and position data fail", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fixture-subscriptions", JSON.stringify([{
    id: "saved", stockCardId: "alert-card", enabled: true, currentRevisionId: "saved-revision", evaluationStatus: "ready", matchState: "armed",
    currentRevision: { id: "saved-revision", revisionNumber: 1, interval: "5m", condition: { kind: "volume_expansion", minimumVolumeRatio: 1.5 }, technicalRulesVersion: "technical-rules-v1", alertEvaluatorContractVersion: "technical-alert-contract-v1" },
  }])));
  await page.goto("/e2e/alert-settings-preview.html?no-chart=1&no-position=1");
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "卖出提醒", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("持仓读取失败");
  await expect(dialog.getByRole("button", { name: "重新读取持仓" })).toBeVisible();
  await dialog.getByRole("button", { name: "技术提醒", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("行情读取失败");
  await expect(dialog.getByRole("button", { name: "+ 成交量放大", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "+ 均线交叉", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "暂停", exact: true }).click();
  await expect(page.locator(".card-alert-icon.technical")).toHaveCount(0);
  await dialog.getByRole("button", { name: "删除", exact: true }).click();
  await expect(dialog.locator(".technical-subscription-row")).toHaveCount(0);
});

test("keeps English technical settings inside a narrow dialog", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto("/e2e/alert-settings-preview.html?en=1");
  await page.locator(".stock-card").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set alerts", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Set alerts", exact: true });
  await dialog.getByRole("button", { name: "Technical alerts", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "+ Volume expansion", exact: true })).toBeEnabled();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("narrow-technical-alerts.png") });
});


test("opens unified alert settings from the main watchboard", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("stock-watch-launch-entered", "true");
    localStorage.setItem("stock-watch-copilot-pro-ui-preferences-v1", JSON.stringify({ onboardingVersion: 1, language: "zh-CN" }));
  });
  await page.goto("/");
  const card = page.locator(".stock-card").first();
  await expect(card).toBeVisible();
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "设置提醒", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "设置提醒", exact: true });
  await expect(dialog.getByRole("button", { name: "技术提醒", exact: true })).toBeVisible();
  await dialog.getByLabel("计划价格", { exact: true }).fill("11.5");
  await dialog.getByLabel("计划买入股数", { exact: true }).fill("100");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("提醒已保存。");
  await page.keyboard.press("Escape");
  await expect(card.locator(".card-alert-icon.buy")).toHaveAttribute("title", /11.50.*100 股/);
});
