const assert = require("node:assert/strict");
const test = require("node:test");

const { prioritizeTranslationBlocks } = require("./translation-priority.cjs");

test("prioritizes the current viewport, then reading ahead, then backfill", () => {
  const blocks = [
    { id: "above", tag: "p", text: "Above", top: -500, bottom: -420, order: 1, viewportHeight: 800 },
    { id: "visible-low", tag: "p", text: "Visible low", top: 620, bottom: 700, order: 4, viewportHeight: 800 },
    { id: "below", tag: "p", text: "Below", top: 820, bottom: 900, order: 5, viewportHeight: 800 },
    { id: "visible-center", tag: "p", text: "Visible center", top: 300, bottom: 380, order: 3, viewportHeight: 800 }
  ];

  assert.deepEqual(
    prioritizeTranslationBlocks(blocks, 4).map((block) => block.id),
    ["visible-center", "visible-low", "below", "above"]
  );
});

test("gives nearby headings a small priority boost and returns prompt-safe fields", () => {
  const blocks = [
    { id: "paragraph", tag: "p", text: "Paragraph", top: 250, bottom: 300, order: 2, viewportHeight: 800, private: true },
    { id: "heading", tag: "h2", text: "Heading", top: 225, bottom: 250, order: 1, viewportHeight: 800, private: true }
  ];

  assert.deepEqual(prioritizeTranslationBlocks(blocks, 1), [
    { id: "heading", tag: "h2", text: "Heading" }
  ]);
});

test("is deterministic and safely bounds malformed input", () => {
  assert.deepEqual(prioritizeTranslationBlocks(null, 6), []);
  assert.deepEqual(prioritizeTranslationBlocks([
    { id: "b", text: "B", top: 20, bottom: 40, order: 1 },
    { id: "a", text: "A", top: 20, bottom: 40, order: 1 }
  ], 1, { viewportHeight: 100 }), [{ id: "a", tag: "p", text: "A" }]);
});
