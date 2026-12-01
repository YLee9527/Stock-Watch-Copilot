"use strict";

// 固定的示例行情序列。时间戳表示样本的行情时间，不使用设备时钟冒充报价时间。
const intervalMs = 3000;
const baseQuotes = catalog.map(stock => ({
  stock, price: stock.price, previousClose: stock.price / (1 + stock.pct / 100)
}));
const ticks = [0, 1, -1, 2, 1, 0, -2, -1];
let frame = 0;
let timer = null;
function quoteTime() {
  const seconds = (10 * 3600 + frame * intervalMs / 1000) % 86400;
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
}
function advanceQuotes() {
  if (document.hidden) return;
  frame++;
  baseQuotes.forEach(({stock, price: initial, previousClose}, index) => {
    stock.price = Number((initial + ticks[frame % ticks.length] * (index + 1) / 100).toFixed(2));
    stock.pct = (stock.price / previousClose - 1) * 100;
  });
  // 仅更新报价，保留开着的文章、筛选、键盘焦点和滚动位置。
  document.querySelectorAll("[data-quote]").forEach(node => {
    const stock = byId[node.dataset.quote];
    node.querySelector("strong").textContent = price(stock.price);
    const change = node.querySelector("b");
    change.textContent = delta(stock);
    change.className = color(stock);
  });
  updateReplayTime();
}
function updateReplayTime() {
  document.querySelector(".brand span").textContent = `示例回放 · 3 秒 · ${quoteTime()}`;
}
function startReplay() {
  if (!document.hidden && timer === null) timer = setInterval(advanceQuotes,intervalMs);
}
function stopReplay() {
  clearInterval(timer);
  timer = null;
}
document.addEventListener("visibilitychange",() => document.hidden ? stopReplay() : startReplay());
window.addEventListener("pagehide",stopReplay);
window.addEventListener("pageshow",startReplay);
updateReplayTime();
startReplay();

function openWidgetPreview() {
  const list = cards();
  const focus = list.find(s => s.id === state.focus) ?? list[0];
  const stocks = focus ? [focus, ...list.filter(s => s.id !== focus.id)].slice(0,3) : [];
  const time = quoteTime();
  const empty = '<p class="muted">先在看板添加股票</p>';
  const small = focus ? `<button class="widget-stock" data-act="open-stock" data-id="${focus.id}">
      <strong>${focus.name}</strong><small>${focus.market} · ${focus.id}</small>
      <b class="widget-price">${price(focus.price)}</b><b class="${color(focus)}">${delta(focus)}</b></button>` : empty;
  const medium = stocks.map(s => `<button class="widget-line" data-act="open-stock" data-id="${s.id}">
      <strong>${s.name}</strong><span>${price(s.price)}</span><b class="${color(s)}">${delta(s)}</b></button>`).join("") || empty;
  showSheet("widgets","小组件预览",`<section class="widget-sample small"><h3>重点自选</h3>${small}<small>快照 · ${time}</small></section>
    <section class="widget-sample medium"><h3>自选看板</h3>${medium}<small>快照 · ${time}</small></section>
    <p class="widget-note">主屏幕行情由 iOS 安排更新。轻点股票可进入应用，查看每 3 秒更新的前台示例行情。</p>`);
}
