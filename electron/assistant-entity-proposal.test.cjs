const assert = require("node:assert/strict");
const test = require("node:test");
const { extractAssistantEntityProposal } = require("./assistant-entity-proposal.cjs");

test("extracts and removes a valid reading-assistant entity proposal", () => {
  const result = extractAssistantEntityProposal(`GAE 是一种优势估计方法。\n\n<entity_proposal>{"term":"Generalized Advantage Estimation","type":"method","aliases":["GAE","GAE"],"markdown_body":"Generalized Advantage Estimation（GAE）是一种用于强化学习的优势估计方法。","role":"本文用 GAE 计算 token-level advantage。"}</entity_proposal>`);
  assert.equal(result.content, "GAE 是一种优势估计方法。");
  assert.deepEqual(result.proposal, {
    term: "Generalized Advantage Estimation",
    type: "method",
    aliases: ["GAE"],
    markdownBody: "Generalized Advantage Estimation（GAE）是一种用于强化学习的优势估计方法。",
    role: "本文用 GAE 计算 token-level advantage。"
  });
});

test("removes malformed proposal markup without creating an entity proposal", () => {
  const result = extractAssistantEntityProposal("Answer.\n<entity_proposal>{not json}</entity_proposal>");
  assert.equal(result.content, "Answer.");
  assert.equal(result.proposal, null);
});

test("hides an incomplete proposal token from persisted assistant content", () => {
  const result = extractAssistantEntityProposal("Answer.\n<entity_proposal>{\"term\":\"GAE\"");
  assert.equal(result.content, "Answer.");
  assert.equal(result.proposal, null);
});
