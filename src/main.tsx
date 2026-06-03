import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { SettingsWindow } from "./SettingsWindow";
import { applyThemePreference, readUiPreferencesFromLocalStorage } from "./services/preferences/UiPreferences";
import "overlayscrollbars/overlayscrollbars.css";
import "./styles.css";

applyThemePreference(readUiPreferencesFromLocalStorage().theme);

const Root = window.location.hash === "#/settings" ? SettingsWindow : App;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
