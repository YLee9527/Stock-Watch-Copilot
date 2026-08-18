import type { ProviderError, ProviderErrorCode } from "../../types/domain";

const FALLBACK_CODES = new Set<ProviderErrorCode>([
  "timeout",
  "network",
  "rate_limited",
  "server_error",
  "parse_error",
  "not_found",
  "unsupported_market",
  "unsupported_capability",
  "unknown"
]);

export function canFallback(error: ProviderError): boolean {
  return FALLBACK_CODES.has(error.code);
}
