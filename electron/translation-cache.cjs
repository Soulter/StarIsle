const fs = require("node:fs/promises");
const path = require("node:path");

function createTranslationCache(getFilePath, options = {}) {
  const version = Math.max(1, Number(options.version) || 1);
  const maxEntries = Math.max(1, Number(options.maxEntries) || 3000);
  const entries = new Map();
  let loadTask = null;
  let writeTask = Promise.resolve();

  function trim() {
    while (entries.size > maxEntries) {
      entries.delete(entries.keys().next().value);
    }
  }

  async function load() {
    if (!loadTask) {
      loadTask = (async () => {
        try {
          const parsed = JSON.parse(await fs.readFile(getFilePath(), "utf8"));

          if (parsed?.version !== version || !Array.isArray(parsed.entries)) {
            return;
          }

          for (const item of parsed.entries) {
            const key = String(item?.key || "").trim();
            const translation = String(item?.translation || "").trim();

            if (!key || !translation) {
              continue;
            }

            entries.set(key, {
              translation,
              updatedAt: Number(item.updatedAt) || 0
            });
          }

          trim();
        } catch (error) {
          if (error?.code !== "ENOENT") {
            entries.clear();
          }
        }
      })();
    }

    await loadTask;
  }

  async function getMany(keys) {
    await load();
    const matches = new Map();

    for (const rawKey of keys || []) {
      const key = String(rawKey || "").trim();
      const cached = entries.get(key);

      if (!cached) {
        continue;
      }

      // Refresh insertion order so frequently reused translations survive eviction.
      entries.delete(key);
      entries.set(key, cached);
      matches.set(key, cached.translation);
    }

    return matches;
  }

  async function persist() {
    writeTask = writeTask.catch(() => undefined).then(async () => {
      const filePath = getFilePath();
      const temporaryPath = `${filePath}.${process.pid}.tmp`;
      const payload = {
        version,
        entries: Array.from(entries, ([key, value]) => ({
          key,
          translation: value.translation,
          updatedAt: value.updatedAt
        }))
      };

      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(temporaryPath, `${JSON.stringify(payload)}\n`, "utf8");
      await fs.rename(temporaryPath, filePath);
    });

    return writeTask;
  }

  async function setMany(items) {
    await load();
    const updatedAt = Date.now();
    let changed = false;

    for (const item of items || []) {
      const key = String(item?.key || "").trim();
      const translation = String(item?.translation || "").trim();

      if (!key || !translation) {
        continue;
      }

      entries.delete(key);
      entries.set(key, { translation, updatedAt });
      changed = true;
    }

    if (!changed) {
      return;
    }

    trim();
    await persist();
  }

  return {
    getMany,
    setMany,
    flush: () => writeTask
  };
}

module.exports = { createTranslationCache };
