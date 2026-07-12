const TAVILY_API_BASE = "https://api.tavily.com";

function boundedText(value, maxLength) {
  return String(value || "").trim().slice(0, maxLength);
}

function boundedDomains(values, limit) {
  return (Array.isArray(values) ? values : [])
    .map((value) => boundedText(value, 200).replace(/^https?:\/\//i, "").replace(/\/.*$/, ""))
    .filter(Boolean)
    .slice(0, limit);
}

async function tavilyRequest(apiKey, endpoint, body, { fetchImpl = globalThis.fetch, timeoutMs = 35000 } = {}) {
  const key = boundedText(apiKey, 1000);
  if (!key) throw new Error("TAVILY_KEY_MISSING");
  if (typeof fetchImpl !== "function") throw new Error("TAVILY_FETCH_UNAVAILABLE");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;

  try {
    response = await fetchImpl(`${TAVILY_API_BASE}/${endpoint}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("TAVILY_REQUEST_TIMEOUT");
    throw new Error(`TAVILY_REQUEST_FAILED:${error?.message || "network error"}`);
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = boundedText(await response.text().catch(() => ""), 500);
    throw new Error(`TAVILY_REQUEST_FAILED:${response.status}${detail ? `:${detail}` : ""}`);
  }

  return response.json();
}

async function tavilySearch(apiKey, input = {}, options = {}) {
  const query = boundedText(input.query, 500);
  if (!query) throw new Error("WEB_SEARCH_QUERY_EMPTY");
  const maxResults = Math.min(10, Math.max(1, Number(input.max_results) || 5));
  const searchDepth = input.search_depth === "advanced" ? "advanced" : "basic";
  const topic = ["general", "news", "finance"].includes(input.topic) ? input.topic : "general";
  const includeDomains = boundedDomains(input.include_domains, 20);
  const excludeDomains = boundedDomains(input.exclude_domains, 20);
  const data = await tavilyRequest(apiKey, "search", {
    query,
    search_depth: searchDepth,
    topic,
    max_results: maxResults,
    include_answer: false,
    include_raw_content: false,
    include_images: false,
    ...(includeDomains.length > 0 ? { include_domains: includeDomains } : {}),
    ...(excludeDomains.length > 0 ? { exclude_domains: excludeDomains } : {})
  }, options);

  return {
    query: boundedText(data?.query, 500) || query,
    results: (Array.isArray(data?.results) ? data.results : []).slice(0, maxResults).map((result) => ({
      title: boundedText(result?.title, 500),
      url: boundedText(result?.url, 2000),
      content: boundedText(result?.content, 2400),
      score: Number.isFinite(Number(result?.score)) ? Number(result.score) : null,
      publishedDate: boundedText(result?.published_date, 100)
    })).filter((result) => result.url),
    usage: data?.usage && typeof data.usage === "object" ? data.usage : undefined
  };
}

async function tavilyFetch(apiKey, input = {}, options = {}) {
  const rawUrl = boundedText(input.url, 2000);
  let url;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("invalid protocol");
    url = parsed.toString();
  } catch {
    throw new Error("WEB_FETCH_URL_INVALID");
  }

  const data = await tavilyRequest(apiKey, "extract", {
    urls: url,
    extract_depth: input.extract_depth === "advanced" ? "advanced" : "basic",
    format: "markdown",
    include_images: false,
    include_favicon: false,
    timeout: 25
  }, options);
  const result = (Array.isArray(data?.results) ? data.results : []).find((candidate) => candidate?.url === url)
    || (Array.isArray(data?.results) ? data.results[0] : null);
  const failure = (Array.isArray(data?.failed_results) ? data.failed_results : [])[0];

  if (!result?.raw_content) {
    throw new Error(`WEB_FETCH_FAILED${failure?.error ? `:${boundedText(failure.error, 500)}` : ""}`);
  }

  const content = boundedText(result.raw_content, 60000);
  return {
    url: boundedText(result.url, 2000) || url,
    content,
    truncated: String(result.raw_content || "").trim().length > content.length,
    usage: data?.usage && typeof data.usage === "object" ? data.usage : undefined
  };
}

module.exports = {
  TAVILY_API_BASE,
  tavilyFetch,
  tavilySearch
};
