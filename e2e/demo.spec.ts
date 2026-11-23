import { expect, test } from "@playwright/test";

test("opens the watchlist demo without external requests", async ({ page, baseURL }) => {
  const externalRequests: string[] = [];
  await page.route("**/*", route => {
    const url = route.request().url();
    if (new URL(url).origin === new URL(baseURL!).origin) return route.continue();
    externalRequests.push(url);
    return route.abort();
  });
  await page.goto("/prototypes/ui/index.html");
  await expect(page.getByText("Guanyan Desk · 离线演示")).toBeVisible();
  await expect(page.getByText("示例数据 · 非实时")).toBeVisible();
  await expect(page.locator(".stock-card").first()).toBeVisible();

  const laneName = "<b>演示分组</b>";
  await page.getByRole("button", { name: "+ 新增卡片栏" }).click();
  await page.locator("#laneNameInput").fill(laneName);
  await page.locator("#confirmLane").click();
  const lane = page.locator(".lane").filter({ hasText: laneName });
  await expect(lane.locator(".lane-name")).toHaveText(laneName);
  await lane.getByRole("button", { name: "+ 新增股票" }).click();
  await page.locator("#confirmAdd").click();
  await expect(lane.getByText("演示数据", { exact: true })).toBeVisible();
  expect(externalRequests).toEqual([]);
});
