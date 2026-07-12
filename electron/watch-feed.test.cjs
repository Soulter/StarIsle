const assert = require("node:assert/strict");
const test = require("node:test");
const { parseWatchFeed } = require("./watch-feed.cjs");

test("parses RSS source metadata and resolves relative links", () => {
  const feed = parseWatchFeed(`<?xml version="1.0"?><rss xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Notes</title><link>https://example.com/notes</link><atom:link rel="self" href="https://example.com/canonical.xml"/><item><guid>one</guid><title>First</title><link>/first</link><media:thumbnail url="/covers/first.jpg"/><pubDate>Wed, 01 Jan 2025 00:00:00 GMT</pubDate></item></channel></rss>`, "https://example.com/feed.xml");
  assert.equal(feed.title, "Notes");
  assert.equal(feed.homeUrl, "https://example.com/notes");
  assert.equal(feed.feedUrl, "https://example.com/canonical.xml");
  assert.equal(feed.entries[0].url, "https://example.com/first");
  assert.equal(feed.entries[0].imageUrl, "https://example.com/covers/first.jpg");
  assert.equal(feed.entries[0].publishedText, "Wed, 01 Jan 2025 00:00:00 GMT");
});

test("decodes HTML entities in feed source and entry text", () => {
  const feed = parseWatchFeed(`<?xml version="1.0"?><rss><channel><title>Soulter&amp;#39;s Blog</title><link>https://example.com</link><item><guid>one</guid><title>What&amp;#x27;s new</title><link>https://example.com/new</link><description>Design &amp;amp; engineering</description></item></channel></rss>`, "https://example.com/feed.xml");
  assert.equal(feed.title, "Soulter's Blog");
  assert.equal(feed.entries[0].title, "What's new");
  assert.equal(feed.entries[0].summary, "Design & engineering");
});

test("parses Atom source and entry alternate links", () => {
  const feed = parseWatchFeed(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Research</title><link rel="self" href="https://example.com/canonical.atom"/><link rel="alternate" href="https://example.com/research"/><entry><id>tag:one</id><title>Result</title><link rel="alternate" href="https://example.com/result"/><content type="html"><![CDATA[<p>Intro</p><img src="/covers/result.webp">]]></content><updated>2025-02-01T00:00:00Z</updated></entry></feed>`, "https://example.com/atom.xml");
  assert.equal(feed.homeUrl, "https://example.com/research");
  assert.equal(feed.feedUrl, "https://example.com/canonical.atom");
  assert.equal(feed.entries[0].title, "Result");
  assert.equal(feed.entries[0].url, "https://example.com/result");
  assert.equal(feed.entries[0].imageUrl, "https://example.com/covers/result.webp");
  assert.equal(feed.entries[0].publishedText, "2025-02-01T00:00:00Z");
});

test("parses JSON Feed source metadata", () => {
  const feed = parseWatchFeed(JSON.stringify({ title: "Updates", home_page_url: "https://example.com/updates", feed_url: "https://example.com/canonical.json", items: [{ id: "one", title: "Hello", url: "https://example.com/hello", image: "https://cdn.example.com/hello.png", date_published: "2025-03-01T00:00:00Z" }] }), "https://example.com/feed.json", "application/feed+json");
  assert.equal(feed.entries.length, 1);
  assert.equal(feed.entries[0].id, "one");
  assert.equal(feed.homeUrl, "https://example.com/updates");
  assert.equal(feed.feedUrl, "https://example.com/canonical.json");
  assert.equal(feed.entries[0].imageUrl, "https://cdn.example.com/hello.png");
  assert.equal(feed.entries[0].publishedText, "2025-03-01T00:00:00Z");
});
