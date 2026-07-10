# Knowledge Browser Notes

## Current Commits

- `bf83bb3` Baseline Electron knowledge browser
- `e20fb6d` Add immersive translation controls
- `2e017a0` Add selection action popover
- `a9e5b98` Add local wordbook capture
- `fa08e11` Refine reading artifacts and collection UI

## Implemented Surface

- Electron app with a restrained browser shell.
- Main sections: `Read`, `Collection`, `Explore`.
- Sidebar bottom has `Settings`.
- `Read` owns both the home omnibox and embedded browser view.
- Home uses Bing daily image as the background, fetched through Electron main process, with a renderer image fallback while an older preload is still running.
- Home wallpaper can be toggled from the top-right control.
- Home wallpaper fades in after the image has loaded.
- Bing daily image metadata is shown as a low-emphasis bottom-right photo credit when available.
- Settings owns model BYOK configuration: OpenAI key, API base, and default model.
- Settings owns immersive translation configuration: auto-start on/off and target language.
- Target language is selected from a full ISO 639-1 language list plus common regional/script variants.
- Settings owns home wallpaper configuration: hidden/shown, Bing daily image, or local image.
- Local wallpaper images are copied into Electron user data and served through the internal `kb-image://wallpaper/...` protocol when the updated preload is available.
- Embedded page is rendered with Electron `WebContentsView`.
- Native browser bounds are driven by renderer-measured sidebar, toolbar, and AI panel width.

## Immersive Translation

- Defaults to auto-start while reading when enabled in Settings.
- The browser AI panel no longer shows translation controls.
- BYOK OpenAI key, stored in Electron user data through `safeStorage` when available.
- Configurable OpenAI-compatible API base.
- Uses Chat Completions, not Responses API.
- Translates visible and near-viewport DOM blocks.
- The collection window includes a buffer above and below the viewport so nearby content can be translated before the user scrolls to it.
- Hidden, collapsed, transparent, inert, `aria-hidden`, and fully clipped DOM blocks are excluded until they become visibly rendered.
- When translate mode is active, the renderer polls visible blocks so scrolling continues translation.
- Already translated blocks are skipped in the page DOM.
- Prompt requires a faithful block-by-block translation, forbids summaries or invented context (especially for headings), and keeps established technical terms, product names, model names, API/library names, acronyms, commands, variables, citations, and code-like phrases in the source language when that is more natural for technical readers.

## Selection Popover

- Injected into the embedded page from the main process.
- The page preload exposes only a narrow `sendAction(payload)` bridge.
- Multi-word selection shows:
  - `✍️ 摘录`
  - `✨ 询问`
  - one input, used as note for excerpt or question for ask.
- The popover prefers the selected paragraph/block top when there is enough viewport space above it.
- If the block-top placement would leave the viewport, it falls back near the actual selection.
- After a short idle period, the popover becomes translucent.
- Hover or input focus restores full opacity.
- Hover leave or focus out restarts the idle fade timer.
- Selection actions are sanitized in the main process and shown in the AI panel's recent `Selections` list.

## Wordbook

First version, before the unified Reading Artifacts store:

- Trigger only for a double-clicked single word.
- In that case, do not show excerpt/ask controls.
- Show only:
  - concise English-to-Chinese definition
  - `＋ 单词本`
- On click, save locally:
  - `word`
  - `sentence`
  - `source.url`
  - `source.title`
  - `createdAt`
  - `selector.exact`
  - `selector.prefix`
  - `selector.suffix`

Extraction rules:

- Do not use LLM for example sentence or source.
- Use DOM Range to locate the selected text node.
- Extract the containing sentence from the text node or nearest readable block.
- Prefer `Intl.Segmenter` sentence segmentation.
- Fallback to punctuation-based segmentation.
- `selector` follows the Web Annotation `TextQuoteSelector` idea:
  - `exact`: selected word as shown in the page
  - `prefix`: text before the word in local context
  - `suffix`: text after the word in local context

Dictionary source:

