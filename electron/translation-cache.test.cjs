const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createTranslationCache } = require("./translation-cache.cjs");

test("persists immersive translations and restores them in a new cache", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-translation-cache-"));
  const filePath = path.join(directory, "translations.json");
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const first = createTranslationCache(() => filePath, { version: 2, maxEntries: 3 });
  await first.setMany([
    { key: "one", translation: "一" },
    { key: "two", translation: "二" }
  ]);

  const restored = createTranslationCache(() => filePath, { version: 2, maxEntries: 3 });
  assert.deepEqual(
    Object.fromEntries(await restored.getMany(["one", "missing", "two"])),
    { one: "一", two: "二" }
  );
});

test("evicts the oldest immersive translation when the cache is full", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "starisle-translation-cache-"));
  const filePath = path.join(directory, "translations.json");
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const cache = createTranslationCache(() => filePath, { maxEntries: 2 });
  await cache.setMany([
    { key: "one", translation: "一" },
    { key: "two", translation: "二" },
    { key: "three", translation: "三" }
  ]);

  assert.deepEqual(
    Object.fromEntries(await cache.getMany(["one", "two", "three"])),
    { two: "二", three: "三" }
  );
});
