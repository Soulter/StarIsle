const { XMLParser } = require("fast-xml-parser");

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  textNodeName: "#text",
  removeNSPrefix: true,
  trimValues: true
});

function asArray(value) {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null ? [] : [value];
}

function feedText(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (Array.isArray(value)) return feedText(value[0]);
  if (!value || typeof value !== "object") return "";
  return feedText(value["#text"] ?? value.__cdata ?? value.content ?? value.value ?? "");
}

function absoluteHttpUrl(value, baseUrl) {
  try {
    const url = new URL(feedText(value), baseUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function feedEntryLink(value, baseUrl) {
  for (const link of asArray(value)) {
    if (typeof link === "string") {
      const url = absoluteHttpUrl(link, baseUrl);
      if (url) return url;
      continue;
    }

    if (link && typeof link === "object" && (!link.rel || link.rel === "alternate")) {
      const url = absoluteHttpUrl(link.href || link.url || link["#text"], baseUrl);
      if (url) return url;
    }
  }
  return "";
}

function normalizeFeedDate(value) {
  const timestamp = Date.parse(feedText(value));
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : "";
}

function parseWatchFeed(raw, feedUrl, contentType = "") {
  const text = String(raw || "").trim();
  if (!text) throw new Error("WATCH_FEED_EMPTY");

  if (/json/i.test(contentType) || text.startsWith("{")) {
    const data = JSON.parse(text);
    const entries = asArray(data.items).map((item) => ({
      id: feedText(item.id || item.url || item.external_url),
      title: feedText(item.title),
      url: absoluteHttpUrl(item.url || item.external_url, feedUrl),
      summary: feedText(item.summary || item.content_text || item.content_html),
      publishedAt: normalizeFeedDate(item.date_published || item.date_modified)
    })).filter((item) => item.title && item.url);
    return { title: feedText(data.title), entries };
  }

  const data = parser.parse(text);
  const rssChannel = data?.rss?.channel || data?.RDF || data?.rdf || null;
  const atomFeed = data?.feed || null;
  const sourceEntries = rssChannel ? asArray(rssChannel.item) : atomFeed ? asArray(atomFeed.entry) : [];
  const entries = sourceEntries.map((item) => ({
    id: feedText(item.guid || item.id || item.link),
    title: feedText(item.title),
    url: feedEntryLink(item.link, feedUrl),
    summary: feedText(item.description || item.summary || item.content || item.encoded),
    publishedAt: normalizeFeedDate(item.pubDate || item.published || item.updated || item.date)
  })).filter((item) => item.title && item.url);
  return {
    title: feedText(rssChannel?.title || atomFeed?.title),
    entries
  };
}

module.exports = {
  normalizeFeedDate,
  parseWatchFeed
};
