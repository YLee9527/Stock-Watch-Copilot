import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { SettingsWindow } from "./SettingsWindow";
import "./styles.css";

const Root = window.location.hash === "#/settings" ? SettingsWindow : App;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
