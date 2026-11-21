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
  const model = page.getByRole("region", { name: "模型库" });
  const downloadModel = model.getByRole("button", { name: "下载模型并启用" });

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
  await expect(model.getByText("已启用", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.downloads)).toEqual(["engine", "model"]);
});

test("edits, reloads and restores the research title prompt in settings", async ({ page }) => {
  await page.goto("/e2e/local-model-preview.html");
  const editor = page.getByRole("textbox", { name: "研究标题提示词" });
  const save = page.getByRole("button", { name: "保存提示词" });
  await page.getByText("研究标题提示词", { exact: true }).click();
  const original = "将研究问题概括为简短标题。";
  await expect(editor).toHaveValue(original);
  await expect(save).toBeDisabled();
  const custom = "用关键词开头，突出研究对象。";
  await editor.fill(custom);
  await save.click();
  await expect(page.getByText("已保存，下次新建研究时生效。")).toBeVisible();
  await page.reload();
  await page.getByText("研究标题提示词", { exact: true }).click();
  await expect(editor).toHaveValue(custom);
  await page.getByRole("button", { name: "恢复默认" }).click();
  await expect(editor).toHaveValue(original);
  await save.click();
  await expect(page.getByText("已保存，下次新建研究时生效。")).toBeVisible();
});
