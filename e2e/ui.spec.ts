import { expect, test, type Page } from "@playwright/test";
import { createDefaultAppState } from "../src/data/defaultState";
import { installMarketCenterFixture } from "./marketFixture";

test.beforeEach(async ({ page }) => {
  // Existing workspace tests start after the launch screen; launch.spec.ts covers entry itself.
  await page.addInitScript(() => {
    sessionStorage.setItem("stock-watch-launch-entered", "true");
    const key = "stock-watch-copilot-pro-ui-preferences-v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ onboardingVersion: 1 }));
  });
});

const UI_PREFERENCES_STORAGE_KEY = "stock-watch-copilot-pro-ui-preferences-v1";

async function openBoardInTheme(page: Page, theme: "dark" | "light") {
  await page.addInitScript(
    ({ key, selectedTheme }) => {
      window.localStorage.setItem(key, JSON.stringify({ theme: selectedTheme, language: "zh-CN", onboardingVersion: 1 }));
    },
    { key: UI_PREFERENCES_STORAGE_KEY, selectedTheme: theme }
  );
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator(".stock-card").first()).toBeVisible();
}

test("keeps semantic quote colors readable in dark and light themes", async ({ page }) => {
  for (const theme of ["dark", "light"] as const) {
    await openBoardInTheme(page, theme);
    const contrasts = await page.evaluate(() => {
      function parseOklch(value: string): [number, number, number] {
        const match = value.trim().match(/^oklch\(([-.\d]+)%\s+([-.\d]+)\s+([-.\d]+)/);
        if (!match) throw new Error(`Expected an OKLCH token, received ${value}`);
        return [Number(match[1]) / 100, Number(match[2]), Number(match[3])];
      }

      function luminance([lightness, chroma, hue]: [number, number, number]): number {
        const a = chroma * Math.cos(hue * Math.PI / 180);
        const b = chroma * Math.sin(hue * Math.PI / 180);
        const l = lightness + 0.3963377774 * a + 0.2158037573 * b;
        const m = lightness - 0.1055613458 * a - 0.0638541728 * b;
        const s = lightness - 0.0894841775 * a - 1.291485548 * b;
        const l3 = l ** 3;
        const m3 = m ** 3;
        const s3 = s ** 3;
        const channels = [
          4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
          -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
          -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3
        ].map((channel) => Math.max(0, Math.min(1, channel)));
        return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
      }

      function contrast(foreground: string, background: string): number {
        const [lighter, darker] = [luminance(parseOklch(foreground)), luminance(parseOklch(background))].sort((a, b) => b - a);
        return (lighter + 0.05) / (darker + 0.05);
      }

      const styles = getComputedStyle(document.documentElement);
      const card = styles.getPropertyValue("--card");
      return ["--semantic-up", "--semantic-down", "--semantic-flat"].map((token) => contrast(styles.getPropertyValue(token), card));
    });

    for (const ratio of contrasts) expect(ratio).toBeGreaterThanOrEqual(3);
  }
});

for (const theme of ["dark", "light"] as const) {
  test(`matches the ${theme} board visual baseline`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-11-19T07:30:00Z"));
    await openBoardInTheme(page, theme);
    await expect(page.locator(".app-window")).toHaveScreenshot(`stock-board-${theme}.png`, {
      animations: "disabled",
      mask: [page.locator(".pill"), page.locator(".status-left")],
      maxDiffPixels: 50
    });
  });
}

test("lifts a glass card on mouse hover while keeping other cards steady", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openBoardInTheme(page, "light");
  const card = page.locator(".board .stock-card").first();
  const neighbor = page.locator(".board .stock-card").nth(1);
  const before = (await card.boundingBox())!;
  const neighborBefore = await neighbor.boundingBox();
  await expect(card).toHaveCSS("backdrop-filter", "blur(10px) saturate(1.25)");
  await card.hover();
  await expect(card).toHaveCSS("translate", "1px -2px");
  expect((await card.boundingBox())!.y).toBeCloseTo(before.y - 2);
  expect(await neighbor.boundingBox()).toEqual(neighborBefore);

  const handle = (await card.locator(".card-drag-handle").boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 10, handle.y + handle.height / 2 + 10);
  await expect(page.locator(".board-wrap > .board")).toHaveClass(/\bdragging\b/);
  await expect(card).toHaveCSS("translate", "none");
  await page.mouse.up();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await card.hover();
  await expect(card).toHaveCSS("translate", "none");
});

test("Zen shows only the fullscreen board and status, then restores the watchboard", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 740 });
  await page.clock.install({ time: new Date("2026-06-02T02:00:00Z") });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "wakeLock", { value: {
      request: async () => {
        document.documentElement.dataset.testWakeLock = "held";
        return {
          released: false,
          release: async () => { document.documentElement.dataset.testWakeLock = "released"; }
        };
      }
    } });
  });
  await page.goto("/");
  const status = page.locator(".statusbar");
  const autoRefresh = status.locator(".status-left b").first();
  await expect(autoRefresh).toHaveText("智能 · 3s");
  const viewport = page.locator(".board-wrap > .board [data-overlayscrollbars-viewport]").first();
  await expect.poll(() => viewport.evaluate(el => { el.scrollLeft = 120; return el.scrollLeft; })).toBe(120);
  const enter = page.getByRole("button", { name: "进入 Zen 专注模式" });
  await enter.click();
  const exit = status.getByRole("button", { name: /退出 Zen 专注模式/ });
  await expect(exit).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-test-wake-lock", "held");
  expect(await page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await expect(page.locator(".titlebar, .toolbar, .lane-action, .card-drag-handle").filter({ visible: true })).toHaveCount(0);
  await expect(autoRefresh).toHaveText("智能 · 3s");
  const updatedAt = status.locator(".status-left b").nth(1);
  const startedAt = await updatedAt.textContent();
  await page.clock.runFor(4000);
  await expect(updatedAt).not.toHaveText(startedAt!);
  await page.locator(".stock-card").first().click();
  await expect(page.locator("#stock-quick-view")).toHaveCount(0);
  await viewport.evaluate(el => { el.scrollLeft = 0; });
  await exit.click();
  await expect(enter).toBeFocused();
  expect(await viewport.evaluate(el => el.scrollLeft)).toBe(120);
  await expect(autoRefresh).toHaveText("智能 · 3s");
  await expect(page.locator("html")).toHaveAttribute("data-test-wake-lock", "released");
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
  await enter.click();
  await expect(exit).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(enter).toBeVisible();
});

test("desktop Zen temporarily enables smart refresh when refresh is off", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-06-02T02:00:00Z") });
  const state = createDefaultAppState();
  state.settings.autoRefreshMode = "off";
  await page.addInitScript(state => {
    Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    let callbackId = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string, args?: { enabled?: boolean }) => {
          if (command === "load_business_state") return { state, legacyImported: false };
          if (command === "load_app_settings") return state.settings;
          if (command === "set_zen_mode") document.documentElement.dataset.testNativeZen = String(args?.enabled);
          if (command === "save_app_settings") document.documentElement.dataset.testSettingsWrite = "true";
          return [];
        }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
    });
  }, state);
  await page.goto("/");
  const status = page.locator(".status-left b").first();
  await expect(status).toHaveText("关闭");
  await page.getByRole("button", { name: "进入 Zen 专注模式" }).click();
  await expect(status).toHaveText("智能 · 3s");
  await expect(page.locator("html")).toHaveAttribute("data-test-native-zen", "true");
  await page.keyboard.press("Escape");
  await expect(status).toHaveText("关闭");
  await expect(page.locator("html")).toHaveAttribute("data-test-native-zen", "false");
  await expect(page.locator("html")).not.toHaveAttribute("data-test-settings-write");
});

