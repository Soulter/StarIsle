const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  createLibraryRepository,
  normalizeEntityIdentity,
  scoreEntitySimilarity
} = require("./library-repository.cjs");

test("normalizes case, spacing, punctuation, and Unicode width for entity identity", () => {
  assert.equal(normalizeEntityIdentity("  Qwen 3.5  "), "qwen35");
  assert.equal(normalizeEntityIdentity("Ｑｗｅｎ-3.5"), "qwen35");
  assert.notEqual(normalizeEntityIdentity("C++"), normalizeEntityIdentity("C#"));
});

test("scores established aliases as exact identity matches", () => {
  const match = scoreEntitySimilarity(
    { title: "Retrieval-Augmented Generation", aliases: ["RAG"] },
    { title: "RAG", aliases: ["retrieval augmented generation"] }
  );
  assert.equal(match.score, 1);
});

test("finds reusable entities and deduplicates persisted relations", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-library-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const repository = createLibraryRepository(() => root);
  const rag = await repository.upsertEntity({
    id: "entity_rag",
    title: "Retrieval-Augmented Generation",
    type: "method",
    aliases: ["RAG"],
    body: "Retrieval-Augmented Generation combines retrieval with generation."
  });
  const llm = await repository.upsertEntity({
    id: "entity_llm",
    title: "Large Language Model",
    type: "model",
    aliases: ["LLM"],
    body: "Large Language Model is a language model trained at broad scale."
  });

  const [result] = await repository.findEntityCandidates([
    { title: "retrieval augmented generation", aliases: [] }
  ]);
  assert.equal(result.candidates[0].id, rag.id);
  assert.equal(result.candidates[0].score, 1);

  await repository.upsertEntityRelations([{
    sourceEntityId: rag.id,
    targetEntityId: llm.id,
    type: "uses",
    description: "RAG uses an LLM to generate an answer.",
    strength: 0.9
  }], "article_one");
  await repository.upsertEntityRelations([{
    sourceEntityId: rag.id,
    targetEntityId: llm.id,
    type: "uses",
    description: "RAG uses an LLM for generation.",
    strength: 0.8
  }], "article_two");

  const relations = await repository.readEntityRelations();
  assert.equal(relations.length, 1);
  assert.deepEqual(relations[0].articleIds.sort(), ["article_one", "article_two"]);
  assert.equal(relations[0].strength, 0.9);

  const watch = await repository.upsertWatch({
    id: "watch_example",
    url: "https://example.com",
    title: "Example",
    mode: "rss",
    feedUrl: "https://example.com/feed.xml",
    intervalHours: 3,
    enabled: true
  });
  assert.equal((await repository.readWatches())[0].id, watch.id);
  await repository.upsertExploreItems([{
    id: "explore_entry",
    watchId: watch.id,
    url: "https://example.com/post",
    title: "Post",
    publishedAt: "2026-01-01T00:00:00.000Z",
    discoveredAt: "2026-01-01T00:00:00.000Z",
    read: false
  }]);
  assert.equal((await repository.readExploreItems()).length, 1);
  await repository.markExploreItemRead("explore_entry");
  assert.equal((await repository.readExploreItems())[0].read, true);
  assert.equal(await repository.removeWatch(watch.id), true);
});
