(() => {
  if (window.top !== window || location.pathname !== "/" ||
      !["https://www.xueqiu.com", "https://xueqiu.com"].includes(location.origin)) return;

  const banner = '#app [class*="index_header_banner_wrap_"]';
  const slot = `${banner} > [class*="newLogin_modal__login__"]`;
  const panel = `${slot} > #modal__login__main`;
  // Scope all styles to the known homepage layout. A different page or
  // changed layout keeps the website's original appearance.
  const root = `html:has(${panel} form)`;

  function applyLayout() {
    const style = document.createElement("style");
    style.textContent = `
      ${root} { background: #f3f6fa !important; }
      ${root} > body {
        background: transparent !important;
        min-width: 0 !important;
        margin: 0 !important;
      }
      ${root} #app :is([class*="Header_nav_"], [class*="AnonymousHome_banner-seo-logo_"],
        [class*="AnonymousHome_container_"], [class*="BackToTop_go-to-top_"], [class*="footer_footer_"]),
      ${root} ${banner} > [class*="index_swiper_wrap_"] {
        display: none !important;
      }
      ${root} #app [class*="index_header_container_"] {
        min-width: 0 !important;
        width: 100% !important;
        height: auto !important;
      }
      ${root} ${banner} {
        display: grid !important;
        place-items: center !important;
        box-sizing: border-box !important;
        width: 100% !important;
        height: auto !important;
        min-height: 100vh !important;
        margin: 0 !important;
        padding: 24px !important;
        overflow: visible !important;
        background: transparent !important;
      }
      ${root} ${slot} {
        box-sizing: border-box !important;
        width: min(100%, 360px) !important;
        min-width: 0 !important;
        height: auto !important;
        overflow: visible !important;
        border-radius: 12px !important;
      }
      ${root} ${panel} {
        box-sizing: border-box !important;
        position: relative !important;
        inset: auto !important;
        width: 100% !important;
        height: auto !important;
        padding-bottom: 24px !important;
      }
    `;
    document.head?.append(style);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyLayout, { once: true });
  } else {
    applyLayout();
  }
})();
