const RETRYABLE_OPENAI_STATUSES = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

function isRetryableOpenAIStatus(status) {
  return RETRYABLE_OPENAI_STATUSES.has(Number(status));
}

function parseRetryAfterMs(value, now = Date.now()) {
  const normalized = String(value || "").trim();
  if (!normalized) return 0;

  const seconds = Number(normalized);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }

  const retryAt = Date.parse(normalized);
  return Number.isFinite(retryAt) ? Math.max(0, retryAt - now) : 0;
}

function openAIRetryDelayMs({ attempt, retryAfter = "", random = Math.random } = {}) {
  const retryAfterMs = parseRetryAfterMs(retryAfter);
  const exponentialMs = Math.min(10_000, 1000 * (2 ** Math.max(0, Number(attempt) - 1)));
  const jitter = 0.85 + (Math.max(0, Math.min(1, Number(random()) || 0)) * 0.3);
  return Math.max(retryAfterMs, Math.round(exponentialMs * jitter));
}

module.exports = {
  isRetryableOpenAIStatus,
  openAIRetryDelayMs,
  parseRetryAfterMs
};
