function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("en-US");
}

function searchTerms(query) {
  return normalizeSearchText(query)
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 12);
}

function matchingSnippet(value, terms, maxLength = 220) {
  const source = String(value || "");
  const normalized = normalizeSearchText(source);
  const positions = terms
    .map((term) => normalized.indexOf(term))
    .filter((position) => position >= 0);
  if (positions.length === 0) return "";

  const matchAt = Math.min(...positions);
  const start = Math.max(0, matchAt - Math.floor(maxLength * 0.32));
  const end = Math.min(source.length, start + maxLength);
  const snippet = source.slice(start, end).replace(/\s+/gu, " ").trim();
  return `${start > 0 ? "…" : ""}${snippet}${end < source.length ? "…" : ""}`;
}

function searchArticles(store = {}, query = "", options = {}) {
  const terms = searchTerms(query);
  if (terms.length === 0) return [];

  const limit = Math.max(1, Math.min(500, Number(options.limit) || 200));
  const sources = new Map((store.articleSourceTexts || []).map((item) => [item.articleId, item]));
  const indexes = new Map((store.articleIndexes || []).map((item) => [item.articleId, item]));
  const results = [];

  for (const article of store.articles || []) {
    const source = sources.get(article.id);
    const index = indexes.get(article.id);
    const fields = [
      { kind: "title", value: article.title, weight: 24 },
      { kind: "metadata", value: `${article.siteName || ""}\n${article.url || ""}`, weight: 10 },
      { kind: "note", value: index?.markdown, weight: 7 },
      { kind: "qa", value: index?.qaMarkdown, weight: 5 },
      { kind: "source", value: source?.readableText, weight: 2 }
    ].map((field) => ({ ...field, normalized: normalizeSearchText(field.value) }));

    if (!terms.every((term) => fields.some((field) => field.normalized.includes(term)))) {
      continue;
    }

    let score = 0;
    for (const term of terms) {
      score += Math.max(...fields.filter((field) => field.normalized.includes(term)).map((field) => field.weight));
    }

    const normalizedQuery = normalizeSearchText(query).trim();
    if (fields[0].normalized === normalizedQuery) score += 40;
    else if (fields[0].normalized.includes(normalizedQuery)) score += 18;

    const bestField = fields
      .filter((field) => terms.some((term) => field.normalized.includes(term)))
      .sort((left, right) => right.weight - left.weight)[0];
    results.push({
      articleId: article.id,
      score,
      match: bestField?.kind || "source",
      snippet: matchingSnippet(bestField?.value, terms),
      lastOpenedAt: Number(article.lastOpenedAt) || 0
    });
  }

  return results
    .sort((left, right) => right.score - left.score || right.lastOpenedAt - left.lastOpenedAt || left.articleId.localeCompare(right.articleId))
    .slice(0, limit)
    .map(({ lastOpenedAt: _lastOpenedAt, ...result }) => result);
}

module.exports = {
  matchingSnippet,
  normalizeSearchText,
  searchArticles,
  searchTerms
};
