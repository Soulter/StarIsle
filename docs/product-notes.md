# Knowledge Browser Notes

## Current Commits

- `bf83bb3` Baseline Electron knowledge browser
- `e20fb6d` Add immersive translation controls
- `2e017a0` Add selection action popover

## Implemented Surface

- Electron app with a restrained browser shell.
- Main sections: `Read`, `Collection`, `Explore`.
- `Read` owns both the home omnibox and embedded browser view.
- Embedded page is rendered with Electron `WebContentsView`.
- Native browser bounds are driven by renderer-measured sidebar, toolbar, and AI panel width.

## Immersive Translation

- Manual start from the AI panel.
- BYOK OpenAI key, stored in Electron user data through `safeStorage` when available.
- Configurable OpenAI-compatible API base.
- Uses Chat Completions, not Responses API.
- Translates only visible DOM blocks.
- When translate mode is active, the renderer polls visible blocks so scrolling continues translation.
- Already translated blocks are skipped in the page DOM.
- Prompt keeps established technical terms, product names, model names, API/library names, acronyms, commands, variables, citations, and code-like phrases in the source language when that is more natural for technical readers.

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

First version:

- Trigger only for a double-clicked single word.
- In that case, do not show excerpt/ask controls.
- Show only:
  - concise English-to-Chinese definition
  - `＋ 单词本`
- On click, save locally to Electron user data as `wordbook.json`:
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

Open questions:

- Whether to bundle ECDICT directly or provide a first-run import/download step.
- Whether OpenAI should later generate a contextual Chinese gloss after the local dictionary lookup.
