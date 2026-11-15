import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: false,
    watch: {
      ignored: ["**/src-tauri/target/**"]
    }
  },
  envPrefix: ["VITE_", "TAURI_"],
  test: { exclude: ["e2e/**", "node_modules/**", "dist/**", "src-tauri/**", "scripts/release/**"] },
  build: {
    target: "es2022",
    minify: false
  }
});
