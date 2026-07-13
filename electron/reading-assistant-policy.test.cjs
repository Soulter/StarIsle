const assert = require("node:assert/strict");
const test = require("node:test");
const { citationResearchPromptLines } = require("./reading-assistant-policy.cjs");

test("policy explicitly prevents substituting the open article", () => {
  const prompt = citationResearchPromptLines().join("\n");
  assert.match(prompt, /Never silently substitute the currently open article/);
  assert.match(prompt, /proactively consider web_search/);
  assert.match(prompt, /Use judgment/);
  assert.match(prompt, /web_fetch/);
});
