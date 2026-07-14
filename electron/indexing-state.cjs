function createPendingArticleIndexPatch(existingIndex, patch = {}) {
  return {
    ...patch,
    status: "pending",
    entities: Array.isArray(existingIndex?.entities) ? existingIndex.entities : [],
    markdown: String(existingIndex?.markdown || ""),
    qaMarkdown: String(existingIndex?.qaMarkdown || ""),
    error: ""
  };
}

module.exports = { createPendingArticleIndexPatch };
