function normalizeReadingProgress(input = {}) {
  const url = String(input.url || "").trim().slice(0, 4000);
  const scrollY = Math.max(0, Number(input.scrollY) || 0);
  const scrollHeight = Math.max(0, Number(input.scrollHeight) || 0);
  const viewportHeight = Math.max(0, Number(input.viewportHeight) || 0);
  const maxScroll = Math.max(0, scrollHeight - viewportHeight);
  const measuredRatio = maxScroll > 0 ? scrollY / maxScroll : 0;
  const ratio = Math.max(0, Math.min(1, Number.isFinite(Number(input.ratio))
    ? Number(input.ratio)
    : measuredRatio));

  return {
    url,
    scrollY: Math.min(scrollY, maxScroll || scrollY),
    ratio,
    scrollHeight,
    viewportHeight,
    updatedAt: String(input.updatedAt || new Date().toISOString())
  };
}

function chooseReadingProgressTop(progress, viewport = {}) {
  const saved = normalizeReadingProgress(progress);
  const scrollHeight = Math.max(0, Number(viewport.scrollHeight) || 0);
  const viewportHeight = Math.max(0, Number(viewport.viewportHeight) || 0);
  const maxScroll = Math.max(0, scrollHeight - viewportHeight);

  if (!saved.url || maxScroll === 0) return 0;

  const savedMaxScroll = Math.max(0, saved.scrollHeight - saved.viewportHeight);
  const heightDelta = savedMaxScroll > 0
    ? Math.abs(maxScroll - savedMaxScroll) / savedMaxScroll
    : 1;
  const target = heightDelta <= 0.2
    ? saved.scrollY
    : saved.ratio * maxScroll;

  return Math.max(0, Math.min(maxScroll, Math.round(target)));
}

module.exports = {
  chooseReadingProgressTop,
  normalizeReadingProgress
};
