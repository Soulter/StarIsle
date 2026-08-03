function normalizeAvailableModels(payload) {
  if (!Array.isArray(payload?.data)) {
    return [];
  }

  return Array.from(new Set(payload.data
    .map((item) => String(item?.id || "").trim())
    .filter(Boolean)))
    .sort((left, right) => left.localeCompare(right, undefined, {
      numeric: true,
      sensitivity: "base"
    }));
}

module.exports = {
  normalizeAvailableModels
};
