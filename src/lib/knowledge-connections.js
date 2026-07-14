function articleNodeId(articleId) {
  return `article:${articleId}`;
}

/** Rank explainable local-library neighbors using rare shared entities and explicit links. */
export function rankKnowledgeConnections(articleId, graph, options = {}) {
  const limit = Math.max(1, Math.min(12, Math.floor(options.limit || 4)));
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const sourceNodeId = articleNodeId(articleId);
  if (!nodeById.has(sourceNodeId)) return [];

  const entityArticles = new Map();
  const articleEntities = new Map();
  const explicitLinks = new Set();

  for (const edge of edges) {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target) continue;

    if (source.kind === "article" && target.kind === "entity") {
      if (!articleEntities.has(source.id)) articleEntities.set(source.id, new Set());
      if (!entityArticles.has(target.id)) entityArticles.set(target.id, new Set());
      articleEntities.get(source.id).add(target.id);
      entityArticles.get(target.id).add(source.id);
    } else if (target.kind === "article" && source.kind === "entity") {
      if (!articleEntities.has(target.id)) articleEntities.set(target.id, new Set());
      if (!entityArticles.has(source.id)) entityArticles.set(source.id, new Set());
      articleEntities.get(target.id).add(source.id);
      entityArticles.get(source.id).add(target.id);
    } else if (source.kind === "article" && target.kind === "article") {
      if (source.id === sourceNodeId) explicitLinks.add(target.id);
      if (target.id === sourceNodeId) explicitLinks.add(source.id);
    }
  }

  const sourceEntities = articleEntities.get(sourceNodeId) || new Set();
  const articleCount = nodes.filter((node) => node.kind === "article").length;
  const candidates = new Map();

  for (const entityId of sourceEntities) {
    const linkedArticles = entityArticles.get(entityId) || new Set();
    const rarity = 1 + Math.log((articleCount + 1) / (linkedArticles.size + 0.5));
    for (const candidateId of linkedArticles) {
      if (candidateId === sourceNodeId) continue;
      const candidate = candidates.get(candidateId) || { score: 0, entityIds: new Set(), explicit: false };
      candidate.score += rarity;
      candidate.entityIds.add(entityId);
      candidates.set(candidateId, candidate);
    }
  }

  for (const candidateId of explicitLinks) {
    const candidate = candidates.get(candidateId) || { score: 0, entityIds: new Set(), explicit: false };
    candidate.score += 3;
    candidate.explicit = true;
    candidates.set(candidateId, candidate);
  }

  return Array.from(candidates, ([nodeId, candidate]) => {
    const node = nodeById.get(nodeId);
    const sharedEntities = Array.from(candidate.entityIds)
      .map((entityId) => nodeById.get(entityId))
      .filter(Boolean)
      .sort((left, right) => (left.articleCount || Infinity) - (right.articleCount || Infinity) || left.label.localeCompare(right.label))
      .slice(0, 3)
      .map((entity) => ({ id: entity.entityId || entity.id, label: entity.label }));
    return {
      articleId: node?.articleId || nodeId.replace(/^article:/, ""),
      title: node?.label || "Untitled article",
      siteName: node?.siteName || "",
      score: Number(candidate.score.toFixed(3)),
      explicit: candidate.explicit,
      sharedEntities
    };
  })
    .sort((left, right) => right.score - left.score || left.title.localeCompare(right.title))
    .slice(0, limit);
}
