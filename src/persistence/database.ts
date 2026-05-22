import Database from "@tauri-apps/plugin-sql";

export const APP_DATABASE_URL = "sqlite:stock-watch-copilot.db";

let databasePromise: Promise<Database> | undefined;

export function getAppDatabase() {
  databasePromise ??= Database.load(APP_DATABASE_URL);
  return databasePromise;
}