test("opens the P&L calendar between add stock and refresh", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-19T07:30:00Z"));
  const createdAt = "2026-11-01T00:00:00Z";
  const state = {
    lanes: [{ id: "watchlist", name: "自选", sortOrder: 0, createdAt, updatedAt: createdAt }],
    cards: ["300750", "002050"].map((symbol, sortOrder) => ({
      id: symbol, market: "SZ", symbol, name: symbol, laneId: "watchlist", sortOrder,
      plannedBuyPrice: null, plannedSellPrice: null, createdAt, updatedAt: createdAt
    })),
    settings: { autoRefreshEnabled: false }
  };
  await page.addInitScript(state => {
    const [card] = state.cards;
    const summary = {
      stockCardId: card.id, hasTransactions: true, isClosed: true, positionQuantity: "0",
      remainingCost: "0", averageCost: null, realizedProfit: "10", totalBuyAmount: "100", totalSellAmount: "110"
    };
    const trades = (["buy", "sell"] as const).map((side, index) => {
      const executedAt = `2026-11-18T0${index + 2}:00:00Z`;
      return {
        id: side, stockCardId: card.id, side, quantity: "10", unitPrice: String(10 + index),
        amount: String(100 + index * 10), executedAt, note: "", realizedProfit: index ? "10" : null,
        createdAt: executedAt, updatedAt: executedAt
      };
    });
    let callbackId = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string) => {
          if (command === "load_business_state") return { state, legacyImported: false };
          if (command === "load_stock_position_summaries") return [summary];
          if (command === "load_stock_trading_context") return { card, summary, trades };
          return [];
        }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
    });
  }, state);
  await page.goto("/");
  const toolbar = page.locator(".toolbar-actions");
  await expect(toolbar.locator("button:nth-child(2)")).toHaveAccessibleName(/新增股票|Add stock/i);
  const calendar = toolbar.locator("button:nth-child(3)");
  await expect(calendar).toHaveAccessibleName(/盈亏日历|P&L calendar/);
  await expect(toolbar.locator("button:last-child")).toHaveAccessibleName(/立即刷新|Refresh now/);
  await calendar.click();
  await expect(calendar).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: /盈亏日历|P&L calendar/ })).toBeVisible();
  await expect(page.locator(".profit-calendar-weekdays span")).toHaveText(["周日", "周一", "周二", "周三", "周四", "周五", "周六"]);
  await expect(page.getByRole("article", { name: "2026-11-01" })).toHaveCSS("grid-column-start", "1");
  const day = page.getByRole("article", { name: "2026-11-18" });
  const rows = day.locator("li");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(state.cards[0].symbol);
  await expect(rows.first()).toContainText(/%/);
  await expect(rows.first().getByText("***", { exact: true })).toBeVisible();
  await expect(page.getByRole("article", { name: "2026-11-19" }).locator("li")).toHaveCount(0);
  await page.getByRole("button", { name: /显示持仓与收益|Show positions and P&L/ }).click();
  await expect(rows.first().locator("strong.up")).toHaveText("+¥10.00");
  await expect(day.locator(".profit-day-total strong.up")).toHaveText("+¥10.00");
  await page.getByRole("button", { name: /上个月|Previous month/ }).click();
  await expect(page.getByRole("article", { name: "2026-10-01" })).toHaveCSS("grid-column-start", "5");
  await page.getByRole("button", { name: /本月|This month/ }).click();
  await expect(day).toBeVisible();
  await page.getByRole("button", { name: "按月", exact: true }).click();
  const months = page.getByRole("group", { name: "当月总盈亏" }).getByRole("button");
  await expect(months).toHaveCount(12);
  await expect(months.nth(10)).toHaveAttribute("aria-pressed", "true");
  await expect(months.nth(10).locator("strong")).toHaveText("+¥10.00");
  await expect(months.nth(11)).toBeDisabled();
  await expect(page.locator(".profit-month-stocks li")).toContainText(state.cards[0].symbol);
  await expect(page.locator(".profit-month-stocks strong")).toHaveText("+¥10.00");
  await page.getByRole("button", { name: "隐藏持仓与收益" }).click();
  await expect(months.nth(10).locator("strong")).toHaveText("***");
  await expect(page.locator(".profit-month-stocks strong")).toHaveText("***");
  await expect(page.locator(".profit-month-stocks strong.up")).toHaveCount(0);
  await months.nth(9).click();
  await expect(months.nth(9)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: /10月.*个股盈亏明细/ })).toBeVisible();
  await months.nth(10).click();
  await page.getByRole("button", { name: "查看每日明细" }).click();
  await expect(day).toBeVisible();
  await page.getByRole("button", { name: /返回股票看板|Back to watchlist/ }).click();
  await expect(calendar).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".stock-card").first()).toBeVisible();
});

test("separates remote preview from the stable market scanner", async ({ page }) => {
  await page.goto("/#/market");
  await expect(page.getByRole("heading", { name: /市场概览|Market overview/ })).toBeVisible();
  await page.getByText(/行情浏览 · 数据说明|Data notes/).click();
  await expect(page.getByText(/跨页可能出现重复或遗漏|pages may repeat or omit rows/)).toBeVisible();
  await expect(page.getByRole("button", { name: /快照筛选|^Screen$/ })).toBeDisabled();
  await expect(page.getByText(/仅在桌面应用中可用|available in the desktop app/)).toBeVisible();
});

test("automatically checks Xueqiu sign-in when market data settings are shown and focused", async ({ page }) => {
  await page.addInitScript(() => {
    let callbackId = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string) => {
          const state = document.documentElement.dataset;
          if (command === "load_business_state") return { state: { lanes: [], cards: [], settings: {} }, legacyImported: false };
          // Settings navigation and login remain available without a model activity snapshot.
          if (command === "model_activity_snapshot") return null;
          if (command === "research_plugins_status") return { runtime: { ready: false, busy: false }, plugins: [] };
          if (command === "xueqiu_start_login") {
            state.xueqiuLogin = "pending";
            return;
          }
          if (command === "xueqiu_check_login") {
            state.xueqiuChecks = String(Number(state.xueqiuChecks ?? 0) + 1);
            if (state.xueqiuLogin === "pending") return { status: "pending", failure: null };
            if (state.xueqiuLogin === "complete") return { status: "connected" };
            throw { code: "not_connected" };
          }
          if (command === "xueqiu_disconnect") {
            delete state.xueqiuLogin;
            return;
          }
          if (command === "xueqiu_groups" || command === "xueqiu_stocks") state.xueqiuWatchlistRequested = "true";
          return [];
        }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
    });
  });
  await page.goto("/#/settings");
  const navigation = page.getByRole("navigation", { name: "设置分类" });
  await navigation.getByRole("button", { name: "插件", exact: true }).click();
  await expect(page.locator(".research-plugin-settings")).toBeVisible();
  await expect(page.locator(".xueqiu-settings")).toHaveCount(0);
  await navigation.getByRole("button", { name: "行情数据", exact: true }).click();
  const settings = page.getByRole("region", { name: "雪球", exact: true });
  await expect(settings.getByRole("heading", { name: "雪球", level: 2 })).toBeVisible();
  await expect(settings.locator(".settings-group-card > .settings-row")).toHaveCount(2);
  await expect(settings.getByText("未连接", { exact: true })).toBeVisible();
  const pageState = page.locator("html");
  await expect(pageState).toHaveAttribute("data-xueqiu-checks", "1");
  await expect(settings.getByRole("link", { name: /系统浏览器打开雪球|Open Xueqiu in your browser/ })).toHaveCount(0);
  await settings.getByRole("button", { name: "打开雪球登录窗口" }).click();
  await expect(settings.getByRole("button", { name: "返回雪球登录窗口" })).toBeVisible();
  await expect(settings.getByRole("status")).toContainText("自动关闭登录窗口");
  await expect(settings.getByRole("button", { name: "已登录，连接自选" })).toHaveCount(0);

  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(pageState).toHaveAttribute("data-xueqiu-checks", "2");
  await expect(settings.getByRole("alert")).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "取消登录" })).toBeEnabled();

  await navigation.getByRole("button", { name: "通用", exact: true }).click();
  await navigation.getByRole("button", { name: "行情数据", exact: true }).click();
  await expect(pageState).toHaveAttribute("data-xueqiu-checks", "3");
  await expect(settings.getByRole("button", { name: "返回雪球登录窗口" })).toBeEnabled();

  await page.evaluate(() => {
    document.documentElement.dataset.xueqiuLogin = "complete";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(settings.getByText("已连接", { exact: true })).toBeVisible();
  await expect(pageState).toHaveAttribute("data-xueqiu-checks", "4");
  await expect(settings.getByRole("combobox")).toHaveCount(0);
  await expect(settings.getByText("右键点击股票卡片", { exact: false })).toBeVisible();
  await expect(settings.getByText("断开连接会清除本机登录会话", { exact: false })).toBeVisible();
  await expect(settings.getByRole("button")).toHaveText(["断开本机连接"]);
  await expect(pageState).not.toHaveAttribute("data-xueqiu-watchlist-requested", "true");
  await settings.getByRole("button", { name: "断开本机连接" }).click();
  await expect(settings.getByText("未连接", { exact: true })).toBeVisible();
  await expect(settings.getByRole("button", { name: "打开雪球登录窗口" })).toBeEnabled();
});

test("runs the stable market scanner and watchlist flow with fixed fixtures", async ({ page }) => {
  await installMarketCenterFixture(page);
  await page.goto("/#/market");

  await expect(page.getByText("贵州茅台")).toBeVisible();
  await expect(page.locator(".market-breadth-movement")).toHaveText(/1\s*\/\s*1\s*\/\s*0/);
  await expect(page.getByText(/2 \/ 1 \/ 0/)).toBeVisible();
  await page.getByRole("button", { name: /快照筛选|^Screen$/ }).click();
  const filters = page.getByRole("button", { name: /筛选条件|^Filters$/ });
  await filters.click();
  await expect(page.locator(".market-range")).toHaveCount(8);

  const priceRange = page.locator(".market-range").filter({ hasText: /价格|Price/ });
  await priceRange.getByPlaceholder(/最小|Min/).fill("1000");
  await page.getByRole("button", { name: /应用筛选|Apply/ }).click();
  await expect(page.getByText("贵州茅台")).toBeVisible();
  await expect(page.getByText("平安银行")).toHaveCount(0);
  await filters.click();

  const addToWatchlist = page.getByRole("button", { name: /将贵州茅台加入自选|Add 贵州茅台 to watchlist/ });
  await addToWatchlist.click();
  await expect(page.getByText(/贵州茅台 已加入自选|was added to the watchlist/)).toBeVisible();
  await addToWatchlist.click();
  await expect(page.getByText("duplicate_instrument_in_lane")).toBeVisible();
});

test("cancels safely and announces a newly promoted market snapshot", async ({ page }) => {
  await installMarketCenterFixture(page);
  await page.goto("/#/market");

  await page.getByRole("button", { name: /更新市场数据|Update market data/ }).click();
  await page.getByRole("button", { name: /取消同步|Cancel sync/ }).click();
  await expect(page.getByText(/Cancelled: fixture sync cancelled/)).toBeVisible();

  await page.getByRole("button", { name: /更新市场数据|Update market data/ }).click();
  await expect(page.getByText(/已有新完整快照|A new complete snapshot is ready/)).toBeVisible();
  await page.getByRole("button", { name: /刷新并回到第一页|Use new snapshot/ }).click();
  await expect(page.getByRole("button", { name: /快照筛选|^Screen$/ })).toHaveClass(/active/);
});

