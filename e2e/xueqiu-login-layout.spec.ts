import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const layout = readFileSync(resolve("src-tauri/src/xueqiu_login_layout.js"), "utf8");
const website = "https://www.xueqiu.com";

const homepage = `<!doctype html><html><head><style>
  .index_header_container_fixture { min-width: 1150px; }
  .index_header_banner_wrap_fixture { position: relative; height: 520px; overflow: hidden; }
  .newLogin_modal__login__fixture { background: white; width: 344px; height: 420px; overflow: hidden; }
  #modal__login__main { position: absolute; left: 780px; top: 40px; width: 344px; padding: 16px; }
</style></head><body>
<div id="app">
  <nav class="Header_nav_fixture">官网导航</nav>
  <div class="index_header_container_fixture"><div class="index_header_banner_wrap_fixture">
    <div class="index_swiper_wrap_fixture">首页广告</div>
    <div class="newLogin_modal__login__fixture"><div id="modal__login__main">
      <form><label>手机号 <input name="phone"></label></form>
      <button type="button" onclick="document.getElementById('challenge').hidden = false">查看验证控件</button>
      <a href="/about/terms">服务协议</a>
    </div></div>
  </div></div>
  <section class="AnonymousHome_container_fixture">热门话题</section>
</div>
<div id="challenge" role="dialog" hidden>雪球安全验证</div>
</body></html>`;

test("centers the official Xueqiu sign-in panel and keeps verification accessible", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 640 });
  await page.route(`${website}/`, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: homepage }));
  await page.addInitScript(layout);
  await page.goto(`${website}/`);

  await expect(page.getByText("官网导航")).toBeHidden();
  await expect(page.getByText("首页广告")).toBeHidden();
  await expect(page.getByText("热门话题")).toBeHidden();
  const form = page.locator("#modal__login__main");
  await expect(form).toBeInViewport();
  const box = (await form.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(320, 0);
  await expect(form.getByRole("link", { name: "服务协议" })).toBeVisible();
  await form.getByRole("button", { name: "查看验证控件" }).click();
  await expect(page.getByRole("dialog")).toHaveText("雪球安全验证");
});

test("preserves the full Xueqiu page if the homepage form changes", async ({ page }) => {
  await page.route(`${website}/`, route => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: homepage.replaceAll('id="modal__login__main"', 'id="new-login-form"')
  }));
  await page.addInitScript(layout);
  await page.goto(`${website}/`);
  await expect(page.getByText("官网导航")).toBeVisible();
  await expect(page.getByText("首页广告")).toBeVisible();
  await expect(page.getByText("热门话题")).toBeVisible();
});
