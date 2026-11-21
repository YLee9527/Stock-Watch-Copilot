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

test("shows expandable prompt cards by source and resets a saved prompt", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html?prompts");
  const cloudTab = page.getByRole("tab", { name: "云端" });
  const localTab = page.getByRole("tab", { name: "内置" });
  const cloud = page.getByRole("region", { name: "股票 AI 分析" });
  const local = page.getByRole("region", { name: "研究标题" });

  await expect(cloudTab).toHaveAttribute("aria-selected", "true");
  const selectionDraft = page.getByRole("region", { name: "筛选条件草稿" });
  const scheduleDraft = page.getByRole("region", { name: "定时计划草稿" });
  await expect(selectionDraft).toBeVisible();
  await expect(scheduleDraft).toBeVisible();
  const disclosure = cloud.getByRole("button", { name: "股票 AI 分析" });
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await expect(cloud.getByText("分析个股。")).toBeVisible();
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(cloud.getByText("分析个股。")).toBeHidden();
  await cloud.getByRole("button", { name: "编辑", exact: true }).click();
  const cloudEditor = cloud.getByRole("textbox", { name: "股票 AI 分析" });
  await cloudEditor.fill("重点核对现金流。");
  await cloud.getByRole("button", { name: "保存提示词" }).click();
  await expect(cloud.getByText("重点核对现金流。")).toBeVisible();

  await cloudTab.focus();
  await cloudTab.press("ArrowRight");
  await expect(localTab).toBeFocused();
  await expect(localTab).toHaveAttribute("aria-selected", "true");
  await expect(cloud).toBeHidden();
  await expect(selectionDraft).toBeHidden();
  await expect(scheduleDraft).toBeHidden();
  const original = "将研究问题概括为简短标题。";
  await expect(local.getByText(original)).toBeVisible();
  await local.getByRole("button", { name: "编辑", exact: true }).click();
  const localEditor = local.getByRole("textbox", { name: "研究标题" });
  await localEditor.fill("用关键词开头，突出研究对象。");
  await local.getByRole("button", { name: "取消", exact: true }).click();
  await expect(local.getByText(original)).toBeVisible();
  await local.getByRole("button", { name: "编辑", exact: true }).click();
  const custom = "用短句突出研究对象。";
  await localEditor.fill(custom);
  await local.getByRole("button", { name: "保存提示词" }).click();
  await expect(local.getByText(custom)).toBeVisible();
  await page.reload();
  await expect(cloud.getByText("重点核对现金流。")).toBeVisible();
  await localTab.click();
  await expect(local.getByText(custom)).toBeVisible();
  await local.getByRole("button", { name: "恢复默认" }).click();
  await expect(local.getByText(original)).toBeVisible();
  await expect(local.getByRole("status")).toHaveText("已恢复默认。");
  await expect(local.getByRole("button", { name: "恢复默认" })).toBeDisabled();
});

test("switches default prompt languages and preserves custom prompts", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html?prompts");
  const toggle = page.getByRole("button", { name: "Toggle app language" });
  const stock = page.getByRole("region", { name: "股票 AI 分析" });
  await expect(stock.getByText("分析个股。")).toBeVisible();
  await stock.getByRole("button", { name: "编辑", exact: true }).click();
  await stock.getByRole("textbox").fill("优先关注现金流。");
  await stock.getByRole("button", { name: "保存提示词" }).click();
  await expect(stock.getByText("优先关注现金流。")).toBeVisible();

  await toggle.click();
  const englishStock = page.getByRole("region", { name: "Stock analysis" });
  await expect(englishStock.getByText("优先关注现金流。")).toBeVisible();
  await page.getByRole("tab", { name: "Local" }).click();
  await expect(page.getByText("Summarize the research question as a short title.")).toBeVisible();
  await page.getByRole("tab", { name: "Cloud" }).click();
  await englishStock.getByRole("button", { name: "Restore default" }).click();
  await expect(englishStock.getByText("Analyze an individual stock.")).toBeVisible();
  await toggle.click();
  await expect(stock.getByText("分析个股。")).toBeVisible();
});
