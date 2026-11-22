import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    finishDownload: () => void;
    downloads: string[];
  }
}

test("requires a separate runtime download and displays progress for both downloads", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html");
  const engine = page.getByRole("region", { name: "前置工具" });
  const model = page.getByRole("region", { name: "Qwen3.5-2B Q4_K_M", exact: true });
  const downloadModel = model.getByRole("button", { name: "下载模型", exact: true });

  await expect(page.getByText(/请先下载前置工具 llama.cpp/)).toBeVisible();
  await expect(downloadModel).toBeDisabled();
  expect(await page.evaluate(() => window.downloads)).toEqual([]);

  await engine.getByRole("button", { name: "下载 llama.cpp", exact: true }).click();
  await expect(engine.getByRole("progressbar", { name: "llama.cpp 下载进度" })).toBeVisible();
  await expect(engine).toContainText("50%");
  await expect(downloadModel).toBeDisabled();
  await page.evaluate(() => window.finishDownload());

  await expect(downloadModel).toBeEnabled();
  expect(await page.evaluate(() => window.downloads)).toEqual(["engine"]);
  await downloadModel.click();
  await expect(model.getByRole("progressbar", { name: "模型下载进度" })).toBeVisible();
  await expect(model).toContainText("50%");
  await page.evaluate(() => window.finishDownload());
  await expect(model.getByText("已下载", { exact: true })).toBeVisible();
  await model.getByRole("button", { name: "启用模型", exact: true }).click();
  await expect(model.getByText("当前模型", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.downloads)).toEqual(["engine", "qwen3.5-2b"]);
});

test("recommends a tier and switches models without removing the previous download", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html?installed");
  const previous = page.getByRole("region", { name: "Qwen3.5-2B Q4_K_M", exact: true });
  const recommended = page.getByRole("region", { name: "Qwen3.5-4B Q4_K_M", exact: true });
  const larger = page.getByRole("region", { name: "Qwen3.5-9B Q4_K_M", exact: true });

  await expect(previous.getByText("当前模型")).toBeVisible();
  await expect(recommended.getByText("本机推荐")).toBeVisible();
  await expect(larger.getByText("低于内存建议")).toBeVisible();
  expect(await page.evaluate(() => window.downloads)).toEqual([]);

  await recommended.getByRole("button", { name: "下载模型", exact: true }).click();
  await expect(recommended.getByRole("progressbar", { name: "模型下载进度" })).toBeVisible();
  await page.evaluate(() => window.finishDownload());
  await expect(recommended.getByText("已下载", { exact: true })).toBeVisible();
  await expect(previous.getByText("当前模型")).toBeVisible();
  await recommended.getByRole("button", { name: "切换到此模型" }).click();
  await expect(recommended.getByText("当前模型")).toBeVisible();
  await expect(previous.getByText("已下载", { exact: true })).toBeVisible();

  await previous.getByRole("button", { name: "删除模型…", exact: true }).click();
  await previous.getByRole("button", { name: "确认删除模型", exact: true }).click();
  await expect(previous.getByText("未下载", { exact: true })).toBeVisible();
  await expect(recommended.getByText("当前模型")).toBeVisible();
});

test("switches only supported model sources and keeps local differences visible", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html?prompts");
  const stock = page.getByRole("region", { name: "股票 AI 分析" });
  const report = page.getByRole("region", { name: "研究报告格式识别" });
  await expect(stock.getByText("云端模型 · 固定")).toBeVisible();
  await expect(report.getByText("内置模型 · 固定")).toBeVisible();
  await expect(stock.getByRole("group", { name: "模型来源" })).toHaveCount(0);
  await expect(report.getByRole("group", { name: "模型来源" })).toHaveCount(0);

  const title = page.getByRole("region", { name: "研究标题" });
  const summary = page.getByRole("region", { name: "微信研究摘要" });
  for (const feature of [title, summary]) {
    await expect(feature.getByRole("button", { name: "内置模型" })).toHaveAttribute("aria-pressed", "true");
    await feature.getByRole("button", { name: "云端模型" }).click();
    await expect(feature.getByRole("button", { name: "云端模型" })).toHaveAttribute("aria-pressed", "true");
    await expect(feature.getByText(/模型用量/)).toBeVisible();
    await feature.getByRole("button", { name: "内置模型" }).click();
    await expect(feature.getByRole("button", { name: "内置模型" })).toHaveAttribute("aria-pressed", "true");
    await expect(feature.getByText(/内置模型不可用/)).toBeVisible();
  }
  const schedule = page.getByRole("region", { name: "定时计划草稿" });
  const screening = page.getByRole("region", { name: "筛选条件草稿" });
  for (const feature of [schedule, screening]) {
    await expect(feature.getByRole("button", { name: "云端模型" })).toHaveAttribute("aria-pressed", "true");
    await feature.getByRole("button", { name: "内置模型" }).click();
    await expect(feature.getByRole("button", { name: "内置模型" })).toHaveAttribute("aria-pressed", "true");
    await expect(feature.getByText(/需要先启用已下载的内置模型/)).toBeVisible();
  }
  await page.reload();
  await expect(schedule.getByRole("button", { name: "内置模型" })).toHaveAttribute("aria-pressed", "true");
  await expect(screening.getByText(/上下限/)).toBeVisible();
});

