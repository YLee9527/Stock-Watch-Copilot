export function researchElapsed(started: number | null | undefined, now = Date.now()): string | null {
  if (!started || !Number.isFinite(started)) return null;
  const seconds = Math.max(0, Math.floor(now / 1000 - started));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function researchErrorMessage(error: string, zh: boolean): string {
  const timeout = error.match(/^DSH research timeout(?: after (\d+) seconds)?$/);
  if (!timeout) return error;
  const seconds = Number(timeout[1] ?? 180);
  return zh
    ? `本次研究超过 ${seconds / 60} 分钟时限，已终止。请检查网络后重试；重试可能产生额外模型费用。`
    : `Research exceeded the ${seconds / 60}-minute limit and was stopped. Check the network before retrying; retries may incur additional model charges.`;
}