- Use ECDICT as the local English-to-Chinese source.
- Do not use WordNet as the primary dictionary because it is not English-to-Chinese.
- Current loader checks:
  - Electron user data: `ecdict.csv`
  - Project/runtime data: `data/ecdict.csv`
  - Project/runtime data: `data/ecdict.mini.csv`
- If ECDICT is absent, the popover says the local dictionary is not installed.
- Saving still works when the dictionary is absent.
- ECDICT can later be converted into a smaller local index if CSV loading becomes too heavy.

## Reading Artifacts PRD

Current target:

- Keep left navigation as `Read`, `Collection`, `Explore`.
- Do not add `Words` to the left navigation.
- Put `Words` inside `Collection` as a tab.
- Treat the opened web page as an `Article`.
- Article owns related `Words`, `Excerpts`, and `AIThreads`.
- Opening a URL alone does not create an article record.
- An article record is created or updated only when the user saves a word, excerpt, or AI chat.
- Article dedupe uses normalized URL with hash and common `utm_*` query parameters removed.
- Empty article records are filtered out of `Collection`.
- Article records capture visual metadata from the current page when an artifact is saved:
  - favicon from page icon metadata
  - main image from `og:image`/`twitter:image` first, then a readable DOM image fallback
- Main article images and favicons are downloaded into Electron user data and served back to the renderer through an internal image protocol.
- Collection keeps a stable favicon slot and falls back to a quiet generic site icon when no cached favicon is available.

Local store:

- New unified store lives in Electron user data as `reading-artifacts.json`.
- Store shape:
  - `articles`
  - `words`
  - `excerpts`
  - `aiThreads`
  - `articleSourceTexts`
  - `articleIndexes`
- Saved word records include:
  - `word`
  - dictionary `phonetic`
  - dictionary `translation`
  - fallback English `definition`
  - `sourceSentence`
  - `sourceUrl`
  - `sourceTitle`
  - `selector.exact`
  - `selector.prefix`
  - `selector.suffix`
- Saved excerpts include:
  - selected text
  - optional note
  - source article
  - `TextQuoteSelector`-style context
- Saved AI chats include:
  - selected text
  - question, defaulting to `解释这段内容`
  - assistant answer
  - source article

Read surface:

- `Read` includes both the home omnibox and embedded browser.
- Returning from `Collection` to `Read` restores the last read surface instead of always going home.
- Multi-word selection popover sends actions only after mouse release.
- Excerpt action saves immediately and shows `已保存摘录`.
- Ask action opens the AI panel, asks through Chat Completions when an OpenAI key exists, and saves the thread.
- Ask action sends a temporary pending thread first, so the panel opens immediately while the answer is generated.
- If no OpenAI key exists, ask uses a local mock answer so the artifact flow still works.
- Double-click word mode still uses DOM Range and local sentence/source extraction, not LLM.
- Word save dedupes by `articleId + lowercased word`.
- Word save shows `已加入单词本` or `已在单词本中`.

Right AI panel:

- Tabs are `Assistant`, `Excerpts`, `History`.
- `Assistant` shows the active AI thread when present.
- `Excerpts` shows excerpts for the current article.
- `History` shows AI chats for the current article.
- Empty states:
  - `No excerpts yet. Select a sentence and save your thoughts.`
  - `No AI chats yet. Select text and ask AI.`

Collection surface:

