import { expect, test } from "@playwright/test";

test("guides a first-time user through six steps and remembers completion", async ({ page }) => {
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: /把关注的股票|Keep the stocks/ });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: /下一步|Next/, exact: true }).click();
  await expect(page.getByRole("heading", { name: /重点股票，抬手|Keep important stocks/ })).toBeVisible();
  await page.getByRole("button", { name: /开始使用|Get started/, exact: true }).click();
  await expect(page.locator(".launch-landing")).toBeVisible();
  await page.reload();
  await expect(page.locator(".onboarding-guide")).toHaveCount(0);
  await page.getByRole("button", { name: /第一次使用|New here/ }).click();
  await expect(page.locator(".onboarding-guide")).toBeVisible();
});

test("skip is remembered and Settings can replay the guide", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /跳过引导|Skip guide/ }).click();
  await page.reload();
  await expect(page.locator(".onboarding-guide")).toHaveCount(0);
  await page.goto("/#/settings");
  await page.reload(); // Root selection happens at document startup.
  await page.getByRole("button", { name: /查看引导|View guide/ }).click();
  await expect(page.locator(".onboarding-guide")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".onboarding-guide")).toHaveCount(0);
});
