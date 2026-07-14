function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function blockPriority(block, fallbackViewportHeight = 800) {
  const viewportHeight = Math.max(1, finiteNumber(block?.viewportHeight, fallbackViewportHeight));
  const top = finiteNumber(block?.top);
  const bottom = Math.max(top, finiteNumber(block?.bottom, top));
  const center = (top + bottom) / 2;
  const intersectsViewport = top < viewportHeight && bottom > 0;
  const isBelowViewport = top >= viewportHeight;
  const zone = intersectsViewport ? 0 : isBelowViewport ? 1 : 2;
  const distance = intersectsViewport
    ? Math.abs(center - viewportHeight * 0.42)
    : isBelowViewport
      ? top - viewportHeight
      : Math.abs(bottom);
  const headingBonus = /^h[1-4]$/i.test(String(block?.tag || "")) ? viewportHeight * 0.06 : 0;

  return {
    zone,
    distance: Math.max(0, distance - headingBonus),
    order: finiteNumber(block?.order, Number.MAX_SAFE_INTEGER)
  };
}

function prioritizeTranslationBlocks(blocks, limit = 6, options = {}) {
  const boundedLimit = Math.max(0, Math.floor(finiteNumber(limit, 6)));
  const fallbackViewportHeight = Math.max(1, finiteNumber(options.viewportHeight, 800));

  return (Array.isArray(blocks) ? blocks : [])
    .filter((block) => block && String(block.id || "").trim() && String(block.text || "").trim())
    .map((block) => ({ block, priority: blockPriority(block, fallbackViewportHeight) }))
    .sort((left, right) => (
      left.priority.zone - right.priority.zone
      || left.priority.distance - right.priority.distance
      || left.priority.order - right.priority.order
      || String(left.block.id).localeCompare(String(right.block.id))
    ))
    .slice(0, boundedLimit)
    .map(({ block }) => ({
      id: String(block.id),
      tag: String(block.tag || "p").toLowerCase(),
      text: String(block.text || "").trim()
    }));
}

module.exports = {
  blockPriority,
  prioritizeTranslationBlocks
};