- Tabs are `Articles`, `Graph`, `Excerpts`, `Words`. Saved AI chats remain associated with their source articles but no longer have a standalone Collection tab.
- `Graph` derives a local article-entity bipartite graph from ready article indexes. Canonically matching entities merge across articles, making shared entities visible as article relationships without persisting a second graph store.
- The graph uses Sigma.js for rendering and D3 Force for its force-directed simulation. A dragged node is fixed to the pointer with `fx`/`fy` while remaining part of the active simulation, so connected nodes respond in real time; releasing it removes the constraint and lets simulation alpha decay naturally to rest. The force balance follows Obsidian's center/repel/link/link-distance model with restrained repulsion, short links, stronger damping, and a stable compact Sigma world bounding box so dragging does not rescale the entire graph. Article nodes are larger, entity nodes are colored by type, and selecting a node emphasizes its one-hop neighborhood without moving the camera.
- `Articles` shows local article image thumbnail, title, favicon/site, counts, and last-opened time.
- Clicking an article opens a right-side `Article Detail` area instead of directly reopening the URL.
- The detail area lives below the `Collection` header and `Articles / Excerpts / Words / AI Chats` tabs; those controls keep their normal styling.
- When Article Detail is open, the Articles list becomes compact: no cover thumbnail and no right-side last-opened/count block.
- Clicking the Article Detail title opens the original URL in an embedded native browser on the right without leaving Collection. The compact article list collapses into a narrow rail while the detail remains visible; the rail's expand control restores the normal article-list + detail layout.
- The embedded source browser has a small floating close control in its top-right corner; closing it uses the same animated return to article-list + detail.
- Article Detail shows icon-labelled creation time and source-text length. Clicking the source-text metadata lazily loads the locally stored readable text into a scrollable raw-text dialog.
- Article Detail is a single vertical flow, not tabs.
- Article Detail Markdown renders headings, lists, blockquotes, code blocks, inline bold/italic/code, and KaTeX formulas. Inline math supports `$...$` and `\(...\)`; display math supports `$$...$$` and `\[...\]`.
- The browser toolbar shows only the full URL in the address field. `Collect` explicitly saves the current article and immediately starts indexing; indexed articles count as collected even without excerpts, words, or AI chats.
- A successfully indexed current article shows a disabled `Collected` button. Duplicate collect requests return the existing ready index; failed indexes remain retryable.
- Right-clicking an article cover in Collection opens `Change cover`. The picker gathers page image candidates from the current DOM or fetched HTML, caches usable images locally, and lets the user choose a persistent manual cover. Later metadata refreshes do not overwrite a manual cover.
- Right-clicking an article also offers `Delete article`. An in-app confirmation dialog warns that source text, indexes, entities, excerpts, words, AI chats, and local article media will be permanently removed together.
- Ready Article Details place editable entity chips directly below the title and use one continuous BlockNote document without separate Summary or Analysis sections. Every generated document begins with a required one-paragraph summary, followed by the remaining Markdown sections. The Markdown is migrated once into persisted BlockNote nodes; formulas are stored as inline or block math nodes and rendered with KaTeX.
- `Generate` extracts readable source text, saves one latest `articleSourceText`, then generates:
  - up to 12 high-signal entities; the prompt excludes generic topic words, incidental examples, shallow mentions, and inferred entities, and local post-processing removes common trivial names
  - markdown overview
  - related Q&A markdown
- `articleIndexes` stores `pending`, `ready`, or `failed` status plus entities, editable `contentNodes`, Q&A, and error. Generated or legacy Markdown is only a one-time import source and is cleared after the nodes are persisted.
- Active indexing tasks are tracked in the Electron main process. Article Detail reports `isIndexing`, so navigation away from Read does not turn a running task into a false "previous indexing did not finish" warning; persisted `pending` is treated as stale only when no live task exists.
- Immersive translation processes up to 6 DOM blocks per request, then continues with subsequent batches through the existing automatic translation loop so the first translated content appears sooner.
- Each in-flight translation block shows a small inline circular progress indicator at the end of its source paragraph; indicators are removed when translations apply, fail, or are cleared.
- No chunks, embeddings, semantic similarity edges, graph database, or re-index UI in this version. Graph relationships currently come only from shared indexed entities.
- `Excerpts`, `Words`, and `AI Chats` are global lists enriched with their source article.
- Clicking non-article collection rows still reopens the source URL in `Read`.

Open questions:

- Whether to bundle ECDICT directly or provide a first-run import/download step.
- Whether OpenAI should later generate a contextual Chinese gloss after the local dictionary lookup.
- Whether to migrate existing `wordbook.json` entries into `reading-artifacts.json`.
