const test = require("node:test");
const assert = require("node:assert/strict");

const { normalizeAvailableModels } = require("./model-catalog.cjs");

test("normalizes, deduplicates, and sorts model ids", () => {
  assert.deepEqual(normalizeAvailableModels({
    object: "list",
    data: [
      { id: "deepseek-v4-pro", object: "model" },
      { id: " deepseek-v4-flash ", object: "model" },
      { id: "deepseek-v4-pro", object: "model" },
      { object: "model" }
    ]
  }), ["deepseek-v4-flash", "deepseek-v4-pro"]);
});

test("returns an empty catalog for malformed responses", () => {
  assert.deepEqual(normalizeAvailableModels(null), []);
  assert.deepEqual(normalizeAvailableModels({ data: {} }), []);
});
