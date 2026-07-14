const assert = require("node:assert/strict");
const test = require("node:test");
const {
  WATCH_RECOMMENDATION_LISTS,
  findWatchRecommendation,
  publicWatchRecommendationLists
} = require("./watch-recommendations.cjs");
const { validateWatchExtractorScript } = require("./watch-script.cjs");

test("ships a unique and valid curated AI watchlist", () => {
  const sources = WATCH_RECOMMENDATION_LISTS.flatMap((list) => list.sources);
  assert.equal(WATCH_RECOMMENDATION_LISTS[0].id, "ai-essentials");
  assert.equal(sources.length, 11);
  assert.equal(new Set(sources.map((source) => source.id)).size, sources.length);

  for (const source of sources) {
    assert.match(source.url, /^https:\/\//);
    assert.match(source.iconUrl, /^https:\/\//);
    if (source.mode === "rss") {
      assert.match(source.feedUrl, /^https:\/\//);
    } else {
      assert.equal(validateWatchExtractorScript(source.extractor), source.extractor);
    }
  }
});

test("exposes safe recommendation metadata without extractor source", () => {
  const lists = publicWatchRecommendationLists((source) => source.id === "interconnects");
  const interconnects = lists[0].sources.find((source) => source.id === "interconnects");
  const anthropic = lists[0].sources.find((source) => source.id === "anthropic-research");

  assert.equal(interconnects.watched, true);
  assert.match(interconnects.iconUrl, /^https:\/\//);
  assert.equal(anthropic.method, "page");
  assert.equal(Object.hasOwn(anthropic, "extractor"), false);
  assert.equal(findWatchRecommendation("anthropic-research")?.mode, "agent");
  assert.equal(findWatchRecommendation("missing"), null);
});