test("chooses an automatic refresh mode with a segmented control", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto("/#/settings");
  const modes = page.getByRole("radiogroup", { name: "自动刷新" });
  const smart = modes.getByRole("radio", { name: "智能" });
  const off = modes.getByRole("radio", { name: "关闭" });
  const on = modes.getByRole("radio", { name: "打开" });
  await expect(smart).toBeChecked();
  await off.check();
  await expect(off).toBeChecked();
  await off.press("ArrowRight");
  await expect(on).toBeChecked();
  await on.press("ArrowRight");
  await expect(smart).toBeChecked();
  await expect(page.getByRole("button", { name: "立即刷新", exact: true })).toBeEnabled();
  expect(await page.locator(".settings-window").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("smart automatic refresh pauses at lunch and resumes at the next session", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-06-02T03:55:00Z") });
  await page.goto("/");
  const status = page.locator(".statusbar");
  const refreshMode = status.locator(".status-left b").first();
  await expect(refreshMode).toHaveText("智能 · 3s");
  const updatedAt = status.locator(".status-left b").nth(1);
  await expect(updatedAt).not.toHaveText("--");
  await page.clock.fastForward(6 * 60_000);
  await expect(refreshMode).toHaveText("智能 · 休市暂停");
  const lunchTimestamp = await updatedAt.textContent();
  await page.clock.fastForward(30_000);
  await expect(updatedAt).toHaveText(lunchTimestamp!);
  await page.clock.fastForward(60 * 60_000);
  await expect(refreshMode).toHaveText("智能 · 3s");
  await page.clock.runFor(5000);
  await expect(updatedAt).not.toHaveText(lunchTimestamp!);
});

test("shows full backup import and export entries in Data & Storage", async ({ page }) => {
  await page.goto("/#/settings/storage");
  await expect(page.getByRole("button", { name: /导出完整备份|Export full backup/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /选择备份文件|Choose backup file/ })).toBeVisible();
  await expect(page.getByText(/API Key.*不会|API keys.*stay/i)).toBeVisible();
});

test("opens settings in the main window and returns to the Agent workspace", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Agent 工作台|Agent workspace/ }).click();
  await page.getByRole("button", { name: /打开设置|Open settings/i }).click();
  const back = page.getByRole("button", { name: /返回上一页|Back to previous page/ });
  await expect(back).toBeVisible();
  await expect(page.getByRole("button", { name: /市场中心|A-share market/ })).not.toBeVisible();
  await back.click();
  await expect(page.getByRole("button", { name: /Agent 工作台|Agent workspace/, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(back).toHaveCount(0);
});

test("filters grouped settings and opens the result with Enter", async ({ page }) => {
  await page.goto("/#/settings");
  const search = page.getByRole("searchbox", { name: /搜索设置分类|Search settings categories/ });
  const nav = page.getByRole("navigation", { name: /设置分类|Settings categories/ });
  const categoryCount = await nav.getByRole("button").count();
  await search.fill("storage");
  await expect(nav.getByRole("button")).toHaveCount(1);
  await search.press("Enter");
  await expect(page.getByRole("heading", { name: /数据与存储|Data & Storage/, exact: true })).toBeVisible();
  await expect(nav.getByRole("button")).toHaveAttribute("aria-current", "page");
  await search.fill("no-such-category");
  await expect(nav.getByRole("status")).toHaveText(/没有匹配的分类|No matching categories/);
  await search.clear();
  await expect(nav.getByRole("button")).toHaveCount(categoryCount);
  await page.setViewportSize({ width: 390, height: 650 });
  await expect(page.getByRole("button", { name: /返回上一页|Back to previous page/ })).toBeVisible();
  expect(await page.locator(".settings-window").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("offers all four market providers in quote and chart settings", async ({ page }) => {
  await page.goto("/#/settings");
  await page.getByRole("navigation", { name: "设置分类" }).getByRole("button", { name: "行情数据", exact: true }).click();
  await expect(page.getByText("四个数据源均支持 A 股日 K、周 K 和月 K。", { exact: false })).toBeVisible();
  const quote = page.getByRole("combobox", { name: "实时行情数据源", exact: true });
  await quote.click();
  for (const name of ["新浪财经", "腾讯财经", "东方财富", "同花顺"]) {
    const option = page.getByRole("option", { name, exact: true });
    await expect(option).toBeVisible();
    await expect(option.locator("img")).toHaveCSS("width", "16px");
    await expect(option.locator("img")).toHaveCSS("height", "16px");
    await expect.poll(() => option.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await page.getByRole("option", { name: "东方财富", exact: true }).click();
  await expect(quote).toHaveText("东方财富");
  await expect(quote.locator("img")).toHaveAttribute("src", "/market-logos/eastmoney.png");

  const quoteFallback = page.getByRole("combobox", { name: "实时行情备用源", exact: true });
  await quoteFallback.click();
  const sources = page.getByRole("listbox", { name: "实时行情备用源" });
  await expect(sources).toHaveAttribute("aria-multiselectable", "true");
  await expect(sources.getByRole("option", { name: "东方财富" })).toHaveCount(0);
  await expect(sources.getByRole("option", { name: "腾讯财经", selected: true })).toBeVisible();
  await sources.getByRole("option", { name: "同花顺" }).click();
  await expect(sources.getByRole("option", { name: "同花顺", selected: true })).toBeVisible();
  await expect(quoteFallback).toHaveText("腾讯财经+1");
  await expect(quoteFallback).toHaveAttribute("title", "腾讯财经、同花顺");
  await quoteFallback.press("Escape");
  await expect(sources).toBeHidden();
  const chart = page.getByRole("combobox", { name: "图表数据源", exact: true });
  await chart.click();
  for (const name of ["新浪财经", "腾讯财经", "东方财富", "同花顺"]) {
    await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
  }
  await page.getByRole("option", { name: "同花顺", exact: true }).click();
  await expect(chart).toHaveText("同花顺");
  const chartFallback = page.getByRole("combobox", { name: "图表备用源", exact: true });
  await expect(chartFallback).toHaveText("未选择");
  await chartFallback.press("ArrowDown");
  await chartFallback.press("Enter");
  await expect(page.getByRole("listbox", { name: "图表备用源" }).getByRole("option", { selected: true })).toHaveCount(1);
  await chartFallback.press("Enter");
  await expect(chartFallback).toHaveText("未选择");
});

test("opens stock community posts in the main window and refreshes the first page", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 370 });
  await page.addInitScript(() => {
    const createdAt = "2026-11-01T00:00:00Z";
    const lane = { id: "watchlist", name: "自选", sortOrder: 0, createdAt, updatedAt: createdAt };
    const card = { id: "test-stock", laneId: lane.id, market: "SZ", symbol: "002463", name: "沪电股份", sortOrder: 0,
      plannedBuyPrice: null, plannedSellPrice: null, createdAt, updatedAt: createdAt };
    let callbackId = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string, args?: { id?: string; symbol?: string; page?: number }) => {
          if (command === "load_business_state") return { state: { lanes: [lane], cards: [card], settings: { autoRefreshEnabled: false } }, legacyImported: false };
          if (command === "xueqiu_post" && args?.id === "1") {
            if (document.documentElement.dataset.xueqiuFixtureFullText !== "true") throw { code: "network_error" };
            return { id: "1", title: "财报讨论", author: "社区用户", createdAt: 1795046400000,
              text: "## 业绩摘要\n\n- 关注 **订单变化**\n- 观察毛利率\n\n" +
                "继续跟踪季度经营表现。\n\n".repeat(20) + "这是全文的最后一段。" };
          }
          if (command === "xueqiu_discussions" && args?.symbol === "SZ002463") {
            const state = document.documentElement.dataset;
            state.xueqiuLastPage = String(args.page);
            if (state.xueqiuFixtureConnected !== "true") throw { code: "not_connected" };
            const shared = { id: "2", title: "", author: "另一位用户", createdAt: null,
              text: "观察行业供需。\n\n关注行业库存。\n\n等待业绩披露。\n\n跟踪产品价格。\n\n比较同行产能。\n\n留意订单节奏。\n\n下周再看。" };
            if (args.page === 1) return { hasMore: true, posts: [
              { id: "1", title: state.xueqiuFixtureUpdated === "true" ? "最新财报讨论" : "财报讨论", author: "社区用户", createdAt: 1795046400000,
                text: "讨论订单和毛利率的变化。", needsFullText: true },
              shared
            ] };
            if (args.page === 2) {
              if (state.xueqiuFixturePageTwo !== "true") throw { code: "network_error" };
              return { hasMore: false, posts: [shared,
                { id: "3", title: "第二页讨论", text: "新一页的观点", author: "", createdAt: null },
                { id: "4", title: "", text: "## 无独立标题的长文\n\n" + "补充观察行业需求。".repeat(36), author: "", createdAt: null }
              ] };
            }
          }
          return [];
        }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
    });
  });
  await page.goto("/");
  const card = page.locator(".stock-card").first();
  const community = page.locator(".xueqiu-community-page");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "雪球社区", exact: true }).click();
  await expect(community.getByText("SZ 002463 · 雪球社区")).toBeVisible();
  await expect(card).toBeHidden();
  await expect(page.locator(".xueqiu-content-dialog")).toHaveCount(0);
  await expect(community.getByRole("alert")).toContainText("设置 → 行情数据 → 雪球");
  await page.evaluate(() => { document.documentElement.dataset.xueqiuFixtureConnected = "true"; });
  await community.getByRole("button", { name: "重试", exact: true }).click();
  await expect(community.getByRole("article")).toHaveCount(2);
  const articleCard = community.getByRole("article").filter({ has: page.getByRole("heading", { name: "财报讨论", exact: true }) });
  const shortCard = community.getByRole("article").filter({ hasText: "观察行业供需。" });
  const retry = articleCard.getByRole("button", { name: "全文加载失败，重试" });
  await expect(retry).toBeVisible();
  await expect(articleCard.getByText("讨论订单和毛利率的变化。")).toBeVisible();
  await expect(shortCard.getByText("下周再看。")).toBeVisible();
  expect((await shortCard.boundingBox())!.x).toBeGreaterThan((await articleCard.boundingBox())!.x);
  await page.evaluate(() => { document.documentElement.dataset.xueqiuFixtureFullText = "true"; });
  await retry.click();
  await expect(articleCard.getByText("这是全文的最后一段。")).toBeVisible();
  await expect(articleCard.getByRole("listitem").first().locator("strong")).toHaveText("订单变化");
  await expect(community.getByRole("dialog")).toHaveCount(0);
  await expect(community.getByText("社区用户", { exact: false })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-xueqiu-last-page", "1");
  await community.locator(".xueqiu-list-end").scrollIntoViewIfNeeded();
  await expect(community.getByRole("alert")).toContainText("暂时无法读取雪球数据");
  await expect(community.getByRole("article")).toHaveCount(2);
  await page.evaluate(() => { document.documentElement.dataset.xueqiuFixturePageTwo = "true"; });
  await community.getByRole("button", { name: "重试", exact: true }).click();
  await expect(community.getByRole("article")).toHaveCount(4);
  await expect(community.getByRole("heading", { name: "无独立标题的长文" })).toBeVisible();
  await expect(community.getByText("观察行业供需。")).toHaveCount(1);
  await expect(community.getByText("新一页的观点")).toBeVisible();
  await expect(community.locator(".xueqiu-list-end")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-xueqiu-last-page", "2");
  await page.setViewportSize({ width: 540, height: 680 });
  await expect.poll(async () => (await shortCard.boundingBox())!.x).toBe((await articleCard.boundingBox())!.x);
  const articleBounds = (await articleCard.boundingBox())!;
  expect((await shortCard.boundingBox())!.y).toBeGreaterThanOrEqual(articleBounds.y + articleBounds.height);
  await page.setViewportSize({ width: 1000, height: 680 });
  await page.evaluate(() => { document.documentElement.dataset.xueqiuFixtureUpdated = "true"; });
  await community.getByRole("button", { name: "刷新", exact: true }).click();
  await expect(community.getByRole("heading", { name: "最新财报讨论", exact: true })).toBeVisible();
  await expect(community.getByRole("heading", { name: "第二页讨论" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-xueqiu-last-page", "1");
  await community.getByRole("button", { name: "返回股票看板" }).click();
  await expect(card).toBeVisible();

  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "信息汇总", exact: true }).click();
  const information = page.locator(".company-information-page");
  await expect(information).toBeVisible();
  await expect(information.getByRole("button", { name: "雪球社区", exact: true })).toHaveCount(0);
  await expect(information.getByRole("button", { name: "保存雪球线索", exact: true })).toHaveCount(0);
});

test("refreshes Xueqiu community on the information refresh interval", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const timestamp = "2026-11-23T10:00:00Z";
    const lane = { id: "watchlist", name: "自选", sortOrder: 0, createdAt: timestamp, updatedAt: timestamp };
    const card = { id: "stock", laneId: lane.id, market: "SZ", symbol: "002463", name: "沪电股份",
      sortOrder: 0, createdAt: timestamp, updatedAt: timestamp, plannedBuyPrice: null, plannedSellPrice: null };
    let callbackId = 0;
    let loads = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string) => {
          if (command === "load_business_state") return {
            state: { lanes: [lane], cards: [card], settings: { autoRefreshEnabled: true, refreshIntervalMs: 15000 } }, legacyImported: false
          };
          if (command === "xueqiu_discussions") return {
            hasMore: false, posts: [{ id: "1", title: `讨论版本 ${++loads}`, text: "", author: "", createdAt: null }]
          };
          return [];
        }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
    });
  });
  await page.goto("/");
  await page.locator(".stock-card").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "雪球社区", exact: true }).click();
  const community = page.locator(".xueqiu-community-page");
  await expect(community.getByRole("heading", { name: "讨论版本 1" })).toBeVisible();
  await expect(community.getByRole("button", { name: "刷新", exact: true })).toHaveCount(0);
  await page.clock.fastForward(15000);
  await expect(community.getByRole("heading", { name: "讨论版本 2" })).toBeVisible();
});

