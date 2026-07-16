const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const ENTITY_TYPES = new Set([
  "concept",
  "method",
  "system",
  "paper",
  "person",
  "organization",
  "dataset",
  "model",
  "tool",
  "other"
]);

const ENTITY_RELATION_TYPES = new Set([
  "related",
  "uses",
  "extends",
  "contrasts",
  "part_of",
  "instance_of",
  "developed_by",
  "evaluated_on"
]);

function createId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function safeId(value, prefix) {
  const normalized = String(value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 160);
  return normalized || createId(prefix);
}

function normalizeEntityType(value) {
  return ENTITY_TYPES.has(value) ? value : "other";
}

function normalizeEntityRelationType(value) {
  return ENTITY_RELATION_TYPES.has(value) ? value : "related";
}

function normalizeEntityIdentity(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}+#]+/gu, "");
}

function entityIdentityTerms(entity) {
  return uniqueStrings([entity?.title, ...(entity?.aliases || [])])
    .map((value) => ({ value, key: normalizeEntityIdentity(value) }))
    .filter((term) => term.key);
}

function bigrams(value) {
  const characters = Array.from(value);

  if (characters.length < 2) {
    return new Set(characters);
  }

  const result = new Set();
  for (let index = 0; index < characters.length - 1; index += 1) {
    result.add(`${characters[index]}${characters[index + 1]}`);
  }
  return result;
}

function diceCoefficient(left, right) {
  if (!left || !right) return 0;
  if (left === right) return 1;
  const leftPairs = bigrams(left);
  const rightPairs = bigrams(right);
  let overlap = 0;

  for (const pair of leftPairs) {
    if (rightPairs.has(pair)) overlap += 1;
  }

  return (2 * overlap) / Math.max(1, leftPairs.size + rightPairs.size);
}

function scoreEntitySimilarity(query, entity) {
  const queryTerms = entityIdentityTerms(query);
  const entityTerms = entityIdentityTerms(entity);
  let bestScore = 0;
  let reason = "fuzzy";

  for (const queryTerm of queryTerms) {
    for (const entityTerm of entityTerms) {
      if (queryTerm.key === entityTerm.key) {
        return {
          score: 1,
          reason: queryTerm.value === entityTerm.value ? "exact" : "normalized-exact"
        };
      }

      const shorterLength = Math.min(queryTerm.key.length, entityTerm.key.length);
      const longerLength = Math.max(queryTerm.key.length, entityTerm.key.length);
      const containmentScore = shorterLength >= 4 && (
        queryTerm.key.includes(entityTerm.key) || entityTerm.key.includes(queryTerm.key)
      )
        ? 0.72 + 0.18 * (shorterLength / longerLength)
        : 0;
      const fuzzyScore = diceCoefficient(queryTerm.key, entityTerm.key) * 0.88;
      const score = Math.max(containmentScore, fuzzyScore);

      if (score > bestScore) {
        bestScore = score;
        reason = containmentScore >= fuzzyScore ? "contained-name" : "similar-name";
      }
    }
  }

  return { score: bestScore, reason };
}

function uniqueStrings(values) {
  const seen = new Set();

  return (Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim())
    .filter((value) => {
      const key = value.toLocaleLowerCase("en-US");

      if (!value || seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    });
}

function parseYamlScalar(value) {
  const text = String(value || "").trim();

  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null" || text === "~") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);

  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    try {
      return text.startsWith('"') ? JSON.parse(text) : text.slice(1, -1).replace(/''/g, "'");
    } catch {
      return text.slice(1, -1);
    }
  }

  return text;
}

function parseFrontmatter(markdown) {
  const text = String(markdown || "").replace(/^\uFEFF/, "");

  if (!text.startsWith("---\n")) {
    return { attributes: {}, body: text.trim() };
  }

  const closingIndex = text.indexOf("\n---", 4);

  if (closingIndex < 0) {
    return { attributes: {}, body: text.trim() };
  }

  const attributes = {};
  const lines = text.slice(4, closingIndex).split("\n");
  let listKey = "";

  for (const line of lines) {
    const listMatch = line.match(/^\s+-\s+(.*)$/);

    if (listMatch && listKey) {
      attributes[listKey].push(parseYamlScalar(listMatch[1]));
      continue;
    }

    const fieldMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);

    if (!fieldMatch) {
      listKey = "";
      continue;
    }

    const [, key, rawValue] = fieldMatch;

    if (!rawValue) {
      attributes[key] = [];
      listKey = key;
    } else {
      attributes[key] = parseYamlScalar(rawValue);
      listKey = "";
    }
  }

  return {
    attributes,
    body: text.slice(closingIndex + 4).replace(/^\s+/, "").trim()
  };
}

function yamlString(value) {
  return JSON.stringify(String(value || ""));
}

function serializeEntityMarkdown(entity) {
  if (entity.redirectTo) {
    return [
      "---",
      `id: ${yamlString(entity.id)}`,
      "type: redirect",
      `redirect_to: ${yamlString(entity.redirectTo)}`,
      "---",
      ""
    ].join("\n");
  }

  const aliases = uniqueStrings(entity.aliases).filter((alias) => alias !== entity.title);
  const lines = [
    "---",
    `id: ${yamlString(entity.id)}`,
    `type: ${yamlString(normalizeEntityType(entity.type))}`,
    `title: ${yamlString(entity.title)}`,
    "aliases:",
    ...aliases.map((alias) => `  - ${yamlString(alias)}`),
    `created_at: ${yamlString(entity.createdAt)}`,
    `updated_at: ${yamlString(entity.updatedAt)}`,
    "---",
    "",
    String(entity.body || "").trim(),
    ""
  ];

  return lines.join("\n");
}

