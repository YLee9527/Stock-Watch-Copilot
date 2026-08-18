import { expect, test } from "@playwright/test";

test("opens the stock detail React flow from the card context menu", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".stock-card").first();
  await expect(card).toBeVisible();
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: /查看详情|View details/ }).click();
  await expect(page.locator(".detail-dialog")).toBeVisible();
  await expect(page.locator(".chart-intervals button")).toHaveCount(5);
});

test("supports the review tab and note editor", async ({ page }) => {
  await page.goto("/");
  await page.locator(".stock-card").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /查看详情|View details/ }).click();
  await page.getByRole("button", { name: /复盘|Review/ }).click();
  await expect(page.locator(".review-note-editor textarea")).toBeVisible();
});

test("pins and releases the chart data overlay", async ({ page }) => {
  await page.goto("/");
  await page.locator(".stock-card").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /查看详情|View details/ }).click();
  const candle = page.locator(".candle-hit-area").first();
  await expect(candle).toBeVisible();
  await candle.click();
  await expect(page.locator(".candle-pin-highlight")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".candle-pin-highlight")).toHaveCount(0);
});