test("automatically loads Eastmoney financial statements and keeps data on a partial refresh failure", async ({ page }) => {
  const dates = ["2025-12-31", "2025-09-30", "2025-06-30", "2024-12-31", "2023-12-31"];
  const requested: string[] = [];
  let failIncome = false;
  await page.route("https://datacenter-web.eastmoney.com/api/data/v1/get?*", async route => {
    const query = new URL(route.request().url()).searchParams;
    const name = query.get("reportName") ?? "";
    const security = query.get("filter")?.match(/"([^"]+)"/)?.[1];
    requested.push(name);
    if (failIncome && name === "RPT_F10_FINANCE_GINCOME") {
      await route.fulfill({ status: 503 });
      return;
    }
    const rows: Record<string, unknown>[] = dates.map((date, i) => {
      const revenue = [350, 250, 150, 120, 100][i] * 1e8;
      const assets = [430, 400, 340, 300, 250][i] * 1e8;
      const shared = { REPORT_DATE: date + " 00:00:00", CURRENCY: "CNY" };
      switch (name) {
        case "RPT_F10_FINANCE_GINCOME":
          return { ...shared, TOTAL_OPERATE_INCOME: revenue, OPERATE_COST: revenue / 2, PARENT_NETPROFIT: revenue / 10 };
        case "RPT_F10_FINANCE_GBALANCE":
          return { ...shared, TOTAL_ASSETS: assets, TOTAL_LIABILITIES: 100e8, TOTAL_EQUITY: assets - 100e8 };
        case "RPT_F10_FINANCE_GCASHFLOW":
          return { ...shared, NETCASH_OPERATE: revenue / 10, NETCASH_INVEST: -5e8, NETCASH_FINANCE: 0 };
        case "RPT_PCF10_ORIG_REPORT":
          return { ...shared, PUBLISH_SITUATIONS: i === 0 ? "AN202604250001234567" : null };
        default:
          return { COMPANY_TYPE: "4" };
      }
    });
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { success: true, result: { data: (name === "RPT_F10_PUBLIC_COMPANYTPYE" ? rows.slice(0, 1) : rows).map(row => ({ ...row, SECUCODE: security })) } }
    });
  });

  await page.goto("/");
  const card = page.locator(".stock-card").first();
  await expect(card).toBeVisible();
  const openFinancials = async () => {
    await card.click({ button: "right" });
    await page.getByRole("menuitem", { name: "查看详情", exact: true }).click();
    await page.getByRole("button", { name: "财务", exact: true }).click();
  };
  expect(requested).toHaveLength(0);
  await openFinancials();
  const panel = page.getByRole("region", { name: "财务数据", exact: true });
  const revenue = panel.getByRole("row", { name: /^营业收入/ });
  await expect(revenue.getByRole("cell")).toHaveText(["350.00", "120.00"]);
  await expect(panel.getByRole("link", { name: "财报原文" })).toHaveAttribute("href", /AN202604250001234567/);
  await expect(panel.locator('input[type="file"]')).toHaveCount(0);
  expect(requested).toHaveLength(5);

  await panel.getByRole("button", { name: "单季度" }).click();
  await expect(revenue.getByRole("cell")).toHaveText(["100.00", "—"]);
  await expect(panel.getByRole("region", { name: "指标趋势" })).toHaveCount(0);
  await panel.getByRole("button", { name: "趋势", exact: true }).click();
  await expect(panel.getByRole("region", { name: "三大报表" })).toHaveCount(0);
  await expect(panel.getByRole("combobox", { name: "报告期" })).toHaveCount(0);
  const trend = panel.getByRole("region", { name: "指标趋势" });
  await expect(trend.getByRole("listitem")).toHaveText(["100.002023", "120.002024", "350.002025"]);
  await trend.getByRole("combobox", { name: "对比期间" }).click();
  await page.getByRole("option", { name: "各年前三季度累计" }).click();
  await expect(trend.getByRole("listitem")).toHaveText(["250.002025"]);
  await trend.getByRole("combobox", { name: "对比期间" }).click();
  await page.getByRole("option", { name: "同年各季度" }).click();
  const yearChooser = trend.getByRole("combobox", { name: "年份" });
  await expect(yearChooser).toHaveText("2025");
  await expect(trend.getByRole("listitem")).toHaveText(["—Q1", "—Q2", "100.00Q3", "100.00Q4"]);
  await yearChooser.click();
  await page.getByRole("option", { name: "2024", exact: true }).click();
  await expect(trend.getByRole("listitem")).toHaveText(["—Q1", "—Q2", "—Q3", "—Q4"]);
  await panel.getByRole("button", { name: "财报", exact: true }).click();
  await expect(panel.getByRole("button", { name: "单季度" })).toHaveAttribute("aria-pressed", "true");
  const reportPeriod = panel.getByRole("combobox", { name: "报告期" });
  await expect(reportPeriod).toHaveClass("app-select-trigger");
  await reportPeriod.press("ArrowDown");
  await reportPeriod.press("ArrowDown");
  await reportPeriod.press("Enter");
  await expect(reportPeriod).toHaveText("2025 三季报");
  await expect(panel.getByText("统计区间 2025-07-01 – 2025-09-30")).toBeVisible();
  await panel.getByRole("button", { name: "资产负债表" }).click();
  const assets = panel.getByRole("row", { name: /^总资产/ }).getByRole("cell").first();
  await expect(assets).toHaveText("400.00");
  await panel.getByRole("button", { name: "年内累计" }).click();
  await expect(assets).toHaveText("400.00");
  await panel.getByRole("button", { name: "现金流量表" }).click();
  await expect(panel.getByRole("row", { name: /^投资活动现金流净额/ }).getByRole("cell").first()).toHaveText("-5.00");
  expect(requested).toHaveLength(5);

  await page.reload();
  await openFinancials();
  await expect(revenue.getByRole("cell")).toHaveText(["350.00", "120.00"]);
  expect(requested).toHaveLength(5);
  failIncome = true;
  await panel.getByRole("button", { name: "刷新财务数据" }).click();
  await expect(panel.getByText("刷新失败，以下报表显示上次取到的数据：利润表")).toBeVisible();
  await expect(revenue.getByRole("cell")).toHaveText(["350.00", "120.00"]);
  expect(requested).toHaveLength(10);
});

