import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const key = "stock-watch-copilot-pro-ui-preferences-v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ onboardingVersion: 1, language: "zh-CN" }));
  });
});

test("shows launch previews and enters the watchlist without showing it again on reload", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("观研");
  await expect(page.locator(".launch-identity")).toContainText("Guanyan Desk");
  await expect(page.getByRole("heading", { name: /盯住关键变化，\s*追踪研究线索。/ })).toBeVisible();
  await expect(page.locator(".launch-mini-board")).toBeVisible();
  await page.getByRole("button", { name: /02.*Agent/ }).click();
  await expect(page.locator(".launch-mini-research")).toBeVisible();
  await page.getByRole("button", { name: /03.*悬挂卡片|03.*Hanging cards/ }).click();
  await expect(page.locator(".launch-mini-hanger")).toHaveCount(3);
  await page.getByRole("button", { name: /进入股票看板|Open watchlist/ }).click();
  await expect(page.locator(".stock-card").first()).toBeVisible();
  await expect(page.locator(".app-title")).toContainText("观研");
  await page.reload();
  await expect(page.locator(".launch-landing")).toHaveCount(0);
});

test("enters Agent workspace and respects reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem(
    "stock-watch-copilot-pro-ui-preferences-v1", JSON.stringify({ onboardingVersion: 1, language: "en-US" }),
  ));
  await page.reload();
  await expect(page).toHaveTitle("Guanyan Desk");
  await expect(page.getByRole("heading", { name: "Track what moves. Research what matters." })).toBeVisible();
  const launch = page.locator(".launch-copy");
  await expect(launch).toBeVisible();
  expect(await launch.evaluate(el => getComputedStyle(el).animationName)).toBe("none");
  await page.getByRole("button", { name: /开始研究|Start research/ }).click();
  await expect(page.locator(".research-workspace")).toBeVisible();
  await expect(page.locator(".launch-landing")).toHaveCount(0);
});
