const assert = require("node:assert/strict");
const test = require("node:test");
const {
  assessWatchEntries,
  canonicalWatchUrl,
  parsePublishedDate,
  validateWatchExtractorScript,
  watchSiteKey,
  watchSourceKey,
  watchSourceCoversUrl
} = require("./watch-script.cjs");

test("accepts a read-only extractor and rejects network or DOM mutation", () => {
  assert.doesNotThrow(() => validateWatchExtractorScript(`function extract(document, location) {
    return Array.from(document.querySelectorAll("article")).slice(0, 20).map((item) => ({
      title: item.querySelector("h2")?.textContent?.trim(),
      url: new URL(item.querySelector("a")?.getAttribute("href") || "", location.href).href,
      publishedText: item.querySelector('[class*="date"]')?.textContent?.trim()
    }));
  }`));
  assert.throws(() => validateWatchExtractorScript("function extract(document, location) { return fetch(location.href); }"), /FORBIDDEN/);
  assert.throws(() => validateWatchExtractorScript("function extract(document, location) { document.body.innerHTML = ''; return []; }"), /FORBIDDEN/);
});

test("parses non-standard visible publication dates without discovery fallback", () => {
  assert.equal(parsePublishedDate("Apr 23, 2026"), "2026-04-23T00:00:00.000Z");
  assert.equal(parsePublishedDate("2026年4月23日"), "2026-04-23T00:00:00.000Z");
  assert.equal(parsePublishedDate("not a date"), "");
  assert.equal(parsePublishedDate("2025-02-31"), "");
  assert.equal(parsePublishedDate(Number.MAX_VALUE), "");
});

test("requires date coverage when the page exposes dates and removes external cards", () => {
  const result = assessWatchEntries([
    { title: "One", url: "https://www.anthropic.com/engineering/one", imageUrl: "/images/one.jpg", publishedText: "Apr 23, 2026" },
    { title: "Two", url: "https://www.anthropic.com/engineering/two", publishedText: "Apr 08, 2026" },
    { title: "Docs", url: "https://platform.claude.com/" }
  ], { sourceUrl: "https://www.anthropic.com/engineering", expectDates: true });
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /same-site URL ratio/);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].publishedAt, "2026-04-23T00:00:00.000Z");
  assert.equal(result.entries[0].imageUrl, "https://www.anthropic.com/images/one.jpg");
  assert.equal(result.entries[1].imageUrl, "");
});

test("treats child articles as covered without claiming unrelated site paths", () => {
  const source = "https://www.anthropic.com/engineering";
  assert.equal(watchSourceCoversUrl(source, "https://www.anthropic.com/engineering"), true);
  assert.equal(watchSourceCoversUrl(source, "https://www.anthropic.com/engineering/how-we-contain-claude"), true);
  assert.equal(watchSourceCoversUrl(source, "https://www.anthropic.com/research"), false);
  assert.equal(watchSourceCoversUrl(source, "https://platform.claude.com/engineering/post"), false);
});

test("separates site grouping from source identity", () => {
  assert.equal(watchSiteKey("https://www.example.com/blog/post"), "example.com");
  assert.equal(canonicalWatchUrl("https://example.com/blog/#latest"), "https://example.com/blog");
  assert.equal(watchSourceKey({ mode: "rss", url: "https://example.com/blog", feedUrl: "https://example.com/feed.xml" }), "rss:https://example.com/feed.xml");
  assert.equal(watchSourceKey({ mode: "agent", url: "https://example.com/blog/" }), "agent:https://example.com/blog");
});