test("interprets the selected financial basis with linked evidence and a single model request", async ({ page }) => {
  await page.addInitScript(() => {
    const createdAt = "2026-11-01T00:00:00Z";
    const state = {
      lanes: [{ id: "watchlist", name: "自选", sortOrder: 0, createdAt, updatedAt: createdAt }],
      cards: [{ id: "stock", laneId: "watchlist", market: "SZ", symbol: "002463", name: "沪电股份", sortOrder: 0,
        createdAt, updatedAt: createdAt, plannedBuyPrice: 20, plannedSellPrice: null }],
      settings: { autoRefreshEnabled: false }
    };
    let callbackId = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string, args: { request?: { url?: string; evidence?: { id: string }[] } } = {}) => {
          if (command === "load_business_state") return { state, legacyImported: false };
          if (command === "check_ai_provider_status") return { status: "available" };
          if (command === "fetch_market_text" && args.request?.url?.includes("datacenter-web.eastmoney.com")) {
            const name = new URL(args.request.url).searchParams.get("reportName");
            const dates = ["2024-12-31", "2025-06-30", "2025-09-30", "2025-12-31"];
            const rows = dates.map((date, i) => ({
              SECUCODE: "002463.SZ", REPORT_DATE: date, CURRENCY: "CNY", COMPANY_TYPE: "4",
              TOTAL_OPERATE_INCOME: [20, 15, 25, 35][i] * 1e8, PARENT_NETPROFIT: (i + 1) * 1e8,
              OPERATE_COST: [10, 7, 12, 16][i] * 1e8, TOTAL_ASSETS: 40e8,
              TOTAL_LIABILITIES: 15e8, TOTAL_EQUITY: 25e8, NETCASH_OPERATE: 7e8,
              NETCASH_INVEST: -5e8, NETCASH_FINANCE: 0,
              PUBLISH_SITUATIONS: date === "2025-09-30" ? "AN202510280001234567" : null
            }));
            return { statusCode: 200, text: JSON.stringify({ success: true, result: { data: name?.endsWith("COMPANYTPYE") ? rows.slice(0, 1) : rows } }) };
          }
          if (command === "run_financial_ai_analysis") {
            const requests = JSON.parse(sessionStorage.getItem("financialAiRequests") ?? "[]");
            sessionStorage.setItem("financialAiRequests", JSON.stringify([...requests, args.request]));
            if (requests.length === 1) throw "invalidResponse";
            return { model: "fixture-model", observations: [{ text: "营收和利润均有增长。", evidenceIds: args.request?.evidence?.map(item => item.id) }] };
          }
          return [];
        }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
    });
  });

  await page.goto("/");
  await page.locator(".stock-card").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "查看详情", exact: true }).click();
  await page.getByRole("button", { name: "财务", exact: true }).click();
  const panel = page.getByRole("region", { name: "财务数据" });
  await expect(panel.getByRole("link", { name: "东方财富" })).toBeVisible();
  await panel.getByRole("combobox", { name: "报告期" }).click();
  await page.getByRole("option", { name: "2025 三季报", exact: true }).click();
  await panel.getByRole("button", { name: "单季度" }).click();
  const analysis = panel.getByRole("region", { name: "AI 解读" });
  const readRequests = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("financialAiRequests") ?? "[]"));
  expect(await readRequests()).toEqual([]);
  await analysis.getByRole("button", { name: "开始解读" }).click();
  await expect(analysis.getByText("营收和利润均有增长。")).toBeVisible();
  await analysis.getByText("查看解读依据").click();
  await expect(analysis.getByRole("link", { name: "财报原文" })).toHaveAttribute("href", /AN202510280001234567/);
  expect(await readRequests()).toEqual([{
    instrument: "CN:SZ:002463", outputLanguage: "zh-CN", scope: "report", basis: "quarter", evidence: [
      { id: "F1", end: "2025-09-30", revenue: 10, netProfit: 1, grossMargin: 50,
        operatingCashFlow: 0, revenueYoy: null, profitYoy: null }
    ]
  }]);
  await panel.getByRole("button", { name: "趋势", exact: true }).click();
  await expect(analysis.getByText("营收和利润均有增长。")).toHaveCount(0);
  await analysis.getByRole("button", { name: "开始解读" }).click();
  await expect(analysis.getByRole("alert")).toContainText("模型返回的解读格式或引用无效");
  await analysis.getByRole("button", { name: "开始解读" }).click();
  await expect(analysis.getByText("营收和利润均有增长。")).toBeVisible();
  const requests = await readRequests();
  expect(requests).toHaveLength(3);
  expect(requests[2]).toMatchObject({ scope: "trend", basis: "annual", evidence: [
    { end: "2024-12-31", revenue: 20, operatingCashFlow: null },
    { end: "2025-12-31", revenue: 35, revenueYoy: 75 }
  ] });
  await panel.getByRole("combobox", { name: "对比期间" }).click();
  await page.getByRole("option", { name: "同年各季度" }).click();
  await analysis.getByRole("button", { name: "开始解读" }).click();
  await expect(analysis.getByText("营收和利润均有增长。")).toBeVisible();
  expect((await readRequests())[3]).toMatchObject({ scope: "yearQuarters", basis: "quarter", evidence: [
    { end: "2025-09-30", revenue: 10, revenueYoy: null },
    { end: "2025-12-31", revenue: 10, revenueYoy: null }
  ] });
  await panel.getByRole("button", { name: "财报", exact: true }).click();
  await expect(analysis.getByText("营收和利润均有增长。")).toBeVisible();
  await expect(panel.getByRole("combobox", { name: "报告期" })).toHaveText("2025 三季报");
  expect(await readRequests()).toHaveLength(4);
});

