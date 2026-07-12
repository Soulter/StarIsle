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

function decodeTextEntities(value) {
  const namedEntities = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: "\""
  };

  return String(value || "").replace(/&(#(?:x[0-9a-f]+|[0-9]+)|[a-z]+);/gi, (match, entity) => {
    const normalized = String(entity).toLowerCase();
    if (!normalized.startsWith("#")) return namedEntities[normalized] ?? match;

    const hexadecimal = normalized.startsWith("#x");
    const codePoint = Number.parseInt(normalized.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
    return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
      ? String.fromCodePoint(codePoint)
      : match;
  });
}

function feedText(value) {
  if (typeof value === "string" || typeof value === "number") return decodeTextEntities(value).trim();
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

function feedLinkByRel(value, rel, baseUrl) {
  for (const link of asArray(value)) {
    if (link && typeof link === "object" && link.rel === rel) {
      const url = absoluteHttpUrl(link.href || link.url || link["#text"], baseUrl);
      if (url) return url;
    }
  }
  return "";
}

function firstImageFromHtml(value, baseUrl) {
  const source = feedText(value);
  const tag = source.match(/<img\b[^>]*>/i)?.[0] || "";
  const attribute = (name) => {
    const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
    return match?.[1] || match?.[2] || match?.[3] || "";
  };
  const srcset = attribute("srcset").split(",").map((item) => item.trim().split(/\s+/)[0]).filter(Boolean).at(-1) || "";
  const sourceUrl = srcset || attribute("src") || attribute("data-src") || attribute("data-lazy-src");
  return sourceUrl ? absoluteHttpUrl(sourceUrl, baseUrl) : "";
}

function feedImageValue(value, baseUrl) {
  for (const candidate of asArray(value)) {
    if (typeof candidate === "string") {
      const directImage = /^(?:https?:)?\/\//i.test(candidate)
        || /^\//.test(candidate)
        || /\.(?:avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(candidate);
      const image = firstImageFromHtml(candidate, baseUrl) || (directImage ? absoluteHttpUrl(candidate, baseUrl) : "");
      if (image) return image;
      continue;
    }

    if (!candidate || typeof candidate !== "object") continue;
    const type = String(candidate.type || "").toLowerCase();
    const medium = String(candidate.medium || "").toLowerCase();
    const embeddedImage = firstImageFromHtml(candidate["#text"] || candidate.__cdata || candidate.content, baseUrl);
    if (embeddedImage) return embeddedImage;
    if ((type && !type.startsWith("image/")) || (medium && medium !== "image")) continue;
    const sourceUrl = candidate.url || candidate.href || candidate.src;
    const image = sourceUrl ? absoluteHttpUrl(sourceUrl, baseUrl) : "";
    if (image) return image;
  }
  return "";
}

function feedEntryImage(item, baseUrl) {
  return feedImageValue(item.image || item.banner_image || item.thumbnail || item.enclosure, baseUrl)
    || feedImageValue(item.content || item.encoded || item.description || item.summary, baseUrl);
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
      imageUrl: feedEntryImage(item, feedUrl),
      publishedText: feedText(item.date_published || item.date_modified),
      publishedAt: normalizeFeedDate(item.date_published || item.date_modified)
    })).filter((item) => item.title && item.url);
    return {
      title: feedText(data.title),
      homeUrl: absoluteHttpUrl(data.home_page_url, feedUrl),
      feedUrl: absoluteHttpUrl(data.feed_url, feedUrl) || feedUrl,
      entries
    };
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
    imageUrl: feedEntryImage(item, feedUrl),
    publishedText: feedText(item.pubDate || item.published || item.updated || item.date),
    publishedAt: normalizeFeedDate(item.pubDate || item.published || item.updated || item.date)
  })).filter((item) => item.title && item.url);
  return {
    title: feedText(rssChannel?.title || atomFeed?.title),
    homeUrl: rssChannel
      ? feedEntryLink(rssChannel.link, feedUrl)
      : feedEntryLink(atomFeed?.link, feedUrl),
    feedUrl: feedLinkByRel(rssChannel?.link || atomFeed?.link, "self", feedUrl) || feedUrl,
    entries
  };
}

module.exports = {
  normalizeFeedDate,
  parseWatchFeed
};
