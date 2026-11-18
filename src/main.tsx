import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { FloatingStockWindow } from "./FloatingStockWindow";
import { TradingWindow } from "./TradingWindow";
import { MarketCenterWindow } from "./MarketCenterWindow";
import { applyThemePreference, readUiPreferencesFromLocalStorage } from "./services/preferences/UiPreferences";
import "overlayscrollbars/overlayscrollbars.css";
import "./styles.css";

applyThemePreference(readUiPreferencesFromLocalStorage().theme);

const Root =
  window.location.hash === "#/market"
    ? MarketCenterWindow
    : window.location.hash.startsWith("#/trading/")
      ? TradingWindow
      : window.location.hash.startsWith("#/floating")
        ? FloatingStockWindow
        : App;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
