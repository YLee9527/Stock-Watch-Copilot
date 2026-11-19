import { expect, test } from "@playwright/test";
async function openSettings(page: import("@playwright/test").Page) {
  await page.locator(".stock-card").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "设置提醒", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "设置计划买入价", exact: true })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "设置提醒", exact: true }).click();
  return page.getByRole("dialog", { name: "设置提醒", exact: true });
}
async function editCondition(page: import("@playwright/test").Page, dialog: import("@playwright/test").Locator, name = "成交量放大") {
  if (!await dialog.locator(".technical-condition-editor").isVisible()) await dialog.getByRole("button", { name: /添加条件|Add condition/ }).click();
  await dialog.getByRole("combobox", { name: /提醒条件|Alert condition/, exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
}
test("explains all six conditions and updates the guide for selected parameters", async ({ page }, testInfo) => {
  await page.goto("/e2e/alert-settings-preview.html");
  const dialog = await openSettings(page);
  await dialog.getByRole("tab", { name: "技术提醒", exact: true }).click();
  await editCondition(page, dialog);
  const help = dialog.locator(".technical-condition-help");
  await expect(help).not.toHaveAttribute("open");
  await help.locator("summary").click();
  for (const [name, expected] of [
    ["放量突破压力", "本根收盘价严格高于上沿"],
    ["支撑企稳", "每根收盘都不低于支撑下沿"],
    ["放量跌破支撑", "本根收盘价严格低于下沿"],
    ["成交量放大", "包含本根"],
    ["MACD 交叉", "DIF = 收盘价 EMA12 − EMA26"],
    ["均线交叉", "最近 N 根收盘价相加后除以 N"],
  ]) {
    await editCondition(page, dialog, name);
    await expect(help).toHaveAttribute("open", "");
    await expect(help).toContainText(expected);
    await expect(help).toContainText(`${name} · 含义`);
  }
  await dialog.getByRole("combobox", { name: "短期均线", exact: true }).click();
  await page.getByRole("option", { name: "MA20", exact: true }).click();
  await expect(help).toContainText("当前 MA20 / MA60");
  await expect(help).toContainText("至少需要 61 根");
  await editCondition(page, dialog, "MACD 交叉");
  await dialog.getByRole("combobox", { name: "MACD 交叉方向", exact: true }).click();
  await page.getByRole("option", { name: "金叉", exact: true }).click();
  await expect(help).toContainText("金叉 · 只提醒从下方向上穿越");
  await expect(help).toContainText("不是通知频率");
  await help.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("technical-condition-guide.png") });
});
test("keeps saved strategies visible without scrolling past the condition editor", async ({ page }, testInfo) => {
  await page.goto("/e2e/alert-settings-preview.html");
  const dialog = await openSettings(page);
  await dialog.getByRole("tab", { name: "技术提醒", exact: true }).click();
  for (const name of ["成交量放大", "MACD 交叉"]) {
    await editCondition(page, dialog, name);
    await dialog.getByRole("button", { name: `+ ${name}`, exact: true }).click();
    await expect(dialog.locator(".technical-condition-editor")).toHaveCount(0);
  }
  const rows = dialog.locator(".technical-subscription-row");
  await expect(rows).toHaveCount(2);
  const bounds = await dialog.locator(".alert-settings-body").boundingBox();
  for (const row of await rows.all()) {
    const box = await row.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(bounds!.y);
    expect(box!.y + box!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height);
  }
  expect(await dialog.locator(".alert-settings-body").evaluate(el => el.scrollTop)).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("compact-multiple-strategies.png") });
});
test("switches tabs with the keyboard and keeps MACD and MA directions independent", async ({ page }, testInfo) => {
  await page.goto("/e2e/alert-settings-preview.html");
  const dialog = await openSettings(page);
  const tabs = dialog.getByRole("tab");
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tabs.nth(2)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs.nth(0)).toBeFocused();
  await tabs.nth(2).click();
  await editCondition(page, dialog, "MACD 交叉");
  await dialog.getByRole("combobox", { name: "MACD 交叉方向", exact: true }).click();
  await page.getByRole("option", { name: "金叉", exact: true }).click();
  await editCondition(page, dialog, "均线交叉");
  const fast = dialog.getByRole("combobox", { name: "短期均线", exact: true });
  await fast.click();
  await page.getByRole("option", { name: "MA20", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "长期均线", exact: true })).toHaveText("MA60");

  await expect(dialog.getByRole("combobox", { name: "均线交叉方向", exact: true })).toHaveText("双向");
  await dialog.getByRole("button", { name: "+ 均线交叉", exact: true }).click();
  await expect(dialog.locator(".technical-subscription-row")).toHaveCount(1);
  await expect(page.locator(".card-alert-icon.technical")).toHaveAttribute("title", /MA20 × MA60 · 双向交叉/);
  await dialog.locator(".technical-subscription-row").scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("technical-ma-and-saved-alerts.png") });
});
for (const theme of ["light", "dark"]) test(`configures both price and technical alerts and shows tooltip icons in ${theme}`, async ({ page }, testInfo) => {
  await page.goto(`/e2e/alert-settings-preview.html?theme=${theme}`);
  let dialog = await openSettings(page);
  await dialog.getByLabel("计划价格", { exact: true }).fill("10");
  await dialog.getByLabel("计划买入股数", { exact: true }).fill("100");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".card-alert-icon.buy")).toHaveAttribute("title", /10.00.*100 股/);
  await dialog.getByRole("tab", { name: "卖出提醒", exact: true }).click();
  await expect(dialog.getByLabel("计划卖出股数", { exact: true })).toHaveValue("100");
  await dialog.getByLabel("计划价格", { exact: true }).fill("12");
  await dialog.getByLabel("计划卖出股数", { exact: true }).fill("101");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("不能超过当前持仓");
  await dialog.getByLabel("计划卖出股数", { exact: true }).fill("50");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".card-alert-icon.sell")).toHaveAttribute("title", /12.00.*50 股/);
  await page.screenshot({ path: testInfo.outputPath(`price-alert-${theme}.png`) });
  await dialog.getByRole("tab", { name: "技术提醒", exact: true }).click();
  await dialog.getByRole("combobox", { name: "技术周期", exact: true }).click();
  await page.getByRole("option", { name: "日线", exact: true }).click();
  await editCondition(page, dialog);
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
  await dialog.getByRole("tab", { name: "技术提醒", exact: true }).click();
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
  await dialog.getByRole("tab", { name: "卖出提醒", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("持仓读取失败");
  await expect(dialog.getByRole("button", { name: "重新读取持仓" })).toBeVisible();
  await dialog.getByRole("tab", { name: "技术提醒", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("行情读取失败");
  await editCondition(page, dialog);
  await expect(dialog.getByRole("button", { name: "+ 成交量放大", exact: true })).toBeDisabled();
  await editCondition(page, dialog, "均线交叉");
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
  await dialog.getByRole("tab", { name: "Technical alerts", exact: true }).click();
  await editCondition(page, dialog, "Volume expansion");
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
  await expect(dialog.getByRole("tab", { name: "技术提醒", exact: true })).toBeVisible();
  await dialog.getByLabel("计划价格", { exact: true }).fill("11.5");
  await dialog.getByLabel("计划买入股数", { exact: true }).fill("100");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("提醒已保存。");
  await page.keyboard.press("Escape");
  await expect(card.locator(".card-alert-icon.buy")).toHaveAttribute("title", /11.50.*100 股/);
});
