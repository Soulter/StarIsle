const assert = require("node:assert/strict");
const test = require("node:test");

const { createPendingArticleIndexPatch } = require("./indexing-state.cjs");

test("keeps the last usable index visible while a replacement is pending", () => {
  const existing = {
    status: "ready",
    entities: [{ id: "entity_one" }],
    markdown: "## 一段话总结\n\nLast good note.",
    qaMarkdown: "## 相关问题与回答\n\n### Why?\n\nBecause."
  };

  assert.deepEqual(createPendingArticleIndexPatch(existing, {
    articleKind: "paper",
    sourceTextId: "source_two"
  }), {
    articleKind: "paper",
    sourceTextId: "source_two",
    status: "pending",
    entities: existing.entities,
    markdown: existing.markdown,
    qaMarkdown: existing.qaMarkdown,
    error: ""
  });
});

test("starts a first index with empty durable artifacts", () => {
  assert.deepEqual(createPendingArticleIndexPatch(null), {
    status: "pending",
    entities: [],
    markdown: "",
    qaMarkdown: "",
    error: ""
  });
});
