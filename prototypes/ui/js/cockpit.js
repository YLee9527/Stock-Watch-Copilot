(function () {
  const path = location.pathname.split("/").pop() || "index.html";
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.getAttribute("href").endsWith(path)) link.classList.add("active");
  });

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const group = button.closest("[data-filter-group]");
      if (!group) return;
      group.querySelectorAll("[data-filter]").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      const value = button.dataset.filter;
      document.querySelectorAll("[data-status]").forEach((row) => {
        row.hidden = value !== "all" && row.dataset.status !== value;
      });
    });
  });

  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = button.dataset.tab;
      const scope = button.closest("[data-tabs-root]") || document;
      scope.querySelectorAll("[data-tab]").forEach((item) => item.classList.toggle("active", item === button));
      scope.querySelectorAll("[data-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.panel !== target;
      });
    });
  });

  document.querySelectorAll("[data-watch-row]").forEach((row) => {
    row.addEventListener("click", () => {
      document.querySelectorAll("[data-watch-row]").forEach((item) => item.classList.remove("selected"));
      row.classList.add("selected");
      const insightName = document.getElementById("insight-name");
      const insightText = document.getElementById("insight-text");
      if (insightName) insightName.textContent = row.dataset.name || "选中标的";
      if (insightText) insightText.textContent = row.dataset.insight || "AI 将根据异动、分组强度、计划偏离和风险标签生成研究说明。";
    });
  });

  document.querySelectorAll("[data-toggle]").forEach((toggle) => {
    toggle.addEventListener("click", () => {
      toggle.classList.toggle("on");
      toggle.setAttribute("aria-pressed", toggle.classList.contains("on") ? "true" : "false");
    });
  });

  document.querySelectorAll("[data-test-provider]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest(".provider-row");
      const label = row && row.querySelector("[data-provider-state]");
      button.textContent = "Testing";
      setTimeout(() => {
        button.textContent = "Retest";
        if (label) label.textContent = "Connected · 42ms";
      }, 450);
    });
  });
})();
