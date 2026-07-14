# Experiment 0714

This branch explores a simple product thesis: StarIsle should become more useful by
making the user's own library easier to trust, navigate, and revisit—not by adding
more modes.

## Shipped experiments

### Read what is on screen

Immersive translation now schedules visible blocks first, then reads ahead, then
backfills content above the viewport. A small heading bonus keeps section context
near the front without allowing headings to dominate the queue.

This replaces DOM-order batching, which could translate the beginning of a long
page while the reader was already far below it.

### Make the local graph explain itself

Article pages now surface **Nearby in your library**. Connections are ranked by
explicit article links and shared entities weighted by rarity, so a distinctive
shared method or person outranks a broad topic. Every recommendation includes its
reason instead of exposing an unexplained similarity score.

### Preserve trust during indexing

Re-indexing is now staged in memory. The last successful overview, Q&A, and entity
set remain readable while a new run is pending and if that run fails. Canonical
artifacts are replaced only after a successful indexing pass.

### Reduce interaction friction

Collection views gained instant local search across excerpts and saved words.
Article search covers titles, source metadata, complete extracted text, generated
overviews, and Q&A, returning a short explanation for full-text matches. Production
code is split by editor, graph, and document-rendering domains, reducing the initial
application entry from roughly 2.57 MB to 208 KB before gzip.

### Resume without ceremony

Web reading position is captured locally at a low frequency and restored when the
same page is reopened. Stable pages use the exact scroll offset; responsive pages
use the saved reading ratio. Explicit fragment links keep their intended anchor,
and the portable history is bounded to 500 pages.

## Verification

- Test suite: 50 passing tests (up from the 34-test baseline)
- TypeScript: clean
- Production build: clean
- Renderer QA: Collection search and article connections exercised with realistic
  local-shaped data

## Next bets

The highest-leverage follow-ups are still deliberately small:

1. Turn a cluster of related local articles into a short, cited "state of the
   question" brief rather than another generic summary.
2. Measure translation wait time at the viewport and adapt the read-ahead depth to
   scroll velocity and model latency.

These should remain explainable, reversible, and useful without requiring a new
navigation mode.
