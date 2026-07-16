const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  createLibraryRepository,
  normalizeEntityIdentity,
  serializeEntityMarkdown,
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

test("reads legacy entity files and migrates them into first-class note directories on write", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-library-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, "entities"), { recursive: true });
  await fs.writeFile(path.join(root, "entities", "entity_legacy.md"), `---\nid: "entity_legacy"\ntype: "concept"\ntitle: "Legacy"\naliases:\ncreated_at: "2026-01-01T00:00:00.000Z"\nupdated_at: "2026-01-01T00:00:00.000Z"\nlocked: true\n---\n\nLegacy is editable.\n`);
  const repository = createLibraryRepository(() => root);
  const entities = await repository.readEntities();
  assert.equal(entities.get("entity_legacy").body, "Legacy is editable.");
  assert.equal(Object.hasOwn(entities.get("entity_legacy"), "locked"), false);
  assert.doesNotMatch(await fs.readFile(path.join(root, "entities", "entity_legacy.md"), "utf8"), /^locked:/m);
  assert.doesNotMatch(serializeEntityMarkdown({
    id: "entity_test",
    type: "concept",
    title: "Test",
    aliases: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    body: "Test body."
  }), /^locked:/m);

  await repository.upsertEntity({ ...entities.get("entity_legacy"), body: "Legacy is now a first-class entity note." });
  await assert.rejects(fs.access(path.join(root, "entities", "entity_legacy.md")));
  assert.equal(
    await fs.readFile(path.join(root, "entities", "entity_legacy", "note.md"), "utf8"),
    "Legacy is now a first-class entity note.\n"
  );
  const meta = JSON.parse(await fs.readFile(path.join(root, "entities", "entity_legacy", "meta.json"), "utf8"));
  assert.equal(meta.id, "entity_legacy");
  assert.equal(meta.title, "Legacy");
});

test("edits one exact entity-body occurrence", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-library-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const repository = createLibraryRepository(() => root);
  await repository.upsertEntity({
    id: "entity_swarm",
    title: "Agent swarm",
    type: "concept",
    aliases: [],
    body: "Agent swarm is an article-relative fragment. It needs a reusable definition."
  });
  const result = await repository.editEntity(
    "entity_swarm",
    "an article-relative fragment",
    "a multi-agent coordination pattern"
  );
  assert.equal(result.edited, true);
  assert.equal(
    (await repository.readEntities()).get("entity_swarm").body,
    "Agent swarm is a multi-agent coordination pattern. It needs a reusable definition."
  );
});

test("deleting an article removes only its orphan entities", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-library-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const repository = createLibraryRepository(() => root);
  await repository.upsertEntity({ id: "entity_shared", title: "Shared", type: "concept", aliases: [], body: "Shared entity." });
  await repository.upsertEntity({ id: "entity_orphan", title: "Orphan", type: "concept", aliases: [], body: "Article-only entity." });
  await repository.upsertEntity({ id: "entity_standalone", title: "Standalone", type: "concept", aliases: [], body: "Standalone entity." });
  assert.equal((await repository.readStore()).entities.some((entity) => entity.id === "entity_standalone"), true);

  for (const [articleId, entityIds] of [
    ["article_one", ["entity_shared", "entity_orphan"]],
    ["article_two", ["entity_shared"]]
  ]) {
    const articleDir = repository.getArticleDir(articleId);
    await fs.mkdir(articleDir, { recursive: true });
    await fs.writeFile(path.join(articleDir, "artifacts.json"), JSON.stringify({
      entityMentions: entityIds.map((entityId) => ({ entityId, role: "test", importance: 1 }))
    }));
  }
  await repository.upsertEntityRelations([{
    sourceEntityId: "entity_shared",
    targetEntityId: "entity_orphan",
    type: "related",
    description: "Only supported by article one.",
    strength: 1
  }], "article_one");

  const result = await repository.removeArticle("article_one");
  assert.deepEqual(result.removedEntityIds, ["entity_orphan"]);
  await assert.rejects(fs.access(path.join(root, "entities", "entity_orphan")));
  await fs.access(path.join(root, "entities", "entity_shared", "note.md"));
  await fs.access(path.join(root, "entities", "entity_standalone", "note.md"));
  assert.equal((await repository.readEntityRelations()).length, 0);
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
  assert.equal((await repository.readExploreItems()).length, 0);
});

test("preserves assistant-created entity mentions on an unindexed article", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-library-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const repository = createLibraryRepository(() => root);
  await repository.upsertEntity({
    id: "entity_gae",
    title: "Generalized Advantage Estimation",
    type: "method",
    aliases: ["GAE"],
    body: "Generalized Advantage Estimation is an advantage-estimation method."
  });
  const articleDir = repository.getArticleDir("article_reading");
  await fs.mkdir(articleDir, { recursive: true });
  await fs.writeFile(path.join(articleDir, "meta.json"), JSON.stringify({
    id: "article_reading",
    url: "https://example.com/reading",
    title: "Reading",
    indexStatus: "pending",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  }));
  await fs.writeFile(path.join(articleDir, "artifacts.json"), JSON.stringify({
    entityMentions: [{
      entityId: "entity_gae",
      role: "The article explains token-level GAE.",
      importance: 0.7,
      source: "assistant"
    }]
  }));

  const store = await repository.readStore();
  assert.equal(store.articleIndexes[0].status, "pending");
  assert.equal(store.articleIndexes[0].entities[0].source, "assistant");
  await repository.writeStore(store);
  const artifacts = JSON.parse(await fs.readFile(path.join(articleDir, "artifacts.json"), "utf8"));
  assert.equal(artifacts.entityMentions[0].source, "assistant");
});

test("persists and bounds portable reading progress", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-library-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const repository = createLibraryRepository(() => root);

  await repository.upsertReadingProgress({
    url: "https://example.com/paper",
    scrollY: 2400,
    scrollHeight: 6000,
    viewportHeight: 1000
  });
  const saved = await repository.getReadingProgress("https://example.com/paper");
  assert.equal(saved.scrollY, 2400);
  assert.equal(saved.ratio, 0.48);

  await repository.upsertReadingProgress({
    url: "https://example.com/paper",
    scrollY: 9000,
    scrollHeight: 4000,
    viewportHeight: 1000
  });
  const updated = await repository.getReadingProgress("https://example.com/paper");
  assert.equal(updated.scrollY, 3000);
  assert.equal(updated.ratio, 1);
});