test("edits prompts in a dialog, cancels safely and restores the default", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html?prompts");
  const title = page.getByRole("region", { name: "研究标题" });
  const edit = title.getByRole("button", { name: "编辑", exact: true });
  const dialog = page.getByRole("dialog", { name: "编辑提示词 · 研究标题" });
  const editor = dialog.getByRole("textbox", { name: "研究标题" });
  const original = "将研究问题概括为简短标题。";
  await expect(title.getByText(original)).toBeHidden();
  await edit.click();
  await expect(dialog).toBeVisible();
  await expect(editor).toBeFocused();
  await editor.fill("不要保存这段。");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect(title.getByText(original)).toBeHidden();

  await edit.click();
  await editor.fill("用短句突出研究对象。");
  await dialog.getByRole("button", { name: "保存提示词" }).click();
  await expect(dialog).toHaveCount(0);
  await title.getByRole("button", { name: "研究标题", exact: true }).click();
  await expect(title.getByText("用短句突出研究对象。")).toBeVisible();
  await title.getByRole("button", { name: "恢复默认" }).click();
  await expect(title.getByText(original)).toBeVisible();
  await expect(title.getByRole("status")).toHaveText("已恢复默认。");
});

test("switches default prompt languages and preserves custom prompts", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html?prompts");
  const toggle = page.getByRole("button", { name: "Toggle app language" });
  const stock = page.getByRole("region", { name: "股票 AI 分析" });
  await stock.getByRole("button", { name: "股票 AI 分析", exact: true }).click();
  await expect(stock.getByText("分析个股。")).toBeVisible();
  await stock.getByRole("button", { name: "编辑", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "编辑提示词 · 股票 AI 分析" });
  await dialog.getByRole("textbox").fill("优先关注现金流。");
  await dialog.getByRole("button", { name: "保存提示词" }).click();
  await expect(stock.getByText("优先关注现金流。")).toBeVisible();

  await toggle.click();
  const englishStock = page.getByRole("region", { name: "Stock analysis" });
  await englishStock.getByRole("button", { name: "Stock analysis", exact: true }).click();
  await expect(englishStock.getByText("优先关注现金流。")).toBeVisible();
  await page.getByRole("button", { name: "Research title", exact: true }).click();
  await expect(page.getByText("Summarize the research question as a short title.")).toBeVisible();
  await englishStock.getByRole("button", { name: "Restore default" }).click();
  await expect(englishStock.getByText("Analyze an individual stock.")).toBeVisible();
  await toggle.click();
  await stock.getByRole("button", { name: "股票 AI 分析", exact: true }).click();
  await expect(stock.getByText("分析个股。")).toBeVisible();
});

test("starts with collapsed cards in two columns and adapts to narrow windows", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 760 });
  await page.goto("/e2e/local-model-preview.html?prompts");
  const cards = page.locator(".model-prompt-card");
  await expect(cards).toHaveCount(6);
  await expect(cards.locator("button[aria-expanded=false]")).toHaveCount(6);
  const first = (await cards.nth(0).boundingBox())!;
  const second = (await cards.nth(1).boundingBox())!;
  const third = (await cards.nth(2).boundingBox())!;
  expect(second.y).toBe(first.y);
  expect(second.x).toBeGreaterThan(first.x);
  expect(third.x).toBe(first.x);
  expect(third.y).toBeGreaterThan(first.y);

  await page.setViewportSize({ width: 390, height: 680 });
  const narrowFirst = (await cards.nth(0).boundingBox())!;
  const narrowSecond = (await cards.nth(1).boundingBox())!;
  expect(narrowSecond.x).toBe(narrowFirst.x);
  expect(narrowSecond.y).toBeGreaterThanOrEqual(narrowFirst.y + narrowFirst.height);
});
