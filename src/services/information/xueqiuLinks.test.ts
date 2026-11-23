import { expect, it } from "vitest";
import { normalizeExternalUrl } from "./externalUrl";
import { normalizeXueqiuPostUrl, xueqiuDiscussionUrl, xueqiuHotStocksUrl, xueqiuWebsiteUrl } from "./xueqiuLinks";

it("opens only supported public Xueqiu pages through the desktop URL validator", () => {
  const discussion = xueqiuDiscussionUrl({ market: "SZ", symbol: "002463" });
  expect(discussion).toBe("https://www.xueqiu.com/S/SZ002463/hots");
  expect(xueqiuDiscussionUrl({ market: "US", symbol: "AAPL" })).toBeNull();
  expect(xueqiuDiscussionUrl({ market: "SH", symbol: "600519/foo" })).toBeNull();

  for (const href of [discussion, xueqiuHotStocksUrl, xueqiuWebsiteUrl]) {
    expect(normalizeExternalUrl(href, xueqiuWebsiteUrl)).toBe(href);
  }
  expect(normalizeExternalUrl("/account", xueqiuWebsiteUrl)).toBeNull();
  expect(normalizeExternalUrl("/S/SZ002463/hots?tracking=1", xueqiuWebsiteUrl)).toBeNull();
});

it("canonicalizes post links and drops tracking information", () => {
  expect(normalizeXueqiuPostUrl("https://xueqiu.com/123/456?from=share#comments"))
    .toBe("https://www.xueqiu.com/123/456");
  expect(normalizeXueqiuPostUrl("https://www.xueqiu.com/S/SZ002463/456"))
    .toBe("https://www.xueqiu.com/S/SZ002463/456");
  for (const url of [
    "http://xueqiu.com/123/456",
    "https://xueqiu.com.example.org/123/456",
    "https://user@xueqiu.com/123/456",
    "https://xueqiu.com/account",
    "https://xueqiu.com/S/SZ002463/hots",
  ]) {
    expect(normalizeXueqiuPostUrl(url)).toBeNull();
  }
});
