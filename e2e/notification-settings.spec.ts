import { expect, test } from "@playwright/test";

test("separates notification channels and saves WeChat edits across tab switches", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/e2e/notification-settings-preview.html");
  await page.getByRole("navigation", { name: "设置分类" }).getByRole("button", { name: "通知", exact: true }).click();
  const system = page.getByRole("tab", { name: "系统通知" });
  const wechat = page.getByRole("tab", { name: "微信通知" });
  const systemPanel = page.getByRole("tabpanel", { name: "系统通知" });
  const wechatPanel = page.getByRole("tabpanel", { name: "微信通知" });
  await expect(system).toHaveAttribute("aria-selected", "true");
  await expect(systemPanel.getByText("已授权")).toBeVisible();
  await expect(systemPanel.getByRole("spinbutton", { name: /接近价阈值/ })).toHaveValue("1");
  await expect(wechatPanel).toBeHidden();

  await system.press("ArrowRight");
  await expect(wechat).toBeFocused();
  await expect(wechatPanel.getByText("等待会话", { exact: true })).toBeVisible();
  await expect(systemPanel).toBeHidden();
  const save = wechatPanel.getByRole("button", { name: "保存设置" });
  await expect(save).toBeDisabled();
  const eventAlerts = wechatPanel.getByRole("switch", { name: /启用微信事件提醒/ });
  await eventAlerts.check();
  await wechatPanel.getByText("提醒范围与频率", { exact: true }).click();
  await wechatPanel.getByLabel("提醒股票范围").selectOption("stocks");
  await wechatPanel.getByRole("checkbox", { name: "沪电股份" }).check();
  await system.click();
  await wechat.click();
  await expect(eventAlerts).toBeChecked();
  await expect(wechatPanel.getByRole("checkbox", { name: "沪电股份" })).toBeChecked();
  await expect(wechatPanel.getByText("有未保存的修改")).toBeVisible();

  await save.click();
  await expect(wechatPanel.getByText("微信通知配置已保存。")).toBeVisible();
  await expect(save).toBeDisabled();
  await eventAlerts.uncheck();
  await wechatPanel.getByRole("button", { name: "重新读取" }).click();
  await expect(eventAlerts).toBeChecked();
  await expect(save).toBeDisabled();
  expect(await page.locator(".notification-channels").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
