import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AnalysisCenterWindow } from "./AnalysisCenterWindow";
import App from "./App";
import { FloatingStockWindow } from "./FloatingStockWindow";
import { SettingsWindow } from "./SettingsWindow";
import { TradingWindow } from "./TradingWindow";
import { MarketCenterWindow } from "./MarketCenterWindow";
import { applyThemePreference, readUiPreferencesFromLocalStorage } from "./services/preferences/UiPreferences";
import "overlayscrollbars/overlayscrollbars.css";
import "./styles.css";

applyThemePreference(readUiPreferencesFromLocalStorage().theme);

const Root =
  window.location.hash === "#/settings"
    ? SettingsWindow
    : window.location.hash === "#/analysis"
      ? AnalysisCenterWindow
      : window.location.hash === "#/market"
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