test("opens the stock detail React flow from the card context menu", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".stock-card").first();
  await expect(card).toBeVisible();
  const laneScrollbar = page.locator(".lane-body .os-scrollbar-vertical.os-theme-stock-watch").first();
  await expect(laneScrollbar).toBeAttached();
  await card.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "查看详情", "信息汇总", "雪球社区", "复盘", "交给 Agent 研究",
    "交易与收益", "设置提醒", "置顶窗口", "删除股票"
  ]);
  await expect(menu.getByRole("separator")).toHaveCount(3);
  await page.getByRole("menuitem", { name: /查看详情|View details/ }).click();
  const detail = page.locator(".stock-detail-page");
  await expect(page.getByRole("dialog", { name: "查看详情" })).toHaveCount(0);
  await expect(page.locator(".stock-card").first()).toBeHidden();
  const summary = detail.getByRole("region", { name: "行情与计划信息" });
  await expect(summary.locator("dt")).toHaveText([
    "今开", "最高", "最低", "成交量", "成交额", "昨收", "计划买入价", "计划卖出价",
    "币种", "交易时间", "实时行情源", "状态", "更新时间"
  ]);
  await expect(detail.locator(".chart-intervals button")).toHaveText(["5分钟", "日K", "周K", "月K"]);
  const price = await summary.locator(".detail-quote-price").boundingBox();
  const fields = await summary.locator(".detail-quote-metrics").boundingBox();
  const metadata = summary.locator(".detail-quote-metadata");
  const metadataBox = await metadata.boundingBox();
  const intervals = await detail.locator(".chart-intervals").boundingBox();
  expect(fields!.x).toBeGreaterThan(price!.x + price!.width);
  expect(metadataBox!.x).toBeGreaterThan(fields!.x + fields!.width);
  expect(metadataBox!.y + metadataBox!.height).toBeCloseTo(fields!.y + fields!.height);
  await expect(metadata).toHaveCSS("font-size", "10px");
  expect(fields!.y + fields!.height).toBeLessThan(intervals!.y);
  await expect(detail.locator(".review-timeline-section")).toHaveCount(0);

  await page.setViewportSize({ width: 980, height: 680 });
  const compactFields = (await summary.locator(".detail-quote-metrics").boundingBox())!;
  const compactMetadata = (await metadata.boundingBox())!;
  const compactSummary = (await summary.boundingBox())!;
  expect(compactMetadata.y).toBeGreaterThan(compactFields.y + compactFields.height);
  expect(compactMetadata.x + compactMetadata.width).toBeCloseTo(compactSummary.x + compactSummary.width);
  const items = await metadata.locator("div").evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top));
  expect(new Set(items).size).toBe(1);
  const chart = detail.getByRole("region", { name: "K 线图" });
  const analysis = detail.getByRole("region", { name: /^技术分析/ });
  const levels = analysis.locator(".technical-level-grid");
  await expect(analysis.getByRole("heading", { name: "关键价位" })).toBeVisible();
  const plannedPrice = levels.locator("div").filter({ hasText: "计划买入价" });
  const priceLabel = (await plannedPrice.locator("dt").boundingBox())!;
  const priceValue = (await plannedPrice.locator("dd").first().boundingBox())!;
  expect(priceValue.y).toBeGreaterThanOrEqual(priceLabel.y + priceLabel.height);
  const indicators = analysis.locator(".technical-indicators");
  expect(await indicators.evaluate(node => (node as HTMLDetailsElement).open)).toBe(false);
  await indicators.locator("summary").click();
  await expect(indicators.locator(".technical-indicator-grid")).toBeVisible();
  expect(await analysis.evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
  await indicators.locator("summary").click();
  await analysis.evaluate(panel => { panel.scrollTop = 0; });
  await chart.hover();
  const scrollbarStyles = await analysis.evaluate(panel => {
    const root = document.documentElement;
    const originalTheme = root.dataset.theme;
    const laneScrollbar = document.querySelector(".lane-body .os-scrollbar-vertical.os-theme-stock-watch")!;
    const laneHandle = laneScrollbar.querySelector(".os-scrollbar-handle")!;
    const styles = ["light", "dark"].map(theme => {
      root.dataset.theme = theme;
      const lane = getComputedStyle(laneHandle);
      const thumb = getComputedStyle(panel, "::-webkit-scrollbar-thumb");
      const bar = getComputedStyle(panel, "::-webkit-scrollbar");
      return {
        laneColor: lane.backgroundColor,
        laneRadius: lane.borderTopLeftRadius,
        laneWidth: getComputedStyle(laneScrollbar).getPropertyValue("--os-size").trim(),
        color: thumb.backgroundColor,
        radius: thumb.borderTopLeftRadius,
        width: bar.width,
        height: bar.height
      };
    });
    if (originalTheme) root.dataset.theme = originalTheme;
    else delete root.dataset.theme;
    return styles;
  });
  for (const style of scrollbarStyles) {
    expect(style.color).toBe(style.laneColor);
    expect(style.radius).toBe(style.laneRadius);
    expect(style.width).toBe(style.laneWidth);
    expect(style.height).toBe(style.laneWidth);
  }
  expect(scrollbarStyles[0].color).not.toBe(scrollbarStyles[1].color);
  const slider = chart.getByRole("slider", { name: "浏览历史 K 线" });
  await expect(slider).toBeInViewport({ ratio: 1 });
  await expect(chart.getByRole("toolbar", { name: "画线工具" })).toHaveCount(0);
  const frame = (await chart.locator(".kline-frame").boundingBox())!;
  const plotBox = (await chart.locator(".technical-kline-chart").boundingBox())!;
  expect(plotBox.width).toBeCloseTo(frame.width - 2);
  const chartBox = (await chart.boundingBox())!;
  const analysisBox = (await analysis.boundingBox())!;
  expect(chartBox.width / analysisBox.width).toBeCloseTo(2);
  expect(chartBox.y).toBe(analysisBox.y);
  expect(chartBox.x + chartBox.width).toBeLessThan(analysisBox.x);
  await analysis.hover();
  await page.mouse.wheel(0, 500);
  await expect.poll(() => analysis.evaluate(panel => panel.scrollTop)).toBeGreaterThan(0);
  expect(await detail.locator(".stock-detail-content").evaluate(content => content.scrollHeight - content.clientHeight)).toBe(0);
  expect(await chart.boundingBox()).toEqual(chartBox);
});

test("switches and remembers the company information source", async ({ page }) => {
  await page.goto("/");
  const openInformation = async () => {
    await page.locator(".stock-card").first().click({ button: "right" });
    const menu = page.getByRole("menu").getByRole("menuitem");
    await expect(menu.last()).toHaveText("删除股票");
    await page.getByRole("menuitem", { name: "信息汇总", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "查看详情" })).toBeHidden();
    await expect(page.locator(".company-information-page .stock-page-header h1")).toBeVisible();
    for (const name of ["新闻资讯", "公司公告", "研究报告"]) {
      await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
    }
    return page.getByRole("combobox", { name: "公司资料来源" });
  };
  const source = await openInformation();
  await expect(source).toHaveText("新浪财经");
  await source.click();
  await page.getByRole("option", { name: "东方财富" }).click();
  await expect(source).toHaveText("东方财富");
  await expect(source.locator("img")).toHaveAttribute("src", "/market-logos/eastmoney.png");
  await source.click();
  await page.getByRole("option", { name: "腾讯财经" }).click();
  await expect(source).toHaveText("腾讯财经");
  await expect(source.locator("img")).toHaveAttribute("src", "/market-logos/tencent.png");
  await source.click();
  await page.getByRole("option", { name: "同花顺" }).click();
  await expect(source).toHaveText("同花顺");
  await expect(source.locator("img")).toHaveAttribute("src", "/market-logos/tonghuashun.png");
  await page.getByRole("button", { name: "返回股票看板" }).click();
  await expect(page.locator(".stock-card").first()).toBeVisible();
  await expect(page.locator(".company-information-page")).toHaveCount(0);
  await page.reload();
  await expect(await openInformation()).toHaveText("同花顺");
});

