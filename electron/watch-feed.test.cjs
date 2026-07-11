const assert = require("node:assert/strict");
const test = require("node:test");
const { parseWatchFeed } = require("./watch-feed.cjs");

test("parses RSS and resolves relative links", () => {
  const feed = parseWatchFeed(`<?xml version="1.0"?><rss><channel><title>Notes</title><item><guid>one</guid><title>First</title><link>/first</link><pubDate>Wed, 01 Jan 2025 00:00:00 GMT</pubDate></item></channel></rss>`, "https://example.com/feed.xml");
  assert.equal(feed.title, "Notes");
  assert.equal(feed.entries[0].url, "https://example.com/first");
});

test("parses Atom alternate links", () => {
  const feed = parseWatchFeed(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Research</title><entry><id>tag:one</id><title>Result</title><link rel="alternate" href="https://example.com/result"/><updated>2025-02-01T00:00:00Z</updated></entry></feed>`, "https://example.com/atom.xml");
  assert.equal(feed.entries[0].title, "Result");
  assert.equal(feed.entries[0].url, "https://example.com/result");
});

test("parses JSON Feed", () => {
  const feed = parseWatchFeed(JSON.stringify({ title: "Updates", items: [{ id: "one", title: "Hello", url: "https://example.com/hello", date_published: "2025-03-01T00:00:00Z" }] }), "https://example.com/feed.json", "application/feed+json");
  assert.equal(feed.entries.length, 1);
  assert.equal(feed.entries[0].id, "one");
});
