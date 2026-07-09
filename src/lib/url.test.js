import assert from "node:assert/strict";
import test from "node:test";

import { normalizeInputToUrl } from "./url.js";

test("keeps http and https URLs", () => {
  assert.equal(normalizeInputToUrl("https://example.com/a"), "https://example.com/a");
  assert.equal(normalizeInputToUrl("http://example.com"), "http://example.com/");
});

test("adds https to domain-shaped input", () => {
  assert.equal(normalizeInputToUrl("example.com/blog"), "https://example.com/blog");
  assert.equal(normalizeInputToUrl("docs.example.co?q=1"), "https://docs.example.co?q=1");
});

test("rejects empty text and non-url prompts", () => {
  assert.equal(normalizeInputToUrl("   "), null);
  assert.equal(normalizeInputToUrl("tell me about browsers"), null);
  assert.equal(normalizeInputToUrl("localhost:3000"), null);
});