for (const autoRefreshEnabled of [true, false]) {
  test(`company information follows ${autoRefreshEnabled ? "automatic" : "manual"} refresh settings`, async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(autoRefreshEnabled => {
      const createdAt = "2026-11-01T00:00:00Z";
      const state = {
        lanes: [{ id: "watchlist", name: "自选", sortOrder: 0, createdAt, updatedAt: createdAt }],
        cards: [{ id: "stock", laneId: "watchlist", market: "SZ", symbol: "002463", name: "沪电股份", sortOrder: 0,
          createdAt, updatedAt: createdAt, plannedBuyPrice: null, plannedSellPrice: null }],
        settings: { autoRefreshEnabled, refreshIntervalMs: 15000 }
      };
      let newsLoads = 0;
      let callbackId = 0;
      if (!autoRefreshEnabled && !sessionStorage.getItem("informationTestLegacySeeded")) {
        localStorage.setItem("stock-watch-copilot:information-marks:v1:SZ:002463",
          JSON.stringify({ legacy: { label: "positive", reason: "原有标记" } }));
        sessionStorage.setItem("informationTestLegacySeeded", "1");
      }
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: "main" } },
          transformCallback: () => ++callbackId,
          invoke: async (command: string, args?: {
            request?: { url?: string; items?: Array<{ kind: string; title: string }> };
            url?: string;
            marks?: Record<string, { label: string; reason: string }>;
          }) => {
            if (command === "load_business_state") return { state, legacyImported: false };
            if (command === "plugin:opener|open_url") sessionStorage.setItem("informationTestExternalUrl", args?.url ?? "");
            if (command === "sync_company_information_marks") {
              const saved = JSON.parse(sessionStorage.getItem("informationTestDatabase") ?? "{}");
              const merged = { ...args?.marks, ...saved };
              sessionStorage.setItem("informationTestDatabase", JSON.stringify(merged));
              return merged;
            }
            if (command === "mark_company_information") {
              const items = args?.request?.items ?? [];
              const previous = JSON.parse(sessionStorage.getItem("informationMarkRequests") ?? "[]") as string[][];
              sessionStorage.setItem("informationMarkRequests", JSON.stringify([...previous, items.map(item => item.title)]));
              return items.map((item, id) => ({
                id,
                label: item.kind === "companyAnnouncement" ? "negative"
                  : item.kind === "researchReport" ? "neutral"
                  : item.title.startsWith("资讯版本") ? "positive" : null,
                reason: "判断依据示例"
              }));
            }
            if (command === "fetch_market_text") {
              const url = args?.request?.url ?? "";
              if (url.includes("vCB_AllNewsStock")) {
                const moreNews = Array.from({ length: 19 }, (_, index) =>
                  `2026-11-19&nbsp;<a href="https://finance.sina.com.cn/${index}">资讯长标题 ${index} ${"公司经营情况与行业动态".repeat(18)}</a>`).join("\n");
                return { statusCode: 200, text: `个股相关资讯2026-11-20&nbsp;15:16&nbsp;<a href="https://finance.sina.com.cn/a">资讯版本 ${++newsLoads}</a>\n${moreNews}` };
              }
              if (url.includes("vCB_AllBulletin")) {
                return { statusCode: 200, text: '快速通道2026-11-20&nbsp;<a href="https://vip.stock.finance.sina.com.cn/a">公告示例</a>' };
              }
              if (url.includes("vReport_List")) {
                return { statusCode: 200, text: '发布日期<table><tr><td>1</td><td><a href="https://stock.finance.sina.com.cn/report/a">研报示例</a></td><td>公司报告</td><td>2026-11-20</td><td>测试证券</td><td>研究员</td></tr></table>' };
              }
            }
            return [];
          }
        },
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
      });
    }, autoRefreshEnabled);

    await page.goto("/");
    await page.locator(".stock-card").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "信息汇总", exact: true }).click();
    const content = page.locator(".company-information-page");
    const news = content.getByRole("region", { name: "新闻资讯", exact: true });
    const announcements = content.getByRole("region", { name: "公司公告", exact: true });
    const reports = content.getByRole("region", { name: "研究报告", exact: true });
    await expect(content.getByText("资讯版本 1")).toBeVisible();
    await expect(announcements.getByText("公告示例")).toBeVisible();
    await expect(reports.getByText("研报示例")).toBeVisible();
    await expect(content.getByRole("heading", { name: "沪电股份" })).toBeVisible();
    await expect(content.getByText("SZ 002463 · 信息汇总")).toBeVisible();
    const header = content.locator(".stock-page-header");
    const markButton = header.getByRole("button", { name: "AI 标记", exact: true });
    await expect(markButton).toHaveAttribute("title", "AI 标记");
    await expect(markButton.locator("svg")).toBeVisible();
    await expect(markButton).toHaveText("");
    const iconBox = (await markButton.boundingBox())!;
    const providerBox = (await header.getByRole("combobox", { name: "公司资料来源" }).boundingBox())!;
    expect(iconBox.x + iconBox.width).toBeLessThan(providerBox.x);
    expect(iconBox.y + iconBox.height / 2).toBeCloseTo(providerBox.y + providerBox.height / 2, 0);
    const refresh = content.getByRole("button", { name: "刷新", exact: true });
    if (autoRefreshEnabled) {
      await expect(refresh).toHaveCount(0);
      await page.clock.fastForward(15000);
    } else {
      await page.clock.fastForward(15000);
      await expect(content.getByText("资讯版本 1")).toBeVisible();
      await refresh.click();
    }
    await expect(content.getByText("资讯版本 2")).toBeVisible();
    if (!autoRefreshEnabled) {
      const unmarked = news.getByRole("img", { name: "未分析" }).first();
      await expect(unmarked).toHaveClass("information-mark unmarked");
      await expect(unmarked).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await markButton.click();
      const positive = news.getByRole("img", { name: "正面", exact: true });
      await expect(positive).toHaveClass("information-mark positive");
      await expect(positive).toHaveAttribute("title", /判断依据示例/);
      await expect(announcements.getByRole("img", { name: "负面" })).toHaveClass("information-mark negative");
      const neutral = reports.getByRole("img", { name: "中", exact: true });
      await expect(neutral).toHaveClass("information-mark neutral");
      await expect(neutral).toHaveCSS("background-color", "rgb(146, 146, 146)");
      await expect(markButton).toBeEnabled();
      await markButton.click();
      const requests = await page.evaluate(() => JSON.parse(sessionStorage.getItem("informationMarkRequests") ?? "[]") as string[][]);
      expect(requests).toHaveLength(3);
      expect(requests[2]).toHaveLength(19);
      for (const title of ["资讯版本 2", "公告示例", "研报示例"]) {
        expect(requests.flat().filter(item => item === title)).toHaveLength(1);
      }
      const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("informationTestDatabase") ?? "{}"));
      expect(Object.keys(saved)).toHaveLength(4);
      expect(saved.legacy).toEqual({ label: "positive", reason: "原有标记" });
      expect(await page.evaluate(() => localStorage.getItem("stock-watch-copilot:information-marks:v1:SZ:002463"))).toBeNull();
    }
    if (autoRefreshEnabled) {
      const boxes = await Promise.all([news, announcements, reports].map(column => column.boundingBox()));
      expect(boxes[0]!.width).toBeCloseTo(boxes[1]!.width, 0);
      expect(boxes[1]!.width).toBeCloseTo(boxes[2]!.width, 0);
      expect(boxes[0]!.y).toBe(boxes[2]!.y);
      expect(boxes[0]!.x + boxes[0]!.width).toBeLessThan(boxes[1]!.x);
      expect(boxes[1]!.x + boxes[1]!.width).toBeLessThan(boxes[2]!.x);
      const title = news.getByText(/^资讯长标题 0 /);
      await expect(title).toHaveCSS("-webkit-line-clamp", "3");
      const newsList = news.locator(".company-information-scroll");
      await newsList.hover();
      await page.mouse.wheel(0, 500);
      await expect.poll(() => newsList.evaluate(list => list.scrollTop)).toBeGreaterThan(0);
      for (const column of [announcements, reports]) {
        expect(await column.locator(".company-information-scroll").evaluate(list => list.scrollTop)).toBe(0);
      }
    }
    await announcements.getByRole("button", { name: "查看全部" }).click();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("informationTestExternalUrl")))
      .toContain("vCB_AllBulletin");
    await content.getByRole("button", { name: "返回股票看板" }).click();
    await page.clock.fastForward(30000);
    await page.locator(".stock-card").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "信息汇总", exact: true }).click();
    await expect(content.getByText("资讯版本 3")).toBeVisible();
    if (!autoRefreshEnabled) {
      await page.reload();
      await page.locator(".stock-card").first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "信息汇总", exact: true }).click();
      await expect(announcements.getByRole("img", { name: "负面" })).toBeVisible();
      await expect(reports.getByRole("img", { name: "中", exact: true })).toBeVisible();
      await expect(news.getByRole("img", { name: "未分析" }).first()).toBeVisible();
    }
  });

  test(`stock details follow ${autoRefreshEnabled ? "automatic" : "manual"} refresh without clearing the pinned candle`, async ({ page }) => {
    await page.clock.install({ time: new Date("2026-11-20T02:24:00Z") });
    await page.addInitScript(autoRefreshEnabled => {
      const createdAt = "2026-11-01T00:00:00Z";
      const state = {
        lanes: [{ id: "watchlist", name: "自选", sortOrder: 0, createdAt, updatedAt: createdAt }],
        cards: [{ id: "stock", laneId: "watchlist", market: "SZ", symbol: "002463", name: "沪电股份", sortOrder: 0,
          createdAt, updatedAt: createdAt, plannedBuyPrice: null, plannedSellPrice: null }],
        settings: { autoRefreshEnabled, refreshIntervalMs: 15000 }
      };
      let callbackId = 0;
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: "main" } },
          transformCallback: () => ++callbackId,
          invoke: async (command: string) => command === "load_business_state" ? { state, legacyImported: false } : []
        },
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }
      });
    }, autoRefreshEnabled);
    await page.goto("/");
    await page.locator(".stock-card").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "查看详情", exact: true }).click();
    const details = page.locator(".stock-detail-page");
    const currentBar = details.locator(".chart-time-label").last();
    await expect(currentBar).toBeVisible();
    const originalTime = await currentBar.textContent();
    await details.locator(".candle-hit-area").nth(20).click();
    const pinnedDate = details.locator(".chart-tooltip .tooltip-value").first();
    await expect(pinnedDate).toBeVisible();
    const originalPinnedDate = await pinnedDate.textContent();

    await page.clock.fastForward(120000);
    if (!autoRefreshEnabled) {
      await expect(currentBar).toHaveText(originalTime!);
      await details.getByRole("button", { name: "刷新", exact: true }).click();
    }
    await expect(currentBar).not.toHaveText(originalTime!);
    await expect(pinnedDate).toHaveText(originalPinnedDate!);
    await details.getByRole("button", { name: "返回股票看板" }).click();
    await expect(details).toHaveCount(0);
    await expect(page.locator(".stock-card").first()).toBeVisible();
  });
}

test("opens the stock review page and note editor from the card menu", async ({ page }) => {
  await page.goto("/");
  await page.locator(".stock-card").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "复盘", exact: true }).click();
  await expect(page.locator(".stock-review-page .review-note-editor textarea")).toBeVisible();
  await expect(page.locator(".stock-detail-page")).toHaveCount(0);
  await page.getByRole("button", { name: "返回股票看板" }).click();
  await expect(page.locator(".stock-card").first()).toBeVisible();
  await expect(page.locator(".stock-review-page")).toHaveCount(0);
});

test("saves a Xueqiu post and personal note to the stock review", async ({ page }) => {
  await page.addInitScript(() => {
    const timestamp = "2026-11-23T10:00:00Z";
    const lane = { id: "watchlist", name: "自选", sortOrder: 0, createdAt: timestamp, updatedAt: timestamp };
    const card = { id: "stock", laneId: lane.id, market: "SZ", symbol: "002463", name: "沪电股份",
      sortOrder: 0, createdAt: timestamp, updatedAt: timestamp, plannedBuyPrice: null, plannedSellPrice: null };
    let callbackId = 0;
    let rejectFirstSave = true;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string, args?: { note?: { id: string; stockCardId: string; content: string; tags: string[]; occurredAt: string }; url?: string }) => {
          if (command === "load_business_state") return { state: { lanes: [lane], cards: [card], settings: {} }, legacyImported: false };
          if (command === "load_quote_cache") return [];
          if (command === "sync_company_information_marks") return {};
          if (command === "save_stock_review_note") {
            if (rejectFirstSave) { rejectFirstSave = false; throw new Error("First write failed"); }
            sessionStorage.setItem("xueqiu-review-note", JSON.stringify(args?.note));
            return args?.note;
          }
          if (command === "load_stock_timeline") {
            const note = JSON.parse(sessionStorage.getItem("xueqiu-review-note") ?? "null");
            return { items: note ? [{ ...note, sourceId: note.id, sourceType: "review_note", detailParams: { content: note.content } }] : [], nextCursor: null };
          }
          if (command === "xueqiu_discussions") return { posts: [], hasMore: false };
          if (command === "xueqiu_post") return { id: "456", title: "雪球原帖示例", text: "原帖正文", author: "", createdAt: null };
          return [];
        },
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
    });
  });
  await page.goto("/");
  await page.locator(".stock-card").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "雪球社区", exact: true }).click();
  await page.getByRole("button", { name: "保存雪球线索" }).click();
  const dialog = page.getByRole("dialog", { name: "保存雪球线索" });
  const post = dialog.getByLabel("雪球帖子链接");
  const save = dialog.getByRole("button", { name: "保存到复盘" });
  await post.fill("https://xueqiu.com.example.org/123/456");
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("请输入雪球帖子的完整链接。");
  await post.fill("https://xueqiu.com/123/456?from=share");
  await dialog.getByLabel("个人备注（可选）").fill("核对下一次财报");
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("保存失败，请重试。");
  await expect(dialog.getByLabel("个人备注（可选）")).toHaveValue("核对下一次财报");
  await save.click();
  await expect(page.locator(".stock-review-page").getByText("核对下一次财报")).toBeVisible();
  await page.getByRole("button", { name: "查看雪球原帖" }).click();
  await expect(page.getByRole("dialog", { name: "查看雪球原帖" }).getByText("原帖正文")).toBeVisible();
});

