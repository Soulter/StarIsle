const assert = require("node:assert/strict");
const test = require("node:test");
const {
  chooseReadingProgressTop,
  normalizeReadingProgress
} = require("./reading-progress.cjs");

test("restores the exact position when document geometry is stable", () => {
  const progress = normalizeReadingProgress({
    url: "https://example.com/paper",
    scrollY: 2400,
    scrollHeight: 6000,
    viewportHeight: 1000
  });

  assert.equal(progress.ratio, 0.48);
  assert.equal(chooseReadingProgressTop(progress, {
    scrollHeight: 6100,
    viewportHeight: 1000
  }), 2400);
});

test("uses reading ratio when a responsive document changes height", () => {
  const progress = normalizeReadingProgress({
    url: "https://example.com/paper",
    scrollY: 2500,
    scrollHeight: 6000,
    viewportHeight: 1000
  });

  assert.equal(chooseReadingProgressTop(progress, {
    scrollHeight: 11000,
    viewportHeight: 1000
  }), 5000);
});

test("bounds malformed and obsolete positions to the current document", () => {
  const progress = normalizeReadingProgress({
    url: "https://example.com/paper",
    scrollY: 9000,
    ratio: 4,
    scrollHeight: 10000,
    viewportHeight: 1000
  });

  assert.equal(progress.ratio, 1);
  assert.equal(chooseReadingProgressTop(progress, {
    scrollHeight: 4000,
    viewportHeight: 1000
  }), 3000);
});
