/** Tauri rejects commands with strings as well as Error instances. */
export function backupErrorMessage(error: unknown, fallback: string): string {
  const message = typeof error === "string" ? error
    : error instanceof Error ? error.message
    : error && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message
    : "";
  return message.trim() || fallback;
}