function firstParagraph(markdown) {
  return String(markdown || "")
    .split(/\n\s*\n/)
    .map((part) => part.replace(/^#{1,6}\s+/, "").trim())
    .find((part) => part && !part.startsWith("---") && !part.startsWith("```")) || "";
}

function replaceFirstParagraph(markdown, nextParagraph) {
  const body = String(markdown || "").trim();
  const replacement = String(nextParagraph || "").trim();

  if (!body) {
    return replacement;
  }

  const parts = body.split(/\n\s*\n/);
  const paragraphIndex = parts.findIndex((part) => part.trim() && !part.trim().startsWith("#") && !part.trim().startsWith("```"));

  if (paragraphIndex < 0) {
    return replacement ? `${replacement}\n\n${body}` : body;
  }

  parts[paragraphIndex] = replacement;
  return parts.join("\n\n").trim();
}

async function readText(filePath, fallback = "") {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return fallback;
  }
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

async function atomicWriteFile(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporaryPath, content);
  await fs.rename(temporaryPath, filePath);
}

async function atomicWriteJson(filePath, value) {
  await atomicWriteFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function hashText(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function createEmptyStore() {
  return {
    version: 2,
    articles: [],
    words: [],
    excerpts: [],
    aiThreads: [],
    articleSourceTexts: [],
    articleIndexes: [],
    entities: [],
    entityRelations: []
  };
}

function normalizeTimestamp(value, fallback = Date.now()) {
  if (Number.isFinite(value)) {
    return Number(value);
  }

  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toIsoTimestamp(value, fallback = Date.now()) {
  return new Date(normalizeTimestamp(value, fallback)).toISOString();
}

function entityFromMarkdown(fileName, markdown) {
  const { attributes, body } = parseFrontmatter(markdown);
  const id = safeId(attributes.id || path.basename(fileName, ".md"), "entity");

  if (attributes.type === "redirect") {
    return {
      id,
      type: "redirect",
      redirectTo: safeId(attributes.redirect_to, "entity"),
      title: "",
      aliases: [],
      body: "",
      description: ""
    };
  }

  return {
    id,
    type: normalizeEntityType(attributes.type),
    title: String(attributes.title || id),
    aliases: uniqueStrings(attributes.aliases),
    body,
    description: firstParagraph(body),
    createdAt: String(attributes.created_at || new Date().toISOString()),
    updatedAt: String(attributes.updated_at || attributes.created_at || new Date().toISOString())
  };
}

function entityFromDocument(entityId, meta, body) {
  const id = safeId(meta?.id || entityId, "entity");

  if (meta?.type === "redirect") {
    return {
      id,
      type: "redirect",
      redirectTo: safeId(meta.redirectTo, "entity"),
      title: "",
      aliases: [],
      body: "",
      description: ""
    };
  }

  const markdown = String(body || "").trim();
  return {
    id,
    type: normalizeEntityType(meta?.type),
    title: String(meta?.title || id),
    aliases: uniqueStrings(meta?.aliases),
    body: markdown,
    description: firstParagraph(markdown),
    createdAt: String(meta?.createdAt || new Date().toISOString()),
    updatedAt: String(meta?.updatedAt || meta?.createdAt || new Date().toISOString())
  };
}

function entityDocumentMeta(entity) {
  if (entity.redirectTo) {
    return {
      id: entity.id,
      type: "redirect",
      redirectTo: entity.redirectTo
    };
  }

  return {
    id: entity.id,
    type: normalizeEntityType(entity.type),
    title: entity.title,
    aliases: uniqueStrings(entity.aliases).filter((alias) => alias !== entity.title),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt
  };
}

function createLibraryRepository(getRootPath) {
  let legacyEntityLockMigration = null;

  function getRoot() {
    return getRootPath();
  }

  function getArticlesDir() {
    return path.join(getRoot(), "articles");
  }

  function getEntitiesDir() {
    return path.join(getRoot(), "entities");
  }

  function getMediaDir() {
    return path.join(getRoot(), "media");
  }

  function getTrajectoriesDir() {
    return path.join(getRoot(), "trajectories");
  }

  function getArticleDir(articleId) {
    return path.join(getArticlesDir(), safeId(articleId, "article"));
  }

  function getEntityDir(entityId) {
    return path.join(getEntitiesDir(), safeId(entityId, "entity"));
  }

  function getEntityMetaPath(entityId) {
    return path.join(getEntityDir(entityId), "meta.json");
  }

  function getEntityNotePath(entityId) {
    return path.join(getEntityDir(entityId), "note.md");
  }

  function getLegacyEntityPath(entityId) {
    return path.join(getEntitiesDir(), `${safeId(entityId, "entity")}.md`);
  }

  async function removeLegacyEntityLockFields() {
    const fileNames = await fs.readdir(getEntitiesDir()).catch(() => []);
    await Promise.all(fileNames.filter((fileName) => fileName.endsWith(".md")).map(async (fileName) => {
      const filePath = path.join(getEntitiesDir(), fileName);
      const markdown = await readText(filePath);
      const migrated = markdown.replace(/^locked:\s*(?:true|false)\s*\r?\n/gm, "");
      if (migrated !== markdown) await atomicWriteFile(filePath, migrated);
    }));
  }

  async function ensureLibrary() {
    await Promise.all([
      fs.mkdir(getArticlesDir(), { recursive: true }),
      fs.mkdir(getEntitiesDir(), { recursive: true }),
      fs.mkdir(getMediaDir(), { recursive: true }),
      fs.mkdir(getTrajectoriesDir(), { recursive: true })
    ]);
    if (!legacyEntityLockMigration) legacyEntityLockMigration = removeLegacyEntityLockFields();
    await legacyEntityLockMigration;
    await Promise.all([
      fs.writeFile(path.join(getRoot(), "wordbook.json"), "{\n  \"version\": 1,\n  \"entries\": []\n}\n", { flag: "wx" }).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      }),
      fs.writeFile(path.join(getRoot(), "relations.json"), "{\n  \"version\": 1,\n  \"relations\": []\n}\n", { flag: "wx" }).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      }),
      fs.writeFile(path.join(getRoot(), "watches.json"), "{\n  \"version\": 1,\n  \"watches\": []\n}\n", { flag: "wx" }).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      }),
      fs.writeFile(path.join(getRoot(), "explore.json"), "{\n  \"version\": 1,\n  \"items\": []\n}\n", { flag: "wx" }).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      }),
      fs.writeFile(path.join(getRoot(), "indexing-log.jsonl"), "", { flag: "wx" }).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      })
    ]);
  }

  async function readEntities() {
    await ensureLibrary();
    let entries = [];

    try {
      entries = await fs.readdir(getEntitiesDir(), { withFileTypes: true });
    } catch {
      return new Map();
    }

    const entities = new Map();

    for (const entry of entries.filter((candidate) => candidate.isDirectory())) {
      const meta = await readJson(path.join(getEntitiesDir(), entry.name, "meta.json"), null);
      if (!meta) continue;
      const markdown = await readText(path.join(getEntitiesDir(), entry.name, "note.md"));
      const entity = entityFromDocument(entry.name, meta, markdown);
      entities.set(entity.id, entity);
    }

    for (const entry of entries.filter((candidate) => candidate.isFile() && candidate.name.endsWith(".md"))) {
      const markdown = await readText(path.join(getEntitiesDir(), entry.name));
      const entity = entityFromMarkdown(entry.name, markdown);
      if (!entities.has(entity.id)) entities.set(entity.id, entity);
    }

    return entities;
  }

  async function findEntityCandidates(queries, limit = 5) {
    const entities = await readEntities();
    const resolvedEntities = Array.from(entities.values())
      .map((entity) => resolveEntity(entities, entity.id))
      .filter((entity, index, values) => entity && values.findIndex((item) => item.id === entity.id) === index);
    const boundedLimit = Math.min(8, Math.max(1, Number(limit) || 5));

    return (Array.isArray(queries) ? queries : []).slice(0, 24).map((query) => {
      const normalizedQuery = {
        title: String(query?.title || "").trim(),
        aliases: uniqueStrings(query?.aliases)
      };
      const candidates = resolvedEntities
        .map((entity) => ({ entity, ...scoreEntitySimilarity(normalizedQuery, entity) }))
        .filter((candidate) => candidate.score >= 0.34)
        .sort((left, right) => right.score - left.score || left.entity.title.localeCompare(right.entity.title))
        .slice(0, boundedLimit)
        .map(({ entity, score, reason }) => ({
          id: entity.id,
          title: entity.title,
          type: entity.type,
          aliases: entity.aliases,
          description: entity.description,
          score: Number(score.toFixed(3)),
          reason
        }));

      return { query: normalizedQuery, candidates };
    });
  }

  async function readEntityRelations() {
    await ensureLibrary();
    const data = await readJson(path.join(getRoot(), "relations.json"), { version: 1, relations: [] });
    return (Array.isArray(data?.relations) ? data.relations : [])
      .map((relation) => ({
        id: safeId(relation.id, "relation"),
        sourceEntityId: safeId(relation.sourceEntityId, "entity"),
        targetEntityId: safeId(relation.targetEntityId, "entity"),
        type: normalizeEntityRelationType(relation.type),
        description: String(relation.description || "").trim(),
        strength: Math.max(0, Math.min(1, Number(relation.strength) || 0.5)),
        articleIds: uniqueStrings(relation.articleIds).map((articleId) => safeId(articleId, "article")),
        createdAt: String(relation.createdAt || new Date().toISOString()),
        updatedAt: String(relation.updatedAt || relation.createdAt || new Date().toISOString())
      }))
      .filter((relation) => relation.sourceEntityId !== relation.targetEntityId);
  }

  async function upsertEntityRelations(inputs, articleId) {
    const entities = await readEntities();
    const relations = await readEntityRelations();
    const now = new Date().toISOString();
    const sourceArticleId = safeId(articleId, "article");
    const changedRelations = [];

    for (const input of Array.isArray(inputs) ? inputs : []) {
      const source = resolveEntity(entities, safeId(input.sourceEntityId, "entity"));
      const target = resolveEntity(entities, safeId(input.targetEntityId, "entity"));

      if (!source || !target || source.id === target.id) continue;
      const type = normalizeEntityRelationType(input.type);
      const existing = relations.find((relation) => (
        relation.sourceEntityId === source.id &&
        relation.targetEntityId === target.id &&
        relation.type === type
      ));

      if (existing) {
        existing.articleIds = uniqueStrings([...existing.articleIds, sourceArticleId]);
        existing.description = String(input.description || existing.description || "").trim();
        existing.strength = Math.max(existing.strength, Math.max(0, Math.min(1, Number(input.strength) || 0.5)));
        existing.updatedAt = now;
        changedRelations.push(existing);
        continue;
      }

      const relation = {
        id: `relation_${hashText(`${source.id}\n${type}\n${target.id}`).slice(0, 20)}`,
        sourceEntityId: source.id,
        targetEntityId: target.id,
        type,
        description: String(input.description || "").trim(),
        strength: Math.max(0, Math.min(1, Number(input.strength) || 0.5)),
        articleIds: [sourceArticleId],
        createdAt: now,
        updatedAt: now
      };
      relations.push(relation);
      changedRelations.push(relation);
    }

    await atomicWriteJson(path.join(getRoot(), "relations.json"), { version: 1, relations });
    return changedRelations;
  }

  async function readWatches() {
    await ensureLibrary();
    const data = await readJson(path.join(getRoot(), "watches.json"), { version: 1, watches: [] });
    return Array.isArray(data?.watches) ? data.watches : [];
  }

  async function upsertWatch(input) {
    const watches = await readWatches();
    const now = new Date().toISOString();
    const id = safeId(input.id, "watch");
    const index = watches.findIndex((watch) => watch.id === id);
    const watch = {
      ...(index >= 0 ? watches[index] : {}),
      ...input,
      id,
      createdAt: index >= 0 ? watches[index].createdAt : input.createdAt || now,
      updatedAt: now
    };

    if (index >= 0) watches[index] = watch;
    else watches.push(watch);
    await atomicWriteJson(path.join(getRoot(), "watches.json"), { version: 1, watches });
    return watch;
  }

  async function removeWatch(watchId) {
    const watches = await readWatches();
    const id = safeId(watchId, "watch");
    const nextWatches = watches.filter((watch) => watch.id !== id);
    await atomicWriteJson(path.join(getRoot(), "watches.json"), { version: 1, watches: nextWatches });
    const removed = watches.length !== nextWatches.length;
    if (removed) {
      const items = await readExploreItems();
      const nextItems = items.filter((item) => item.watchId !== id);
      await atomicWriteJson(path.join(getRoot(), "explore.json"), { version: 1, items: nextItems });
    }
    return removed;
  }

  async function readExploreItems() {
    await ensureLibrary();
    const data = await readJson(path.join(getRoot(), "explore.json"), { version: 1, items: [] });
    return Array.isArray(data?.items) ? data.items : [];
  }

  async function upsertExploreItems(inputs) {
    const items = await readExploreItems();
    const byId = new Map(items.map((item) => [item.id, item]));

    for (const input of Array.isArray(inputs) ? inputs : []) {
      const id = safeId(input.id, "explore");
      const existing = byId.get(id);
      byId.set(id, {
        ...(existing || {}),
        ...input,
        id,
        read: existing?.read === true || input.read === true
      });
    }

    const nextItems = Array.from(byId.values())
      .sort((left, right) => Date.parse(right.publishedAt || right.discoveredAt || 0) - Date.parse(left.publishedAt || left.discoveredAt || 0))
      .slice(0, 2000);
    await atomicWriteJson(path.join(getRoot(), "explore.json"), { version: 1, items: nextItems });
    return nextItems;
  }

  async function markExploreItemRead(itemId) {
    const items = await readExploreItems();
    const id = safeId(itemId, "explore");
    const item = items.find((candidate) => candidate.id === id);
    if (!item) return null;
    item.read = true;
    await atomicWriteJson(path.join(getRoot(), "explore.json"), { version: 1, items });
    return item;
  }

  async function readReadingProgress() {
    await ensureLibrary();
    const data = await readJson(path.join(getRoot(), "reading-progress.json"), { version: 1, entries: [] });
    return Array.isArray(data?.entries) ? data.entries : [];
  }

  async function getReadingProgress(url) {
    const key = String(url || "").trim();
    if (!key) return null;
    return (await readReadingProgress()).find((entry) => entry.url === key) || null;
  }

  async function upsertReadingProgress(input = {}) {
    const url = String(input.url || "").trim().slice(0, 4000);
    if (!url) return null;

    const entries = await readReadingProgress();
    const index = entries.findIndex((entry) => entry.url === url);
    const scrollHeight = Math.max(0, Number(input.scrollHeight) || 0);
    const viewportHeight = Math.max(0, Number(input.viewportHeight) || 0);
    const maxScroll = Math.max(0, scrollHeight - viewportHeight);
    const scrollY = Math.max(0, Math.min(maxScroll, Number(input.scrollY) || 0));
    const ratio = Math.max(0, Math.min(1, maxScroll > 0 ? scrollY / maxScroll : 0));
    const existing = index >= 0 ? entries[index] : null;

    if (
      existing
      && Math.abs((Number(existing.scrollY) || 0) - scrollY) <= 8
      && Math.abs((Number(existing.scrollHeight) || 0) - scrollHeight) <= 8
      && Math.abs((Number(existing.viewportHeight) || 0) - viewportHeight) <= 8
    ) {
      return existing;
    }

    const entry = {
      url,
      scrollY,
      ratio,
      scrollHeight,
      viewportHeight,
      updatedAt: new Date().toISOString()
    };

    if (index >= 0) entries[index] = entry;
    else entries.push(entry);

    const nextEntries = entries
      .sort((left, right) => Date.parse(right.updatedAt || 0) - Date.parse(left.updatedAt || 0))
      .slice(0, 500);
    await atomicWriteJson(path.join(getRoot(), "reading-progress.json"), { version: 1, entries: nextEntries });
    return entry;
  }

  async function removeExploreItems(itemIds) {
    const ids = new Set((Array.isArray(itemIds) ? itemIds : []).map((itemId) => safeId(itemId, "explore")));
    if (ids.size === 0) return 0;
    const items = await readExploreItems();
    const nextItems = items.filter((item) => !ids.has(item.id));
    await atomicWriteJson(path.join(getRoot(), "explore.json"), { version: 1, items: nextItems });
    return items.length - nextItems.length;
  }

  function resolveEntity(entities, entityId) {
    let entity = entities.get(entityId);
    const seen = new Set();

    while (entity?.redirectTo && !seen.has(entity.id)) {
      seen.add(entity.id);
      entity = entities.get(entity.redirectTo);
    }

    return entity || null;
  }

  async function upsertEntity(input) {
    await ensureLibrary();
    const entityId = safeId(input.id, "entity");
    const metaPath = getEntityMetaPath(entityId);
    const notePath = getEntityNotePath(entityId);
    const legacyPath = getLegacyEntityPath(entityId);
    const existingMeta = await readJson(metaPath, null);
    const existingNote = existingMeta ? await readText(notePath) : "";
    const legacyText = existingMeta ? "" : await readText(legacyPath);
    const existing = existingMeta
      ? entityFromDocument(entityId, existingMeta, existingNote)
      : legacyText ? entityFromMarkdown(path.basename(legacyPath), legacyText) : null;

    const now = new Date().toISOString();
    const candidate = {
      id: entityId,
      type: normalizeEntityType(input.type || existing?.type),
      title: String(input.title || existing?.title || entityId).trim(),
      aliases: uniqueStrings([...(existing?.aliases || []), ...(input.aliases || [])]),
      createdAt: existing?.createdAt || input.createdAt || now,
      updatedAt: existing?.updatedAt || now,
      body: String(Object.prototype.hasOwnProperty.call(input, "body")
        ? input.body || ""
        : existing?.body || input.description || "").trim()
    };
    const unchanged = existing &&
      existing.type === candidate.type &&
      existing.title === candidate.title &&
      JSON.stringify(existing.aliases) === JSON.stringify(candidate.aliases) &&
      existing.body === candidate.body;

    if (unchanged && existingMeta) {
      return existing;
    }

    const entity = {
      ...candidate,
      updatedAt: now
    };
    await Promise.all([
      atomicWriteJson(metaPath, entityDocumentMeta(entity)),
      atomicWriteFile(notePath, entity.body ? `${entity.body}\n` : "")
    ]);
    if (legacyText) await fs.rm(legacyPath, { force: true });

    return {
      ...entity,
      description: firstParagraph(entity.body)
    };
  }

  async function editEntity(entityId, oldText, newText) {
    await ensureLibrary();
    const entities = await readEntities();
    const entity = resolveEntity(entities, safeId(entityId, "entity"));
    const previous = String(oldText || "");
    const replacement = String(newText || "");

    if (!entity || entity.type === "redirect") throw new Error("ENTITY_MISSING");
    if (!previous) throw new Error("ENTITY_EDIT_OLD_TEXT_EMPTY");

    const firstIndex = entity.body.indexOf(previous);
    if (firstIndex < 0) return { edited: false, id: entity.id, message: "old text was not found in the entity body." };
    if (entity.body.indexOf(previous, firstIndex + previous.length) >= 0) {
      return { edited: false, id: entity.id, message: "old text is not unique; provide more surrounding text." };
    }

    const body = `${entity.body.slice(0, firstIndex)}${replacement}${entity.body.slice(firstIndex + previous.length)}`.trim();
    if (!body) throw new Error("ENTITY_BODY_EMPTY");
    const updated = await upsertEntity({ ...entity, body });
    return { edited: true, id: updated.id, title: updated.title, characters: updated.body.length };
  }

  async function writeEntityRedirect(fromId, toId) {
    const redirect = {
      id: safeId(fromId, "entity"),
      redirectTo: safeId(toId, "entity")
    };
    await Promise.all([
      atomicWriteJson(getEntityMetaPath(redirect.id), entityDocumentMeta(redirect)),
      atomicWriteFile(getEntityNotePath(redirect.id), "")
    ]);
    await fs.rm(getLegacyEntityPath(redirect.id), { force: true });
    return redirect;
  }

  async function readStore() {
    await ensureLibrary();
    const store = createEmptyStore();
    const entities = await readEntities();
    store.entities = Array.from(entities.values()).filter((entity) => entity.type !== "redirect");
    store.entityRelations = await readEntityRelations();
    let articleIds = [];

    try {
      articleIds = await fs.readdir(getArticlesDir());
    } catch {
      return store;
    }

    for (const rawArticleId of articleIds) {
      const articleId = safeId(rawArticleId, "article");
      const articleDir = getArticleDir(articleId);
      const meta = await readJson(path.join(articleDir, "meta.json"), null);

      if (!meta || meta.id !== articleId) {
        continue;
      }

      const artifacts = await readJson(path.join(articleDir, "artifacts.json"), {});
      const sourceText = await readText(path.join(articleDir, "source.txt"));
      const noteMarkdown = await readText(path.join(articleDir, "note.md"));
      const qaMarkdown = await readText(path.join(articleDir, "qa.md"));
      const createdAt = normalizeTimestamp(meta.createdAt);
      const updatedAt = normalizeTimestamp(meta.updatedAt, createdAt);
      const article = {
        ...meta,
        id: articleId,
        createdAt,
        lastOpenedAt: normalizeTimestamp(meta.lastOpenedAt, updatedAt),
        collectionIds: Array.isArray(meta.collectionIds) ? meta.collectionIds : []
      };

      delete article.source;
      delete article.index;
      delete article.indexStatus;
      store.articles.push(article);

      if (sourceText || meta.source) {
        store.articleSourceTexts.push({
          id: meta.source?.id || `source_${articleId}`,
          articleId,
          url: meta.source?.url || article.url,
          title: meta.source?.title || article.title,
          siteName: meta.source?.siteName || article.siteName,
          readableText: sourceText,
          textLength: sourceText.length,
          textHash: meta.source?.textHash || hashText(sourceText),
          extractionMethod: meta.source?.extractionMethod || "unknown",
          extractionQuality: meta.source?.extractionQuality || "low",
          extractionNote: meta.source?.extractionNote || "",
          createdAt: normalizeTimestamp(meta.source?.createdAt, createdAt),
          updatedAt: normalizeTimestamp(meta.source?.updatedAt, updatedAt)
        });
      }

      const mentions = Array.isArray(artifacts.entityMentions) ? artifacts.entityMentions : [];
      const indexStatus = ["pending", "ready", "failed"].includes(meta.indexStatus)
        ? meta.indexStatus
        : (noteMarkdown.trim() ? "ready" : "pending");

      if (meta.indexStatus || noteMarkdown.trim() || mentions.length > 0) {
        const indexEntities = mentions.map((mention) => {
          const canonical = resolveEntity(entities, mention.entityId);

          return {
            id: canonical?.id || safeId(mention.entityId, "entity"),
            name: canonical?.title || String(mention.name || mention.entityId || "Entity"),
            type: canonical?.type || normalizeEntityType(mention.type),
            description: canonical?.description || String(mention.description || mention.role || ""),
            entityMarkdown: canonical?.body || "",
            aliases: canonical?.aliases || [],
            entityCreatedAt: canonical?.createdAt || "",
            entityUpdatedAt: canonical?.updatedAt || "",
            role: String(mention.role || ""),
            importance: Number.isFinite(mention.importance) ? mention.importance : 0.5,
            source: mention.source === "assistant" ? "assistant" : "indexing"
          };
        });

        store.articleIndexes.push({
          id: meta.index?.id || `index_${articleId}`,
          articleId,
          status: indexStatus,
          articleKind: meta.index?.articleKind || "general",
          sourceTextId: meta.source?.id || `source_${articleId}`,
          entities: indexEntities,
          markdown: noteMarkdown.trim(),
          qaMarkdown: qaMarkdown.trim(),
          error: meta.index?.error || "",
          createdAt: normalizeTimestamp(meta.index?.createdAt, createdAt),
          updatedAt: normalizeTimestamp(meta.index?.updatedAt, updatedAt)
        });
      }

      store.excerpts.push(...(Array.isArray(artifacts.excerpts) ? artifacts.excerpts : []).map((item) => ({ ...item, articleId })));
      store.words.push(...(Array.isArray(artifacts.wordOccurrences) ? artifacts.wordOccurrences : []).map((item) => ({ ...item, articleId })));
      store.aiThreads.push(...(Array.isArray(artifacts.aiThreads) ? artifacts.aiThreads : []).map((item) => ({ ...item, articleId })));
    }

    return store;
  }

  async function writeStore(store) {
    await ensureLibrary();
    const currentEntities = await readEntities();

    for (const article of store.articles) {
      const articleId = safeId(article.id, "article");
      const articleDir = getArticleDir(articleId);
      const source = store.articleSourceTexts.find((item) => item.articleId === articleId) || null;
      const index = store.articleIndexes.find((item) => item.articleId === articleId) || null;
      const excerpts = store.excerpts.filter((item) => item.articleId === articleId);
      const words = store.words.filter((item) => item.articleId === articleId);
      const aiThreads = store.aiThreads.filter((item) => item.articleId === articleId);
      const entityMentions = [];

      for (const entityRecord of Array.isArray(index?.entities) ? index.entities : []) {
        const entityId = safeId(entityRecord.id, "entity");
        const current = resolveEntity(currentEntities, entityId);
        const hasEntityMarkdown = Object.prototype.hasOwnProperty.call(entityRecord, "entityMarkdown");
        const nextBody = hasEntityMarkdown
          ? String(entityRecord.entityMarkdown || "")
          : current && entityRecord.description && entityRecord.description !== current.description
            ? replaceFirstParagraph(current.body, entityRecord.description)
            : (current?.body || entityRecord.description);
        const canonical = await upsertEntity({
          id: current?.id || entityId,
          title: entityRecord.name || current?.title,
          type: entityRecord.type || current?.type,
          aliases: entityRecord.aliases || current?.aliases,
          body: nextBody,
          description: entityRecord.description
        });
        currentEntities.set(canonical.id, canonical);
        entityMentions.push({
          entityId: canonical.id,
          role: String(entityRecord.role || entityRecord.description || "").trim(),
          importance: Number.isFinite(entityRecord.importance) ? entityRecord.importance : 0.5,
          source: entityRecord.source === "assistant" ? "assistant" : "indexing"
        });
      }

      const sourceMeta = source ? {
        id: source.id,
        url: source.url,
        title: source.title,
        siteName: source.siteName,
        textHash: source.textHash || hashText(source.readableText),
        extractionMethod: source.extractionMethod,
        extractionQuality: source.extractionQuality,
        extractionNote: source.extractionNote,
        createdAt: toIsoTimestamp(source.createdAt),
        updatedAt: toIsoTimestamp(source.updatedAt)
      } : null;
      const meta = {
        ...article,
        id: articleId,
        createdAt: toIsoTimestamp(article.createdAt),
        updatedAt: toIsoTimestamp(index?.updatedAt || source?.updatedAt || article.lastOpenedAt || article.createdAt),
        lastOpenedAt: toIsoTimestamp(article.lastOpenedAt || article.createdAt),
        indexStatus: index?.status || "collected",
        source: sourceMeta,
        index: index ? {
          id: index.id,
          articleKind: index.articleKind || "general",
          error: index.error || "",
          createdAt: toIsoTimestamp(index.createdAt),
          updatedAt: toIsoTimestamp(index.updatedAt)
        } : null
      };

      await fs.mkdir(articleDir, { recursive: true });
      await Promise.all([
        atomicWriteJson(path.join(articleDir, "meta.json"), meta),
        atomicWriteFile(path.join(articleDir, "source.txt"), source?.readableText || ""),
        atomicWriteFile(path.join(articleDir, "note.md"), index?.markdown ? `${String(index.markdown).trim()}\n` : ""),
        atomicWriteFile(path.join(articleDir, "qa.md"), index?.qaMarkdown ? `${String(index.qaMarkdown).trim()}\n` : ""),
        atomicWriteJson(path.join(articleDir, "artifacts.json"), {
          entityMentions,
          excerpts,
          wordOccurrences: words,
          aiThreads
        })
      ]);
    }

    const wordEntries = new Map();

    for (const occurrence of store.words) {
      const key = String(occurrence.word || "").trim().toLocaleLowerCase("en-US");

      if (key && !wordEntries.has(key)) {
        wordEntries.set(key, {
          word: occurrence.word,
          phonetic: occurrence.phonetic || "",
          translation: occurrence.translation || "",
          definition: occurrence.definition || ""
        });
      }
    }

    await atomicWriteJson(path.join(getRoot(), "wordbook.json"), {
      version: 1,
      entries: Array.from(wordEntries.values())
    });
  }

  async function removeArticle(articleId) {
    const normalizedArticleId = safeId(articleId, "article");
    const articleDir = getArticleDir(normalizedArticleId);
    const artifacts = await readJson(path.join(articleDir, "artifacts.json"), { entityMentions: [] });
    const entities = await readEntities();
    const candidateEntityIds = new Set((Array.isArray(artifacts.entityMentions) ? artifacts.entityMentions : [])
      .map((mention) => resolveEntity(entities, safeId(mention.entityId, "entity"))?.id)
      .filter(Boolean));

    await fs.rm(articleDir, { recursive: true, force: true });
    const relations = await readEntityRelations();
    const nextRelations = relations
      .map((relation) => ({
        ...relation,
        articleIds: relation.articleIds.filter((candidateId) => candidateId !== normalizedArticleId)
      }))
      .filter((relation) => relation.articleIds.length > 0);
    await atomicWriteJson(path.join(getRoot(), "relations.json"), { version: 1, relations: nextRelations });

    const referencedEntityIds = new Set();
    const remainingArticleIds = await fs.readdir(getArticlesDir()).catch(() => []);
    await Promise.all(remainingArticleIds.map(async (remainingArticleId) => {
      const remainingArtifacts = await readJson(path.join(getArticleDir(remainingArticleId), "artifacts.json"), { entityMentions: [] });
      for (const mention of Array.isArray(remainingArtifacts.entityMentions) ? remainingArtifacts.entityMentions : []) {
        const canonical = resolveEntity(entities, safeId(mention.entityId, "entity"));
        if (canonical) referencedEntityIds.add(canonical.id);
      }
    }));
    for (const relation of nextRelations) {
      const source = resolveEntity(entities, relation.sourceEntityId);
      const target = resolveEntity(entities, relation.targetEntityId);
      if (source) referencedEntityIds.add(source.id);
      if (target) referencedEntityIds.add(target.id);
    }

    const orphanCanonicalIds = new Set(Array.from(candidateEntityIds).filter((entityId) => !referencedEntityIds.has(entityId)));
    const removedEntityIds = [];
    for (const entity of entities.values()) {
      const canonical = resolveEntity(entities, entity.id);
      if (!canonical || !orphanCanonicalIds.has(canonical.id)) continue;
      await Promise.all([
        fs.rm(getEntityDir(entity.id), { recursive: true, force: true }),
        fs.rm(getLegacyEntityPath(entity.id), { force: true })
      ]);
      removedEntityIds.push(entity.id);
    }

    return { removedEntityIds };
  }

  async function writeArticleNote(articleId, markdown) {
    const articleDir = getArticleDir(articleId);
    await fs.mkdir(articleDir, { recursive: true });
    await atomicWriteFile(path.join(articleDir, "note.md"), markdown ? `${String(markdown).trim()}\n` : "");
  }

  async function writeArticleQA(articleId, markdown) {
    const articleDir = getArticleDir(articleId);
    await fs.mkdir(articleDir, { recursive: true });
    await atomicWriteFile(path.join(articleDir, "qa.md"), markdown ? `${String(markdown).trim()}\n` : "");
  }

  async function appendIndexingLog(record) {
    await ensureLibrary();
    const filePath = path.join(getRoot(), "indexing-log.jsonl");
    await fs.appendFile(filePath, `${JSON.stringify(record)}\n`, "utf8");
  }

  async function writeTrajectory(trajectory) {
    await ensureLibrary();
    const trajectoryId = safeId(trajectory?.trajectory_id || trajectory?.session_id, "trajectory");
    const nextTrajectory = {
      ...trajectory,
      trajectory_id: trajectoryId
    };
    await atomicWriteJson(path.join(getTrajectoriesDir(), `${trajectoryId}.json`), nextTrajectory);
    return nextTrajectory;
  }

  async function readTrajectory(trajectoryId) {
    const safeTrajectoryId = safeId(trajectoryId, "trajectory");
    return readJson(path.join(getTrajectoriesDir(), `${safeTrajectoryId}.json`), null);
  }

  async function listTrajectories(limit = 100) {
    await ensureLibrary();
    const fileNames = await fs.readdir(getTrajectoriesDir()).catch(() => []);
    const trajectories = await Promise.all(fileNames
      .filter((fileName) => fileName.endsWith(".json"))
      .map((fileName) => readJson(path.join(getTrajectoriesDir(), fileName), null)));

    return trajectories
      .filter(Boolean)
      .map((trajectory) => {
        const steps = Array.isArray(trajectory.steps) ? trajectory.steps : [];
        const toolCallCount = steps.reduce((total, step) => total + (Array.isArray(step.tool_calls) ? step.tool_calls.length : 0), 0);

        return {
          id: trajectory.trajectory_id || trajectory.session_id,
          schemaVersion: trajectory.schema_version || "",
          articleId: trajectory.extra?.article_id || "",
          title: trajectory.extra?.article_title || "Untitled article",
          status: trajectory.extra?.status || "unknown",
          startedAt: trajectory.extra?.started_at || steps[0]?.timestamp || "",
          finishedAt: trajectory.extra?.finished_at || "",
          model: trajectory.agent?.model_name || "",
          stepCount: steps.length,
          toolCallCount,
          promptTokens: trajectory.final_metrics?.total_prompt_tokens || 0,
          completionTokens: trajectory.final_metrics?.total_completion_tokens || 0
        };
      })
      .sort((left, right) => Date.parse(right.startedAt || "") - Date.parse(left.startedAt || ""))
      .slice(0, Math.min(500, Math.max(1, Number(limit) || 100)));
  }

  function resolveLibraryPath(relativePath) {
    const root = path.resolve(getRoot());
    const resolved = path.resolve(root, String(relativePath || ""));

    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
      throw new Error("LIBRARY_PATH_INVALID");
    }

    return resolved;
  }

  return {
    getRoot,
    getArticlesDir,
    getEntitiesDir,
    getMediaDir,
    getTrajectoriesDir,
    getArticleDir,
    getEntityDir,
    ensureLibrary,
    readEntities,
    findEntityCandidates,
    resolveEntity,
    readEntityRelations,
    upsertEntityRelations,
    readWatches,
    upsertWatch,
    removeWatch,
    readExploreItems,
    upsertExploreItems,
    markExploreItemRead,
    readReadingProgress,
    getReadingProgress,
    upsertReadingProgress,
    removeExploreItems,
    readStore,
    writeStore,
    upsertEntity,
    editEntity,
    writeEntityRedirect,
    writeArticleNote,
    writeArticleQA,
    removeArticle,
    appendIndexingLog,
    writeTrajectory,
    readTrajectory,
    listTrajectories,
    resolveLibraryPath,
    parseFrontmatter,
    firstParagraph
  };
}

module.exports = {
  createLibraryRepository,
  parseFrontmatter,
  serializeEntityMarkdown,
  firstParagraph,
  normalizeEntityIdentity,
  scoreEntitySimilarity
};
