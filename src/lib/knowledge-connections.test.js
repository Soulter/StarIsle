import assert from "node:assert/strict";
import test from "node:test";

import { rankKnowledgeConnections } from "./knowledge-connections.js";

test("ranks rare shared entities above broad overlaps", () => {
  const graph = {
    nodes: [
      { id: "article:a", kind: "article", articleId: "a", label: "Current" },
      { id: "article:b", kind: "article", articleId: "b", label: "Specific neighbor" },
      { id: "article:c", kind: "article", articleId: "c", label: "Broad neighbor" },
      { id: "article:d", kind: "article", articleId: "d", label: "Another broad article" },
      { id: "entity:rare", kind: "entity", entityId: "rare", label: "Rare method", articleCount: 2 },
      { id: "entity:broad", kind: "entity", entityId: "broad", label: "Broad topic", articleCount: 3 }
    ],
    edges: [
      { id: "1", source: "article:a", target: "entity:rare" },
      { id: "2", source: "article:b", target: "entity:rare" },
      { id: "3", source: "article:a", target: "entity:broad" },
      { id: "4", source: "article:c", target: "entity:broad" },
      { id: "5", source: "article:d", target: "entity:broad" }
    ]
  };

  const ranked = rankKnowledgeConnections("a", graph);
  assert.equal(ranked[0].articleId, "b");
  assert.deepEqual(ranked[0].sharedEntities, [{ id: "rare", label: "Rare method" }]);
});

test("includes explicit article links even without shared entities", () => {
  const graph = {
    nodes: [
      { id: "article:a", kind: "article", articleId: "a", label: "Current" },
      { id: "article:b", kind: "article", articleId: "b", label: "Referenced", siteName: "Example" }
    ],
    edges: [{ id: "reference", source: "article:a", target: "article:b" }]
  };

  assert.deepEqual(rankKnowledgeConnections("a", graph), [{
    articleId: "b",
    title: "Referenced",
    siteName: "Example",
    score: 3,
    explicit: true,
    sharedEntities: []
  }]);
});

test("returns an empty list for an article outside the graph", () => {
  assert.deepEqual(rankKnowledgeConnections("missing", { nodes: [], edges: [] }), []);
});
