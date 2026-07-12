const assert = require("node:assert/strict");
const test = require("node:test");
const { tavilyFetch, tavilySearch } = require("./tavily.cjs");

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data)
  };
}

test("searches Tavily with bounded agent-facing results", async () => {
  let request;
  const result = await tavilySearch("tvly-test", {
    query: "Raft agent workspace",
    max_results: 3,
    search_depth: "advanced",
    include_domains: ["https://raft.build/resources"]
  }, {
    fetchImpl: async (url, options) => {
      request = { url, options };
      return jsonResponse({
        query: "Raft agent workspace",
        results: [{ title: "Raft", url: "https://raft.build", content: "Agent-native workspace", score: 0.9 }],
        usage: { credits: 2 }
      });
    }
  });

  assert.equal(request.url, "https://api.tavily.com/search");
  assert.equal(request.options.headers.Authorization, "Bearer tvly-test");
  assert.deepEqual(JSON.parse(request.options.body), {
    query: "Raft agent workspace",
    search_depth: "advanced",
    topic: "general",
    max_results: 3,
    include_answer: false,
    include_raw_content: false,
    include_images: false,
    include_domains: ["raft.build"]
  });
  assert.equal(result.results[0].url, "https://raft.build");
  assert.deepEqual(result.usage, { credits: 2 });
});

test("extracts Markdown through Tavily and rejects non-web URLs", async () => {
  const result = await tavilyFetch("tvly-test", { url: "https://example.com/page" }, {
    fetchImpl: async (_url, options) => {
      assert.equal(JSON.parse(options.body).format, "markdown");
      return jsonResponse({ results: [{ url: "https://example.com/page", raw_content: "# Example\n\nEvidence." }] });
    }
  });
  assert.equal(result.content, "# Example\n\nEvidence.");
  await assert.rejects(() => tavilyFetch("tvly-test", { url: "file:///tmp/private" }), /WEB_FETCH_URL_INVALID/);
});
