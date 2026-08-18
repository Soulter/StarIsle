const assert = require("node:assert/strict");
const test = require("node:test");
const {
  isRetryableOpenAIStatus,
  openAIRetryDelayMs,
  parseRetryAfterMs
} = require("./openai-retry.cjs");

test("retries transient OpenAI-compatible response statuses only", () => {
  assert.equal(isRetryableOpenAIStatus(429), true);
  assert.equal(isRetryableOpenAIStatus(503), true);
  assert.equal(isRetryableOpenAIStatus(401), false);
  assert.equal(isRetryableOpenAIStatus(400), false);
});

test("parses Retry-After seconds and dates", () => {
  assert.equal(parseRetryAfterMs("2.5"), 2500);
  assert.equal(parseRetryAfterMs("Thu, 01 Jan 2026 00:00:05 GMT", Date.parse("Thu, 01 Jan 2026 00:00:00 GMT")), 5000);
  assert.equal(parseRetryAfterMs("invalid"), 0);
});

test("uses exponential delay while honoring a longer Retry-After", () => {
  assert.equal(openAIRetryDelayMs({ attempt: 1, random: () => 0.5 }), 1000);
  assert.equal(openAIRetryDelayMs({ attempt: 3, random: () => 0.5 }), 4000);
  assert.equal(openAIRetryDelayMs({ attempt: 2, retryAfter: "7", random: () => 0.5 }), 7000);
});