test("opens chart analysis inside stock details and pins and releases its chart overlay", async ({ page }) => {
  await page.goto("/");
  await page.locator(".stock-card").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "查看详情", exact: true }).click();
  const analysis = page.locator(".stock-detail-page");
  await expect(analysis.locator(".chart-intervals button")).toHaveText(["5分钟", "日K", "周K", "月K"]);
  await analysis.getByRole("button", { name: "周K", exact: true }).click();
  await expect(analysis.getByText("技术分析 · 1w", { exact: true })).toBeVisible();
  await expect(analysis.locator(".chart-time-label").first()).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  await analysis.getByRole("button", { name: "月K", exact: true }).click();
  await expect(analysis.getByText("技术分析 · 1mo", { exact: true })).toBeVisible();
  await expect(analysis.locator(".chart-time-label").first()).toHaveText(/^\d{4}-\d{2}$/);
  const candle = analysis.locator(".candle-hit-area").first();
  await expect(candle).toBeVisible();
  await candle.click();
  await expect(page.locator(".candle-pin-highlight")).toBeVisible();
  const indicatorTrigger = analysis.getByRole("button", { name: "指标", exact: true });
  await indicatorTrigger.click();
  const indicatorPanel = analysis.getByRole("group", { name: "指标", exact: true });
  const themeColors = await indicatorPanel.evaluate(panel => {
    const root = document.documentElement;
    const originalTheme = root.dataset.theme;
    const tooltip = document.querySelector(".chart-tooltip rect")!;
    const colors = ["light", "dark"].map(theme => {
      root.dataset.theme = theme;
      return { panel: getComputedStyle(panel).backgroundColor, tooltip: getComputedStyle(tooltip).fill };
    });
    if (originalTheme) root.dataset.theme = originalTheme;
    else delete root.dataset.theme;
    return colors;
  });
  expect(themeColors[0].panel).toBe(themeColors[0].tooltip);
  expect(themeColors[1].panel).toBe(themeColors[1].tooltip);
  expect(themeColors[0].panel).not.toBe(themeColors[1].panel);
  await page.keyboard.press("Escape");
  await expect(indicatorTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".candle-pin-highlight")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".candle-pin-highlight")).toHaveCount(0);
  await expect(analysis).toBeVisible();
  await analysis.getByRole("button", { name: "返回股票看板", exact: true }).click();
  await expect(analysis).toHaveCount(0);
  await expect(page.locator(".stock-card").first()).toBeVisible();
});

test("zooms, pans, changes chart style and toggles indicators", async ({ page }) => {
  await page.goto("/");
  const analysis = page.locator(".stock-detail-page");
  async function openDailyChart() {
    await page.locator(".stock-card").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "查看详情", exact: true }).click();
    await analysis.getByRole("button", { name: "日K", exact: true }).click();
    await expect(analysis.locator(".candle")).toHaveCount(60);
  }
  await openDailyChart();
  const plot = analysis.locator(".technical-kline-chart");
  await plot.hover({ position: { x: 320, y: 100 } });
  await page.mouse.wheel(0, 180);
  await expect(analysis.locator(".candle")).toHaveCount(71);
  const dateBeforeDrag = await analysis.locator(".chart-time-label").first().textContent();
  const plotBounds = await plot.boundingBox();
  expect(plotBounds).toBeTruthy();
  await page.mouse.move(plotBounds!.x + 320, plotBounds!.y + 100);
  await page.mouse.down();
  await page.mouse.move(plotBounds!.x + 460, plotBounds!.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect(analysis.locator(".chart-time-label").first()).not.toHaveText(dateBeforeDrag!);
  await analysis.getByRole("button", { name: "重置视图" }).click();
  await analysis.getByRole("button", { name: "缩小图表" }).click();
  await expect(analysis.locator(".candle")).toHaveCount(75);
  const firstDate = await analysis.locator(".chart-time-label").first().textContent();
  const history = analysis.getByRole("slider", { name: "浏览历史 K 线" });
  await history.press("Home");
  await expect(analysis.locator(".chart-time-label").first()).not.toHaveText(firstDate!);
  await analysis.getByRole("button", { name: "重置视图" }).click();
  await expect(analysis.locator(".candle")).toHaveCount(60);

  const latestStart = Number(await history.inputValue());
  const body = analysis.locator(".candle-body").first();
  const initialWidth = Number(await body.getAttribute("width"));
  await plot.hover({ position: { x: 320, y: 100 } });
  await page.mouse.wheel(-220, 4);
  await expect.poll(async () => Number(await history.inputValue())).toBeLessThan(latestStart);
  const earlierStart = Number(await history.inputValue());
  await expect(analysis.locator(".candle")).toHaveCount(60);
  await page.mouse.wheel(220, 0);
  await expect.poll(async () => Number(await history.inputValue())).toBeGreaterThan(earlierStart);
  await expect(analysis.locator(".candle")).toHaveCount(60);
  await page.mouse.wheel(0, -180);
  await expect(analysis.locator(".candle")).toHaveCount(51);
  expect(Number(await body.getAttribute("width"))).toBeCloseTo(initialWidth * 60 / 51);
  await analysis.getByRole("button", { name: "重置视图" }).click();

  await analysis.getByRole("button", { name: "蜡烛图", exact: true }).click();
  const styles = analysis.getByRole("group", { name: "图表样式" });
  await expect(styles.getByRole("button", { name: "蜡烛图", exact: true })).toHaveAttribute("aria-pressed", "true");
  await styles.getByRole("button", { name: "收盘线", exact: true }).click();
  await expect(analysis.locator(".chart-close-line")).toBeVisible();
  await analysis.getByRole("button", { name: "收盘线", exact: true }).click();
  await styles.getByRole("button", { name: "蜡烛图", exact: true }).click();
  const indicatorTrigger = analysis.getByRole("button", { name: "指标", exact: true });
  await indicatorTrigger.click();
  const macd = analysis.getByRole("button", { name: "MACD", exact: true });
  await expect(macd).toHaveAttribute("aria-pressed", "true");
  const selectedBackground = await macd.evaluate(button => getComputedStyle(button).backgroundColor);
  await macd.click();
  await expect(macd).toHaveAttribute("aria-pressed", "false");
  await expect(macd).not.toHaveCSS("background-color", selectedBackground);
  await expect(analysis.locator(".indicator-line.macd-dif")).toHaveCount(0);
  await indicatorTrigger.click();

  await analysis.getByRole("button", { name: "周K", exact: true }).click();
  await expect(analysis.locator(".candle").first()).toBeVisible();
  await analysis.getByRole("button", { name: "日K", exact: true }).click();
  await expect(analysis.locator(".candle")).toHaveCount(60);
});


test("keeps stock title and icons above quote, code and chart", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".stock-card").first();
  await expect(card.locator(".stock-primary > .stock-sparkline")).toBeVisible();
  const geometry = await card.evaluate(el => {
    const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect().toJSON();
    return { title: rect(".stock-top"), value: rect(".stock-value"), code: rect(".symbol"), chart: rect(".stock-sparkline") };
  });
  expect(geometry.value.top).toBeGreaterThanOrEqual(geometry.title.bottom);
  expect(geometry.code.top).toBeGreaterThanOrEqual(geometry.value.bottom);
  expect(geometry.chart.top).toBeGreaterThanOrEqual(geometry.title.bottom);
  expect(geometry.chart.left).toBeGreaterThanOrEqual(geometry.value.right);
});

test("opens a right-hand stock overview without shifting the board", async ({ page }) => {
  await openBoardInTheme(page, "light");
  const cards = page.locator(".board .stock-card");
  const first = cards.first();
  const drawer = page.locator("#stock-quick-view");
  await expect(drawer).toBeHidden();
  const before = await first.boundingBox();
  await first.press("Enter");
  const back = drawer.getByRole("button", { name: "收起股票速览" });
  await expect(back).toBeFocused();
  expect(await first.boundingBox()).toEqual(before);
  await cards.nth(1).locator(".stock-name").click();
  await expect(drawer.getByRole("heading", { level: 2 })).toHaveText(await cards.nth(1).locator(".stock-name").innerText());
  await drawer.getByRole("button", { name: "更多卡片操作" }).click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeVisible();
  await back.click();
  await expect(drawer).toBeHidden();
  await expect(cards.nth(1)).toBeFocused();
});
