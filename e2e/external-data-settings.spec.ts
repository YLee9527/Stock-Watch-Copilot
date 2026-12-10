import { expect, test } from "@playwright/test";

test("requires LAN opt-in and keeps server state distinct from producer state", async ({ page }) => {
  await page.goto("/e2e/external-data-settings-preview.html");
  await expect(page.getByLabel("启用服务")).not.toBeChecked();
  await expect(page.getByLabel("监听 IP")).toHaveValue("127.0.0.1");
  await expect(page.getByRole("button", { name: "应用" })).toBeDisabled();
  await page.getByLabel("监听 IP").fill("192.168.1.5");
  await page.getByLabel("启用服务").check();
  await page.getByRole("button", { name: "应用" }).click();
  await expect(page.getByRole("form", { name: "监听配置" }).getByRole("alert")).toContainText("允许的本机 IP");
  await page.getByText("高级选项").click();
  await expect(page.getByText(/局域网使用明文 HTTP/)).toBeVisible();
  await page.getByLabel("允许绑定局域网 IP").check();
  await page.getByRole("button", { name: "应用" }).click();
  await expect(page.getByText("http://192.168.1.5:17680")).toBeVisible();
  await expect(page.getByText("离线", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "测试连接" }).click();
  await expect(page.getByRole("region", { name: "运行状态" }).getByRole("status")).toHaveText("本机连接成功。");
});

test("grants selected scopes and exports only the requested kit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/e2e/external-data-settings-preview.html");
  await expect(page.getByText("暂无访问令牌")).toBeVisible();
  await page.getByRole("button", { name: "新建令牌" }).click();
  await page.getByLabel("令牌名称").fill("Gateway");
  await page.getByLabel("看板与置顶").check();
  await expect(page.getByLabel(/AI 报告正文/)).not.toBeChecked();
  expect(await page.locator(".external-data-settings").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.getByRole("button", { name: "保存令牌" }).click();
  await expect(page.getByText("synthetic-token")).toBeVisible();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.getByText("synthetic-token")).toHaveCount(0);
  await page.getByRole("button", { name: "查看 API 文档" }).click();
  await expect(page.getByText("Synthetic API guide")).toBeVisible();
  await page.getByRole("button", { name: "导出 ZIP" }).click();
  await expect(page.getByRole("region", { name: "AI 接入开发包" }).getByRole("status")).toHaveText("接入包已导出。");
  expect(await page.evaluate(() => Reflect.get(window, "externalDataExports"))).toEqual(["/mock/guanyan-external-data-kit-v1.zip"]);
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await page.getByRole("button", { name: "确认", exact: true }).click();
  await expect(page.getByText("Gateway")).toHaveCount(0);
});
