const assert = require("node:assert/strict");
const test = require("node:test");
const { searchArticles } = require("./article-search.cjs");

function fixture() {
  return {
    articles: [
      { id: "article_title", title: "Stateful AI Assistants", siteName: "Research Lab", url: "https://example.com/stateful", lastOpenedAt: 1 },
      { id: "article_note", title: "Evaluation Notes", siteName: "Example", url: "https://example.com/notes", lastOpenedAt: 3 },
      { id: "article_source", title: "A Different Paper", siteName: "Example", url: "https://example.com/paper", lastOpenedAt: 2 }
    ],
    articleSourceTexts: [
      { articleId: "article_source", readableText: "The experiment measures long-horizon memory retention under tool use." }
    ],
    articleIndexes: [
      { articleId: "article_note", markdown: "The central method uses a stateful memory controller.", qaMarkdown: "Why does memory matter?" }
    ]
  };
}

test("finds terms inside complete article source text", () => {
  const [result] = searchArticles(fixture(), "long-horizon retention");
  assert.equal(result.articleId, "article_source");
  assert.equal(result.match, "source");
  assert.match(result.snippet, /long-horizon memory retention/i);
});

test("searches generated notes and Q&A in addition to metadata", () => {
  assert.equal(searchArticles(fixture(), "memory controller")[0].articleId, "article_note");
  assert.equal(searchArticles(fixture(), "why memory")[0].articleId, "article_note");
});

test("requires every query term while allowing terms across fields", () => {
  assert.equal(searchArticles(fixture(), "different retention")[0].articleId, "article_source");
  assert.deepEqual(searchArticles(fixture(), "different missing"), []);
});

test("ranks a title match above a lower-weight full-text match", () => {
  const results = searchArticles(fixture(), "stateful");
  assert.deepEqual(results.map((result) => result.articleId), ["article_title", "article_note"]);
});
