import {
  BlockNoteSchema,
  createExtension,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  defaultStyleSpecs
} from "@blocknote/core";
import type { ExtensionOptions } from "@blocknote/core";
import { BlockNoteView } from "@blocknote/mantine";
import { createReactBlockSpec, createReactInlineContentSpec, useCreateBlockNote } from "@blocknote/react";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { SigmaContainer, useCamera, useRegisterEvents, useSetSettings, useSigma } from "@react-sigma/core";
import { cjk } from "@streamdown/cjk";
import { createMathPlugin } from "@streamdown/math";
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";
import type { Simulation, SimulationLinkDatum, SimulationNodeDatum } from "d3-force";
import Graph from "graphology";
import type { Settings as SigmaSettings } from "sigma/settings";
import {
  AlarmClock,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BellPlus,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  FileText,
  FolderOpen,
  Globe2,
  Home,
  ImageOff,
  Images,
  Library,
  ListTree,
  Maximize2,
  MessageSquareText,
  Minus,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  StopCircle,
  Trash2,
  Upload,
  Wallpaper,
  Wrench,
  X
} from "lucide-react";
import katex from "katex";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent as ReactClipboardEvent, CSSProperties, FormEvent, KeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { Streamdown } from "streamdown";

import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import "@react-sigma/core/lib/style.css";
import "katex/dist/katex.min.css";
import "streamdown/styles.css";
import { rankKnowledgeConnections } from "./lib/knowledge-connections";
import { normalizeInputToUrl, restoreOriginalPageUrl } from "./lib/url";

type ReadRoute = { name: "home" } | { name: "browser"; url: string; revealToolbar?: boolean };
type CollectionRoute = { name: "collection"; articleId?: string; sourcePreviewUrl?: string };
type AppRoute = ReadRoute | CollectionRoute | { name: "explore" } | { name: "settings" };
type CollectionTab = "articles" | "graph" | "excerpts" | "words";
type CollectionArticleFilter = "collected" | "all";
type PanelTab = "assistant" | "translation" | "excerpts";
type WallpaperMode = "plain" | "bing-daily" | "custom" | "gradient";
type WallpaperSource = "bing-daily" | "local";
type DialogAnimationState = "open" | "closing";

const articleSearchMatchLabels: Record<ArticleSearchResult["match"], string> = {
  title: "title",
  metadata: "source",
  note: "overview",
  qa: "Q&A",
  source: "article text"
};

const DialogAnimationContext = createContext<DialogAnimationState>("open");

function DialogPresence<T,>({ value, children, duration = 300 }: {
  value: T | null;
  children: (value: T) => ReactNode;
  duration?: number;
}) {
  const [renderedValue, setRenderedValue] = useState<T | null>(value);
  const [closing, setClosing] = useState(false);
  const renderedValueRef = useRef<T | null>(value);
  const closeTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (value !== null) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      renderedValueRef.current = value;
      setRenderedValue(value);
      setClosing(false);
      return;
    }

    if (renderedValueRef.current === null || closeTimerRef.current !== null) return;
    setClosing(true);
    const closeDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      renderedValueRef.current = null;
      setRenderedValue(null);
      setClosing(false);
    }, closeDuration);
  }, [duration, value]);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  if (renderedValue === null) return null;
  return (
    <DialogAnimationContext.Provider value={closing ? "closing" : "open"}>
      {children(renderedValue)}
    </DialogAnimationContext.Provider>
  );
}

function useDialogAnimationState() {
  return useContext(DialogAnimationContext);
}

type RecentItem = {
  url: string;
  host: string;
  title: string;
  visitedAt: number;
  documentType: "web" | "pdf";
};

type HomeWallpaper = {
  url: string;
  title: string;
  copyright: string;
  copyrightLink: string;
};

type TargetLanguageOption = {
  value: string;
  label: string;
};

const defaultOpenAIBase = "https://api.openai.com/v1";
const defaultTargetLanguage = "Simplified Chinese";
const translationSettingsKey = "starisle:translation-settings";
const recentHistoryKey = "starisle:recent-history";
const recentHistoryLimit = 100;
const fallbackBingDailyImageUrl = "https://bingw.jasonzeng.dev/?resolution=1920x1080&index=0";
const fallbackBingDailyMetadataUrl = "https://bingw.jasonzeng.dev/?resolution=1920x1080&index=0&format=json";
const legacyHomeWallpaperEnabledKey = "starisle:home-wallpaper-enabled";
const homeWallpaperSettingsKey = "starisle:home-wallpaper-settings";
const targetLanguageOverrides: TargetLanguageOption[] = [
  { value: "Simplified Chinese", label: "Chinese, Simplified" },
  { value: "Traditional Chinese", label: "Chinese, Traditional" },
  { value: "English", label: "English" },
  { value: "Spanish (Latin America)", label: "Spanish, Latin America" },
  { value: "Spanish (Spain)", label: "Spanish, Spain" },
  { value: "Portuguese (Brazil)", label: "Portuguese, Brazil" },
  { value: "Portuguese (Portugal)", label: "Portuguese, Portugal" },
  { value: "French", label: "French" },
  { value: "German", label: "German" },
  { value: "Japanese", label: "Japanese" },
  { value: "Korean", label: "Korean" }
];
const iso639LanguageCodes = [
  "aa", "ab", "ae", "af", "ak", "am", "an", "ar", "as", "av", "ay", "az",
  "ba", "be", "bg", "bh", "bi", "bm", "bn", "bo", "br", "bs",
  "ca", "ce", "ch", "co", "cr", "cs", "cu", "cv", "cy",
  "da", "de", "dv", "dz",
  "ee", "el", "en", "eo", "es", "et", "eu",
  "fa", "ff", "fi", "fj", "fo", "fr", "fy",
  "ga", "gd", "gl", "gn", "gu", "gv",
  "ha", "he", "hi", "ho", "hr", "ht", "hu", "hy", "hz",
  "ia", "id", "ie", "ig", "ii", "ik", "io", "is", "it", "iu",
  "ja", "jv",
  "ka", "kg", "ki", "kj", "kk", "kl", "km", "kn", "ko", "kr", "ks", "ku", "kv", "kw", "ky",
  "la", "lb", "lg", "li", "ln", "lo", "lt", "lu", "lv",
  "mg", "mh", "mi", "mk", "ml", "mn", "mr", "ms", "mt", "my",
  "na", "nb", "nd", "ne", "ng", "nl", "nn", "no", "nr", "nv", "ny",
  "oc", "oj", "om", "or", "os",
  "pa", "pi", "pl", "ps", "pt",
  "qu",
  "rm", "rn", "ro", "ru", "rw",
  "sa", "sc", "sd", "se", "sg", "si", "sk", "sl", "sm", "sn", "so", "sq", "sr", "ss", "st", "su", "sv", "sw",
  "ta", "te", "tg", "th", "ti", "tk", "tl", "tn", "to", "tr", "ts", "tt", "tw", "ty",
  "ug", "uk", "ur", "uz",
  "ve", "vi", "vo",
  "wa", "wo",
  "xh",
  "yi", "yo",
  "za", "zh", "zu"
];

function getLanguageDisplayName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

function buildTargetLanguageOptions() {
  const seen = new Set<string>();
  const options = [...targetLanguageOverrides];
  const generated = iso639LanguageCodes
    .map((code) => {
      const label = getLanguageDisplayName(code);
      return { value: label, label };
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  return [...options, ...generated].filter((option) => {
    const key = option.value.toLowerCase();

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

const targetLanguageOptions = buildTargetLanguageOptions();
const assistantStreamdownPlugins = {
  cjk,
  math: createMathPlugin({ singleDollarTextMath: true })
};

function inferRecentDocumentType(url: string): "web" | "pdf" {
  try {
    const parsed = new URL(url);
    return /\.pdf$/i.test(parsed.pathname)
      || /\/pdf(?:\/|$)/i.test(parsed.pathname)
      || parsed.searchParams.get("format")?.toLowerCase() === "pdf"
      ? "pdf"
      : "web";
  } catch {
    return "web";
  }
}

function loadRecentHistory(): RecentItem[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(recentHistoryKey) || "[]");

    if (!Array.isArray(saved)) {
      return [];
    }

    const seen = new Set<string>();
    return saved.flatMap((item): RecentItem[] => {
      const url = restoreOriginalPageUrl(String(item?.url || ""));

      if (!url || seen.has(url)) {
        return [];
      }

      seen.add(url);
      const parsed = new URL(url);
      return [{
        url,
        host: parsed.host,
        title: String(item?.title || "").trim() || parsed.host,
        visitedAt: Number(item?.visitedAt) || Date.now(),
        documentType: item?.documentType === "pdf" ? "pdf" : inferRecentDocumentType(url)
      }];
    }).slice(0, recentHistoryLimit);
  } catch {
    return [];
  }
}

function persistRecentHistory(items: RecentItem[]) {
  try {
    window.localStorage.setItem(recentHistoryKey, JSON.stringify(items.slice(0, recentHistoryLimit)));
  } catch {
    // Keep the in-memory history available when persistent storage is unavailable.
  }
}

function getTargetLanguageOptions(currentLanguage: string) {
  if (!currentLanguage || targetLanguageOptions.some((option) => option.value === currentLanguage)) {
    return targetLanguageOptions;
  }

  return [
    { value: currentLanguage, label: `${currentLanguage} (current)` },
    ...targetLanguageOptions
  ];
}

function formatTimestamp(value?: number) {
  if (!value) {
    return "";
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatRecentAge(value: number, now = Date.now()) {
  const elapsed = Math.max(0, now - value);
  const minutes = Math.floor(elapsed / 60_000);

  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

function clipText(value = "", maxLength = 220) {
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}

function MathFormula({ expression, displayMode = false }: { expression: string; displayMode?: boolean }) {
  const source = expression.trim();
  let html = "";

  try {
    html = katex.renderToString(source, {
      displayMode,
      output: "htmlAndMathml",
      strict: "ignore",
      throwOnError: false,
      trust: false
    });
  } catch {
    return <code className="markdown-math-fallback">{source}</code>;
  }

  if (displayMode) {
    return (
      <div
        className="markdown-math markdown-math--block"
        contentEditable={false}
        data-math-expression={source}
        data-math-display="block"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <span
      className="markdown-math markdown-math--inline"
      contentEditable={false}
      data-math-expression={source}
      data-math-display="inline"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function renderInlineMarkdown(text = "", keyPrefix = "inline") {
  const nodes: ReactNode[] = [];
  const pattern = /(\[[^\]]+?\]\([^)]+?\)|\*\*[^*]+?\*\*|__[^_]+?__|`[^`]+?`|\\\(.+?\\\)|\$[^$\n]+?\$|\*[^*\n]+?\*)/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) {
      nodes.push(text.slice(cursor, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${nodes.length}`;

    if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]]+?)\]\(([^)]+?)\)$/);
      const href = linkMatch?.[2] || "";
      const safeHref = /^(https?:|mailto:|#)/i.test(href) ? href : "#";
      nodes.push(
        <a href={safeHref} key={key} rel="noreferrer" target="_blank">
          {renderInlineMarkdown(linkMatch?.[1] || token, `${key}-link`)}
        </a>
      );
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{renderInlineMarkdown(token.slice(2, -2), `${key}-strong`)}</strong>);
    } else if (token.startsWith("__")) {
      nodes.push(<strong key={key}>{renderInlineMarkdown(token.slice(2, -2), `${key}-strong`)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("\\(")) {
      nodes.push(<MathFormula expression={token.slice(2, -2)} key={key} />);
    } else if (token.startsWith("$")) {
      nodes.push(<MathFormula expression={token.slice(1, -1)} key={key} />);
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key}>{renderInlineMarkdown(token.slice(1, -1), `${key}-em`)}</em>);
    }

    cursor = match.index + token.length;
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }

  return nodes;
}

function MarkdownView({ markdown }: { markdown?: string }) {
  const lines = String(markdown || "").replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let orderedList: string[] = [];
  let quote: string[] = [];
  let code: string[] = [];
  let math: string[] = [];
  let inCode = false;
  let mathClosingDelimiter = "";

  function flushParagraph() {
    if (!paragraph.length) {
      return;
    }

    const content = paragraph.join(" ");
    blocks.push(<p key={`p-${blocks.length}`}>{renderInlineMarkdown(content, `p-${blocks.length}`)}</p>);
    paragraph = [];
  }

  function flushList() {
    if (list.length) {
      blocks.push(
        <ul key={`ul-${blocks.length}`}>
          {list.map((item, index) => <li key={`${item}-${index}`}>{renderInlineMarkdown(item, `ul-${blocks.length}-${index}`)}</li>)}
        </ul>
      );
      list = [];
    }

    if (orderedList.length) {
      blocks.push(
        <ol key={`ol-${blocks.length}`}>
          {orderedList.map((item, index) => <li key={`${item}-${index}`}>{renderInlineMarkdown(item, `ol-${blocks.length}-${index}`)}</li>)}
        </ol>
      );
      orderedList = [];
    }
  }

  function flushQuote() {
    if (!quote.length) {
      return;
    }

    const content = quote.join(" ");
    blocks.push(<blockquote key={`q-${blocks.length}`}>{renderInlineMarkdown(content, `q-${blocks.length}`)}</blockquote>);
    quote = [];
  }

  function flushCode() {
    if (!code.length) {
      return;
    }

    blocks.push(
      <pre key={`code-${blocks.length}`}>
        <code>{code.join("\n")}</code>
      </pre>
    );
    code = [];
  }

  function flushMath() {
    const expression = math.join("\n").trim();

    if (expression) {
      blocks.push(<MathFormula displayMode expression={expression} key={`math-${blocks.length}`} />);
    }

    math = [];
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();

    if (line.startsWith("```")) {
      if (inCode) {
        flushCode();
      } else {
        flushParagraph();
        flushList();
        flushQuote();
      }

      inCode = !inCode;
      continue;
    }

    if (inCode) {
      code.push(rawLine);
      continue;
    }

    if (mathClosingDelimiter) {
      const closingIndex = line.indexOf(mathClosingDelimiter);

      if (closingIndex === -1) {
        math.push(rawLine);
        continue;
      }

      math.push(line.slice(0, closingIndex));
      flushMath();
      const remainder = line.slice(closingIndex + mathClosingDelimiter.length).trim();
      mathClosingDelimiter = "";

      if (remainder) {
        paragraph.push(remainder);
      }

      continue;
    }

    const trimmedLine = line.trim();
    const mathOpener = trimmedLine.startsWith("$$") ? "$$" : trimmedLine.startsWith("\\[") ? "\\[" : "";

    if (mathOpener) {
      flushParagraph();
      flushList();
      flushQuote();
      const closingDelimiter = mathOpener === "$$" ? "$$" : "\\]";
      const remainder = trimmedLine.slice(mathOpener.length);
      const closingIndex = remainder.indexOf(closingDelimiter);

      if (closingIndex === -1) {
        mathClosingDelimiter = closingDelimiter;
        math.push(remainder);
      } else {
        math.push(remainder.slice(0, closingIndex));
        flushMath();
        const trailingText = remainder.slice(closingIndex + closingDelimiter.length).trim();

        if (trailingText) {
          paragraph.push(trailingText);
        }
      }

      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      flushQuote();
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    const quoted = line.match(/^>\s?(.+)$/);

    if (heading) {
      flushParagraph();
      flushList();
      flushQuote();
      const level = Math.min(heading[1].length, 4);
      const headingText = heading[2];

      if (level === 1) {
        blocks.push(<h3 data-markdown-level="1" key={`h-${blocks.length}`}>{renderInlineMarkdown(headingText, `h-${blocks.length}`)}</h3>);
      } else if (level === 2) {
        blocks.push(<h4 data-markdown-level="2" key={`h-${blocks.length}`}>{renderInlineMarkdown(headingText, `h-${blocks.length}`)}</h4>);
      } else if (level === 3) {
        blocks.push(<h5 data-markdown-level="3" key={`h-${blocks.length}`}>{renderInlineMarkdown(headingText, `h-${blocks.length}`)}</h5>);
      } else {
        blocks.push(<h6 data-markdown-level="4" key={`h-${blocks.length}`}>{renderInlineMarkdown(headingText, `h-${blocks.length}`)}</h6>);
      }
      continue;
    }

    if (bullet) {
      flushParagraph();
      flushQuote();
      orderedList = [];
      list.push(bullet[1]);
      continue;
    }

    if (ordered) {
      flushParagraph();
      flushQuote();
      list = [];
      orderedList.push(ordered[1]);
      continue;
    }

    if (quoted) {
      flushParagraph();
      flushList();
      quote.push(quoted[1]);
      continue;
    }

    paragraph.push(line.trim());
  }

  flushParagraph();
  flushList();
  flushQuote();
  flushCode();
  flushMath();

  return <div className="markdown-view">{blocks}</div>;
}

function insertPlainText(event: ReactClipboardEvent<HTMLElement>, singleLine = false) {
  event.preventDefault();
  const clipboardText = event.clipboardData.getData("text/plain");
  const text = singleLine ? clipboardText.replace(/\s+/g, " ").trim() : clipboardText.replace(/\r/g, "");
  const selection = window.getSelection();

  if (!selection?.rangeCount) {
    return;
  }

  const range = selection.getRangeAt(0);
  range.deleteContents();
  const fragment = document.createDocumentFragment();
  const lines = text.split("\n");
  let lastNode: Node | null = null;

  lines.forEach((line, index) => {
    const textNode = document.createTextNode(line);
    fragment.appendChild(textNode);
    lastNode = textNode;

    if (index < lines.length - 1) {
      const breakNode = document.createElement("br");
      fragment.appendChild(breakNode);
      lastNode = breakNode;
    }
  });

  range.insertNode(fragment);

  if (lastNode) {
    range.setStartAfter(lastNode);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

function normalizeWallpaperSettings(value: Partial<WallpaperSettings> = {}): WallpaperSettings {
  const source: WallpaperSource = value.source === "local" ? "local" : "bing-daily";

  return {
    enabled: value.enabled !== false,
    source,
    localFileName: value.localFileName || "",
    localOriginalName: value.localOriginalName || "",
    localUrl: value.localUrl || ""
  };
}

function normalizeTranslationSettings(value: Partial<TranslationSettings> = {}): TranslationSettings {
  return {
    enabled: value.enabled !== false,
    targetLanguage: value.targetLanguage?.trim() || defaultTargetLanguage
  };
}

function getInitialHomeWallpaperSettings(): WallpaperSettings {
  try {
    const raw = window.localStorage.getItem(homeWallpaperSettingsKey);

    if (raw) {
      return normalizeWallpaperSettings(JSON.parse(raw));
    }
  } catch {
    // Fall back to the legacy boolean below.
  }

  return normalizeWallpaperSettings({
    enabled: window.localStorage.getItem(legacyHomeWallpaperEnabledKey) !== "false",
    source: "bing-daily"
  });
}

function persistHomeWallpaperSettings(settings: WallpaperSettings) {
  window.localStorage.setItem(homeWallpaperSettingsKey, JSON.stringify(settings));
  window.localStorage.setItem(legacyHomeWallpaperEnabledKey, settings.enabled ? "true" : "false");
}

function getInitialTranslationSettings(): TranslationSettings {
  try {
    const raw = window.localStorage.getItem(translationSettingsKey);

    if (raw) {
      return normalizeTranslationSettings(JSON.parse(raw));
    }
  } catch {
    // Fall through to the default below.
  }

  return normalizeTranslationSettings();
}

function persistTranslationSettings(settings: TranslationSettings) {
  window.localStorage.setItem(translationSettingsKey, JSON.stringify(settings));
}

function useImageLoadAnimations() {
  useEffect(() => {
    function revealImage(image: HTMLImageElement) {
      if (image.dataset.imageLoadState !== "loaded") {
        image.dataset.imageLoadState = "loaded";
      }
    }

    function prepareImage(image: HTMLImageElement, restart = false) {
      if (restart || !image.dataset.imageLoadState) {
        image.dataset.imageLoadState = "loading";
      }

      if (image.complete) {
        window.queueMicrotask(() => {
          if (image.complete) revealImage(image);
        });
      }
    }

    function prepareImagesInNode(node: Node) {
      if (node instanceof HTMLImageElement) {
        prepareImage(node);
        return;
      }

      if (node instanceof Element) {
        node.querySelectorAll<HTMLImageElement>("img").forEach((image) => prepareImage(image));
      }
    }

    function handleImageFinished(event: Event) {
      if (event.target instanceof HTMLImageElement) {
        revealImage(event.target);
      }
    }

    document.querySelectorAll<HTMLImageElement>("img").forEach((image) => prepareImage(image));
    document.addEventListener("load", handleImageFinished, true);
    document.addEventListener("error", handleImageFinished, true);

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof HTMLImageElement) {
          prepareImage(record.target, true);
          continue;
        }

        record.addedNodes.forEach(prepareImagesInNode);
      }
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["src", "srcset"],
      childList: true,
      subtree: true
    });

    return () => {
      observer.disconnect();
      document.removeEventListener("load", handleImageFinished, true);
      document.removeEventListener("error", handleImageFinished, true);
    };
  }, []);
}

function normalizeFallbackWallpaper(data: {
  url?: string;
  title?: string;
  copyright?: string;
  copyrightlink?: string;
  copyright_link?: string;
  copyrightLink?: string;
}): HomeWallpaper | null {
  if (!data.url) {
    return null;
  }

  return {
    url: data.url,
    title: data.title || "",
    copyright: data.copyright || "",
    copyrightLink: data.copyrightLink || data.copyrightlink || data.copyright_link || ""
  };
}

function App() {
  useImageLoadAnimations();
  const [route, setRoute] = useState<AppRoute>({ name: "home" });
  const [lastReadRoute, setLastReadRoute] = useState<ReadRoute>({ name: "home" });
  const [recentItems, setRecentItems] = useState<RecentItem[]>(loadRecentHistory);
  const [notice, setNotice] = useState("");
  const [wallpaperSettings, setWallpaperSettings] = useState(getInitialHomeWallpaperSettings);
  const [translationSettings, setTranslationSettings] = useState(getInitialTranslationSettings);
  const [collectionBrowserVisible, setCollectionBrowserVisible] = useState(false);
  const [exploreBrowserVisible, setExploreBrowserVisible] = useState(false);
  const [browserDocumentType, setBrowserDocumentType] = useState<"web" | "pdf">("web");
  const translationBusyRef = useRef(false);
  const browserHostsImmersiveTranslation = browserDocumentType !== "pdf" && (
    route.name === "browser"
    || (route.name === "collection" && (collectionBrowserVisible || Boolean(route.sourcePreviewUrl)))
    || (route.name === "explore" && exploreBrowserVisible)
  );
  const activeWallpaperMode: WallpaperMode = wallpaperSettings.enabled
    ? wallpaperSettings.source === "local" ? "custom" : "bing-daily"
    : "plain";

  function applyWallpaperSettings(nextSettings: WallpaperSettings) {
    const normalized = normalizeWallpaperSettings(nextSettings);

    setWallpaperSettings(normalized);
    persistHomeWallpaperSettings(normalized);
    void window.knowledgeBrowser?.wallpaper?.saveSettings?.(normalized);
  }

  function applyTranslationSettings(nextSettings: TranslationSettings) {
    const normalized = normalizeTranslationSettings(nextSettings);

    setTranslationSettings(normalized);
    persistTranslationSettings(normalized);
    void window.knowledgeBrowser?.translation?.saveSettings?.(normalized);
  }

  useEffect(() => {
    window.knowledgeBrowser?.wallpaper?.getSettings?.().then((settings) => {
      applyWallpaperSettings(settings);
    });
    window.knowledgeBrowser?.translation?.getSettings?.().then((settings) => {
      applyTranslationSettings(settings);
    });
  }, []);

  useEffect(() => {
    return window.knowledgeBrowser?.browser.onState((state) => {
      setBrowserDocumentType(state.documentType || "web");
    });
  }, []);

  useEffect(() => {
    if (!translationSettings.enabled) {
      void window.knowledgeBrowser?.translation.clear();
      return;
    }

    if (!browserHostsImmersiveTranslation) {
      return;
    }

    let stopped = false;

    async function translateVisibleArea() {
      if (stopped || translationBusyRef.current) {
        return;
      }

      translationBusyRef.current = true;

      try {
        await window.knowledgeBrowser?.translation.translateVisible({
          targetLanguage: translationSettings.targetLanguage,
          model: ""
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error || "");

        if (!message.includes("BROWSER_NOT_OPEN")) {
          stopped = true;
        }
      } finally {
        translationBusyRef.current = false;
      }
    }

    void translateVisibleArea();
    const interval = window.setInterval(() => void translateVisibleArea(), 1100);

    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [browserHostsImmersiveTranslation, translationSettings.enabled, translationSettings.targetLanguage]);

  useEffect(() => {
    function syncNativeBrowserLayout() {
      const sidebar = document.querySelector<HTMLElement>(".app-sidebar");
      const toolbar = document.querySelector<HTMLElement>(".browser-toolbar");

      window.knowledgeBrowser?.browser.setLayout({
        sidebarWidth: sidebar?.getBoundingClientRect().width ?? 0,
        toolbarHeight: toolbar?.getBoundingClientRect().height ?? 64
      });
    }

    syncNativeBrowserLayout();
    window.addEventListener("resize", syncNativeBrowserLayout);

    return () => window.removeEventListener("resize", syncNativeBrowserLayout);
  }, [route.name]);

  useEffect(() => {
    let obscured = false;
    const syncBrowserObscuredState = () => {
      const nextObscured = Boolean(document.querySelector(
        '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'
      ));

      if (nextObscured === obscured) {
        return;
      }

      obscured = nextObscured;
      void window.knowledgeBrowser?.browser.setObscured(nextObscured);
    };
    const observer = new MutationObserver(syncBrowserObscuredState);

    observer.observe(document.body, { childList: true, subtree: true });
    syncBrowserObscuredState();

    return () => {
      observer.disconnect();
      void window.knowledgeBrowser?.browser.setObscured(false);
    };
  }, []);

  useEffect(() => {
    if (route.name !== "browser" && route.name !== "collection" && route.name !== "explore") {
      window.knowledgeBrowser?.browser.hide();
    }
  }, [route.name]);

  function rememberRecentPage(url: string, pageTitle = "", documentType?: "web" | "pdf") {
    let parsedUrl: URL;
    const originalUrl = restoreOriginalPageUrl(url);

    try {
      parsedUrl = new URL(originalUrl);
    } catch {
      return;
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return;
    }

    const host = parsedUrl.host;
    const normalizedTitle = pageTitle.trim();
    const title = normalizedTitle && normalizedTitle !== url ? normalizedTitle : host;

    setRecentItems((items) => {
      const existing = items.find((item) => item.url === originalUrl);
      const withoutDuplicate = items.filter((item) => item.url !== originalUrl);
      const nextItems = [{
        url: originalUrl,
        host,
        title: normalizedTitle ? title : existing?.title || title,
        visitedAt: Date.now(),
        documentType: documentType || existing?.documentType || inferRecentDocumentType(originalUrl)
      }, ...withoutDuplicate].slice(0, recentHistoryLimit);
      persistRecentHistory(nextItems);
      return nextItems;
    });
  }

  function openUrl(rawInput: string) {
    const normalizedInput = normalizeInputToUrl(rawInput);
    const nextUrl = normalizedInput ? restoreOriginalPageUrl(normalizedInput) : "";

    if (!nextUrl) {
      setNotice("AI features coming soon. Paste a URL to open it now.");
      window.setTimeout(() => setNotice(""), 2600);
      return;
    }

    rememberRecentPage(nextUrl);
    setNotice("");
    setLastReadRoute({ name: "browser", url: nextUrl });
    setRoute({ name: "browser", url: nextUrl });
  }

  function goHome() {
    setLastReadRoute({ name: "home" });
    setRoute({ name: "home" });
  }

  return (
    <main className={`app app--${activeWallpaperMode} app--${route.name}`}>
      <AppSidebar
        activeRoute={route.name === "collection" ? "collection" : route.name === "explore" ? "explore" : route.name === "settings" ? "settings" : "read"}
        onGoRead={() => setRoute(lastReadRoute)}
        onGoCollection={() => setRoute({ name: "collection" })}
        onGoExplore={() => setRoute({ name: "explore" })}
        onGoSettings={() => setRoute({ name: "settings" })}
      />

      {route.name === "home" ? (
        <HomePage
          notice={notice}
          recentItems={recentItems}
          wallpaperSettings={wallpaperSettings}
          onOpenUrl={openUrl}
          onWallpaperSettingsChange={applyWallpaperSettings}
        />
      ) : route.name === "browser" ? (
        <BrowserPage
          initialUrl={route.url}
          revealToolbar={route.revealToolbar === true}
          onHome={goHome}
          onOpenUrl={openUrl}
          onCurrentUrlChange={(url, title, documentType) => {
            const originalUrl = restoreOriginalPageUrl(url) || url;
            setLastReadRoute({ name: "browser", url: originalUrl });
            rememberRecentPage(originalUrl, title, documentType);
          }}
          onOpenCollectedArticle={(articleId, sourcePreviewUrl) => setRoute({ name: "collection", articleId, sourcePreviewUrl })}
          onShowNotice={setNotice}
          notice={notice}
        />
      ) : route.name === "collection" ? (
        <CollectionPage
          onOpenUrl={openUrl}
          onSourcePreviewOpenChange={setCollectionBrowserVisible}
          onReturnToRead={(url) => {
            setLastReadRoute({ name: "browser", url });
            setRoute({ name: "browser", url, revealToolbar: true });
          }}
          initialArticleId={route.articleId}
          initialSourcePreviewUrl={route.sourcePreviewUrl}
          animateBrowserHandoff={Boolean(route.articleId && route.sourcePreviewUrl)}
        />
      ) : route.name === "explore" ? (
        <ExplorePage
          onOpenUrl={openUrl}
          onPreviewOpenChange={setExploreBrowserVisible}
          onReturnToRead={(url) => {
            setLastReadRoute({ name: "browser", url });
            setRoute({ name: "browser", url, revealToolbar: true });
          }}
        />
      ) : (
        <SettingsPage
          wallpaperSettings={wallpaperSettings}
          translationSettings={translationSettings}
          onWallpaperSettingsChange={applyWallpaperSettings}
          onTranslationSettingsChange={applyTranslationSettings}
        />
      )}
    </main>
  );
}

type AppSidebarProps = {
  activeRoute: "read" | "collection" | "explore" | "settings";
  onGoRead: () => void;
  onGoCollection: () => void;
  onGoExplore: () => void;
  onGoSettings: () => void;
};

function AppSidebar({ activeRoute, onGoRead, onGoCollection, onGoExplore, onGoSettings }: AppSidebarProps) {
  return (
    <aside className="app-sidebar" aria-label="Primary">
      <div className="sidebar-brand" aria-label="StarIsle">
        <span aria-hidden="true">⛰️</span>
        <span>StarIsle</span>
      </div>
      <button
        className={activeRoute === "read" ? "sidebar-item sidebar-item--active" : "sidebar-item"}
        type="button"
        aria-current={activeRoute === "read" ? "page" : undefined}
        onClick={onGoRead}
      >
        <BookOpen size={16} strokeWidth={1.9} />
        Read
      </button>
      <button
        className={activeRoute === "collection" ? "sidebar-item sidebar-item--active" : "sidebar-item"}
        type="button"
        aria-current={activeRoute === "collection" ? "page" : undefined}
        onClick={onGoCollection}
      >
        <Library size={16} strokeWidth={1.9} />
        Collection
      </button>
      <button
        className={activeRoute === "explore" ? "sidebar-item sidebar-item--active" : "sidebar-item"}
        type="button"
        aria-current={activeRoute === "explore" ? "page" : undefined}
        onClick={onGoExplore}
      >
        <Compass size={16} strokeWidth={1.9} />
        Explore
      </button>
      <button
        className={activeRoute === "settings" ? "sidebar-item sidebar-item--active sidebar-item--settings" : "sidebar-item sidebar-item--settings"}
        type="button"
        aria-current={activeRoute === "settings" ? "page" : undefined}
        onClick={onGoSettings}
      >
        <SettingsIcon size={16} strokeWidth={1.9} />
        Settings
      </button>
    </aside>
  );
}

type HomePageProps = {
  notice: string;
  recentItems: RecentItem[];
  wallpaperSettings: WallpaperSettings;
  onOpenUrl: (input: string) => void;
  onWallpaperSettingsChange: (settings: WallpaperSettings) => void;
};

const homeWelcomeQuestions = [
  "What are you reading?",
  "What caught your eye?",
  "What are you curious about?",
  "What would you like to explore today?",
  "What are you diving into?",
  "Found something worth reading?",
  "Where are you wandering today?",
  "What looks interesting today?"
];

function HomePage({ notice, recentItems, wallpaperSettings, onOpenUrl, onWallpaperSettingsChange }: HomePageProps) {
  const [inputValue, setInputValue] = useState("");
  const [wallpaper, setWallpaper] = useState<HomeWallpaper | null>(null);
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const [historyClock, setHistoryClock] = useState(Date.now);
  const [welcomeQuestion] = useState(() => homeWelcomeQuestions[Math.floor(Math.random() * homeWelcomeQuestions.length)]);
  const inputRef = useRef<HTMLInputElement>(null);
  const wallpaperUrl = wallpaperSettings.enabled
    ? wallpaperSettings.source === "local"
      ? wallpaperSettings.localUrl || ""
      : wallpaper?.url || ""
    : "";
  const hasWallpaperMetadata = wallpaperSettings.source === "bing-daily" && Boolean(wallpaperUrl && (wallpaper?.title || wallpaper?.copyright));

  useEffect(() => {
    let cancelled = false;

    if (!wallpaperSettings.enabled || wallpaperSettings.source !== "bing-daily") {
      setWallpaper(null);
      return () => {
        cancelled = true;
      };
    }

    const wallpaperRequest = window.knowledgeBrowser?.wallpaper?.getBingDailyImage?.();

    function loadWallpaper(candidate: HomeWallpaper) {
      const image = new Image();

      image.onload = () => {
        if (!cancelled) {
          setWallpaper(candidate);
        }
      };
      image.onerror = () => {
        if (!cancelled) {
          setWallpaper(null);
        }
      };
      image.src = candidate.url;
    }

    function loadFallbackWallpaper() {
      fetch(fallbackBingDailyMetadataUrl)
        .then((response) => response.json())
        .then((data) => {
          const candidate = normalizeFallbackWallpaper(data);

          if (!cancelled && candidate) {
            loadWallpaper(candidate);
          } else if (!cancelled) {
            loadWallpaper({
              url: fallbackBingDailyImageUrl,
              title: "",
              copyright: "",
              copyrightLink: ""
            });
          }
        })
        .catch(() => {
          if (!cancelled) {
            loadWallpaper({
              url: fallbackBingDailyImageUrl,
              title: "",
              copyright: "",
              copyrightLink: ""
            });
          }
        });
    }

    if (!wallpaperRequest) {
      loadFallbackWallpaper();

      return () => {
        cancelled = true;
      };
    }

    wallpaperRequest
      .then((image) => {
        if (!cancelled && image?.url) {
          loadWallpaper(image);
        }
      })
      .catch(() => {
        if (!cancelled) {
          loadFallbackWallpaper();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [wallpaperSettings.enabled, wallpaperSettings.source]);

  useEffect(() => {
    inputRef.current?.focus();

    function handleGlobalShortcut(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "l") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }

    window.addEventListener("keydown", handleGlobalShortcut);
    return () => window.removeEventListener("keydown", handleGlobalShortcut);
  }, []);

  useEffect(() => {
    if (recentItems.length === 0) return;

    const timer = window.setInterval(() => setHistoryClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [recentItems.length]);

  function handleSubmit(value: string) {
    if (!value.trim()) {
      return;
    }

    onOpenUrl(value);
  }

  function toggleWallpaper() {
    onWallpaperSettingsChange({
      ...wallpaperSettings,
      enabled: !wallpaperSettings.enabled
    });
  }

  return (
    <section
      className="home-page"
      aria-label="New tab"
      data-has-wallpaper={wallpaperUrl ? "true" : "false"}
    >
      {wallpaperUrl ? (
        <div
          key={wallpaperUrl}
          className="home-wallpaper"
          aria-hidden="true"
          style={{ backgroundImage: `url("${wallpaperUrl}")` }}
        />
      ) : null}

      <div className="wallpaper-panel">
        <button
          className="wallpaper-toggle"
          type="button"
          aria-label={wallpaperSettings.enabled ? "Hide wallpaper" : "Show wallpaper"}
          title={wallpaperSettings.enabled ? "Hide wallpaper" : "Show wallpaper"}
          onClick={toggleWallpaper}
        >
          {wallpaperSettings.enabled ? <ImageOff size={16} strokeWidth={1.9} /> : <Wallpaper size={16} strokeWidth={1.9} />}
        </button>
      </div>

      {hasWallpaperMetadata ? (
        <div className="wallpaper-credit" aria-label="Bing daily image credit">
          {wallpaper?.title ? <span className="wallpaper-credit__title">{wallpaper.title}</span> : null}
          {wallpaper?.copyright ? (
            wallpaper.copyrightLink ? (
              <a href={wallpaper.copyrightLink} target="_blank" rel="noreferrer">
                {wallpaper.copyright}
              </a>
            ) : (
              <span>{wallpaper.copyright}</span>
            )
          ) : null}
        </div>
      ) : null}

      <div className="home-page__center">
        {!wallpaperUrl ? <h1 className="welcome">{welcomeQuestion}</h1> : null}

        <Omnibox
          inputRef={inputRef}
          value={inputValue}
          placeholder="Ask anything or paste a URL"
          onChange={setInputValue}
          onSubmit={handleSubmit}
        />

        <div className="notice-slot" role="status" aria-live="polite">
          {notice}
        </div>

        {recentItems.length > 0 ? (
          <div className="recent-history-preview" aria-label="Recent">
            {recentItems.slice(0, 3).map((item) => (
              <button
                className="recent-history-row"
                key={item.url}
                type="button"
                onClick={() => onOpenUrl(item.url)}
                title={item.url}
              >
                <span className="recent-history-row__icon" data-document-type={item.documentType} aria-hidden="true">
                  {item.documentType === "pdf" ? <FileText size={14} strokeWidth={1.9} /> : <Globe2 size={14} strokeWidth={1.9} />}
                </span>
                <span className="recent-history-row__title">{item.title || item.host}</span>
                <span className="recent-history-row__host">{item.host}</span>
                <time className="recent-history-row__time" dateTime={new Date(item.visitedAt).toISOString()}>
                  {formatRecentAge(item.visitedAt, historyClock)}
                </time>
              </button>
            ))}
            <button className="recent-history-more" type="button" onClick={() => setHistoryDialogOpen(true)}>
              <span>Recent histories</span>
              <ChevronRight size={14} strokeWidth={1.9} />
            </button>
          </div>
        ) : null}
      </div>

      <DialogPresence value={historyDialogOpen ? true : null}>
        {() => (
          <RecentHistoryDialog
            items={recentItems}
            onClose={() => setHistoryDialogOpen(false)}
            onOpen={(url) => {
              setHistoryDialogOpen(false);
              window.setTimeout(() => onOpenUrl(url), 300);
            }}
          />
        )}
      </DialogPresence>
    </section>
  );
}

function RecentHistoryDialog({ items, onClose, onOpen }: {
  items: RecentItem[];
  onClose: () => void;
  onOpen: (url: string) => void;
}) {
  const animationState = useDialogAnimationState();
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredItems = useMemo(() => {
    if (!normalizedQuery) return items;

    return items.filter((item) =>
      [item.title, item.host, item.url].some((value) => value.toLocaleLowerCase().includes(normalizedQuery))
    );
  }, [items, normalizedQuery]);

  useEffect(() => {
    if (animationState === "open") searchInputRef.current?.focus();
  }, [animationState]);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className="recent-history-dialog-backdrop"
      data-dialog-state={animationState}
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section className="recent-history-dialog" role="dialog" aria-modal="true" aria-labelledby="recent-history-dialog-title">
        <header className="recent-history-dialog__header">
          <div>
            <h2 id="recent-history-dialog-title">Recent Histories</h2>
            <p>
              {normalizedQuery ? `${filteredItems.length} of ${items.length}` : items.length}{" "}
              {items.length === 1 ? "page" : "pages"}
            </p>
          </div>
          <button className="icon-button" type="button" aria-label="Close recent histories" title="Close" onClick={onClose}>
            <X size={18} strokeWidth={1.9} />
          </button>
        </header>
        <label className="recent-history-dialog__search">
          <Search size={16} strokeWidth={1.9} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            placeholder="Search recent histories"
            aria-label="Search recent histories"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="recent-history-dialog__list">
          {filteredItems.map((item) => (
            <button key={item.url} type="button" title={item.url} onClick={() => onOpen(item.url)}>
              <span className="recent-history-dialog__icon" data-document-type={item.documentType} aria-hidden="true">
                {item.documentType === "pdf" ? <FileText size={16} strokeWidth={1.9} /> : <Globe2 size={16} strokeWidth={1.9} />}
              </span>
              <span className="recent-history-dialog__content">
                <strong>{item.title || item.host}</strong>
                <small>{item.url}</small>
              </span>
              <time>{formatTimestamp(item.visitedAt)}</time>
            </button>
          ))}
          {filteredItems.length === 0 ? (
            <div className="recent-history-dialog__empty" role="status">
              No matching histories
            </div>
          ) : null}
        </div>
      </section>
    </div>,
    document.body
  );
}

type OmniboxProps = {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
};

function Omnibox({ inputRef, value, placeholder, onChange, onSubmit }: OmniboxProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      onSubmit(value);
    }
  }

  return (
    <div className="omnibox" data-empty={!value.trim()}>
      <input
        ref={inputRef}
        className="omnibox__input"
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />

      <div className="omnibox__actions">
        <button
          className="submit-button"
          type="button"
          aria-label="Search or open"
          title="Search or open"
          onClick={() => onSubmit(value)}
        >
          <Search size={18} strokeWidth={2.1} />
        </button>
      </div>
    </div>
  );
}

type CollectionPageProps = {
  onOpenUrl: (input: string) => void;
  onSourcePreviewOpenChange: (open: boolean) => void;
  onReturnToRead: (url: string) => void;
  initialArticleId?: string;
  initialSourcePreviewUrl?: string;
  animateBrowserHandoff?: boolean;
};

type NativeBrowserBounds = { x: number; y: number; width: number; height: number };

function nativeBrowserPaneBounds(pane: HTMLElement): NativeBrowserBounds {
  const bounds = pane.getBoundingClientRect();
  return {
    x: Math.round(bounds.left + 1),
    y: Math.round(bounds.top),
    width: Math.max(0, Math.round(bounds.width - 1)),
    height: Math.max(0, Math.round(bounds.height))
  };
}

function fullReadBrowserBounds(): NativeBrowserBounds {
  const sidebarWidth = Math.round(document.querySelector<HTMLElement>(".app-sidebar")?.getBoundingClientRect().width || 0);
  const toolbarHeight = 64;
  return {
    x: sidebarWidth,
    y: toolbarHeight,
    width: Math.max(0, Math.round(window.innerWidth - sidebarWidth)),
    height: Math.max(0, Math.round(window.innerHeight - toolbarHeight))
  };
}

async function animateNativeBrowserBounds(target: NativeBrowserBounds, duration = 560) {
  const browser = window.knowledgeBrowser?.browser;

  if (!browser) {
    return;
  }

  const getBounds = browser.getBounds;
  const setBoundsFrame = browser.setBoundsFrame;

  if (!getBounds || !setBoundsFrame) {
    if (browser.animateBounds) {
      await browser.animateBounds(target, duration);
      await new Promise<void>((resolve) => window.setTimeout(resolve, duration));
    } else {
      await browser.setBounds(target);
    }
    return;
  }

  const start = await getBounds();

  if (!start || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    await browser.setBounds(target);
    return;
  }

  await new Promise<void>((resolve) => {
    let startedAt = 0;
    let previousBounds = "";

    const drawFrame = (timestamp: number) => {
      if (!startedAt) startedAt = timestamp;
      const progress = Math.min(1, (timestamp - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 4);
      const interpolate = (from: number, to: number) => Math.round(from + (to - from) * eased);
      const nextBounds = {
        x: interpolate(start.x, target.x),
        y: interpolate(start.y, target.y),
        width: interpolate(start.width, target.width),
        height: interpolate(start.height, target.height)
      };
      const signature = `${nextBounds.x}:${nextBounds.y}:${nextBounds.width}:${nextBounds.height}`;

      if (signature !== previousBounds) {
        previousBounds = signature;
        setBoundsFrame(nextBounds);
      }

      if (progress < 1) {
        window.requestAnimationFrame(drawFrame);
      } else {
        void browser.setBounds(target).then(() => resolve());
      }
    };

    window.requestAnimationFrame(drawFrame);
  });
}

type ArticleIndexEditPatch = {
  markdown?: string;
  qaMarkdown?: string;
  entities?: ArticleEntity[];
};

type CollectionKnowledgePane = {
  kind: "article" | "entity";
  id: string;
};

type StackedArticleState = {
  detail: ArticleDetail | null;
  loading: boolean;
  error: string;
};

type ArtifactDeleteTarget =
  | { kind: "excerpt"; item: ExcerptItem }
  | { kind: "word"; item: WordItem };

function CollectionPage({ onOpenUrl, onSourcePreviewOpenChange, onReturnToRead, initialArticleId = "", initialSourcePreviewUrl = "", animateBrowserHandoff = false }: CollectionPageProps) {
  const [activeTab, setActiveTab] = useState<CollectionTab>("articles");
  const [articleFilter, setArticleFilter] = useState<CollectionArticleFilter>("collected");
  const [collectionQuery, setCollectionQuery] = useState("");
  const [articleSearch, setArticleSearch] = useState<{ query: string; results: ArticleSearchResult[]; loading: boolean }>({
    query: "",
    results: [],
    loading: false
  });
  const [snapshot, setSnapshot] = useState<ArtifactsSnapshot | null>(null);
  const [selectedArticleId, setSelectedArticleId] = useState(initialArticleId);
  const [articleDetail, setArticleDetail] = useState<ArticleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [indexGeneratingArticleId, setIndexGeneratingArticleId] = useState("");
  const [detailError, setDetailError] = useState("");
  const [sourcePreviewOpen, setSourcePreviewOpen] = useState(Boolean(initialSourcePreviewUrl));
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState(initialSourcePreviewUrl);
  const [coverContextMenu, setCoverContextMenu] = useState<{ article: Article; x: number; y: number } | null>(null);
  const [coverDialogArticle, setCoverDialogArticle] = useState<Article | null>(null);
  const [coverCandidates, setCoverCandidates] = useState<ArticleCoverCandidate[]>([]);
  const [selectedCoverId, setSelectedCoverId] = useState("");
  const [coverLoading, setCoverLoading] = useState(false);
  const [coverSaving, setCoverSaving] = useState(false);
  const [coverError, setCoverError] = useState("");
  const [deleteDialogArticle, setDeleteDialogArticle] = useState<Article | null>(null);
  const [articleDeleting, setArticleDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [artifactContextMenu, setArtifactContextMenu] = useState<{ target: ArtifactDeleteTarget; x: number; y: number } | null>(null);
  const [artifactDeleteTarget, setArtifactDeleteTarget] = useState<ArtifactDeleteTarget | null>(null);
  const [artifactDeleting, setArtifactDeleting] = useState(false);
  const [artifactDeleteError, setArtifactDeleteError] = useState("");
  const [knowledgePaneTrail, setKnowledgePaneTrail] = useState<CollectionKnowledgePane[]>(() => (
    initialArticleId ? [{ kind: "article", id: initialArticleId }] : []
  ));
  const [activeKnowledgePaneIndex, setActiveKnowledgePaneIndex] = useState(initialArticleId ? 0 : -1);
  const [stackedArticleStates, setStackedArticleStates] = useState<Record<string, StackedArticleState>>({});
  const coverRequestIdRef = useRef(0);
  const articleSearchRequestIdRef = useRef(0);
  const browserPaneRef = useRef<HTMLDivElement>(null);
  const knowledgePaneScrollerRef = useRef<HTMLDivElement>(null);
  const previewWasOpenRef = useRef(false);
  const previewCloseTimerRef = useRef<number | null>(null);
  const browserHandoffPendingRef = useRef(animateBrowserHandoff);
  const browserHandoffInProgressRef = useRef(false);

  function syncCollectionBrowserBounds() {
    const pane = browserPaneRef.current;

    if (!pane) {
      return false;
    }

    const nextBounds = nativeBrowserPaneBounds(pane);

    if (browserHandoffPendingRef.current || browserHandoffInProgressRef.current) {
      return true;
    }

    void window.knowledgeBrowser?.browser.setBounds(nextBounds);
    return false;
  }

  function startCollectionBrowserHandoff(url: string) {
    const pane = browserPaneRef.current;

    if (!pane || browserHandoffInProgressRef.current) {
      return;
    }

    const nextBounds = nativeBrowserPaneBounds(pane);
    browserHandoffPendingRef.current = false;
    browserHandoffInProgressRef.current = true;

    void window.knowledgeBrowser?.browser.open(url).then(async () => {
      try {
        await animateNativeBrowserBounds(nextBounds, 560);
      } finally {
        browserHandoffInProgressRef.current = false;
      }
    }).catch(() => {
      browserHandoffInProgressRef.current = false;
      void window.knowledgeBrowser?.browser.setBounds(nextBounds);
    });
  }

  async function refreshCollection() {
    const nextSnapshot = await window.knowledgeBrowser?.artifacts?.getSnapshot();

    if (nextSnapshot) {
      setSnapshot(nextSnapshot);
    }
  }

  async function loadArticleDetail(articleId: string) {
    if (!articleId) {
      setArticleDetail(null);
      return;
    }

    setDetailLoading(true);
    setDetailError("");

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.getArticleDetail?.(articleId);
      setArticleDetail(detail || null);
    } catch {
      setDetailError("Could not load article detail.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function loadStackedArticleDetail(articleId: string) {
    if (!articleId) {
      return;
    }

    setStackedArticleStates((current) => ({
      ...current,
      [articleId]: {
        detail: current[articleId]?.detail || null,
        loading: true,
        error: ""
      }
    }));

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.getArticleDetail?.(articleId);
      setStackedArticleStates((current) => ({
        ...current,
        [articleId]: { detail: detail || null, loading: false, error: "" }
      }));
    } catch {
      setStackedArticleStates((current) => ({
        ...current,
        [articleId]: {
          detail: current[articleId]?.detail || null,
          loading: false,
          error: "Could not load article detail."
        }
      }));
    }
  }

  function openArticleDetail(article: Article) {
    setActiveTab("articles");
    closeArticleSourcePreview();
    setSelectedArticleId(article.id);
    setKnowledgePaneTrail([{ kind: "article", id: article.id }]);
    setActiveKnowledgePaneIndex(0);
    void loadArticleDetail(article.id);
  }

  function openGraphArticle(articleId: string) {
    const article = snapshot?.articles.find((item) => item.id === articleId);

    if (article) {
      openArticleDetail(article);
    }
  }

  function openArticleSourcePreview(url: string, sourcePaneIndex = 0) {
    const safeSourcePaneIndex = Math.max(0, Math.min(sourcePaneIndex, knowledgePaneTrail.length - 1));
    setKnowledgePaneTrail((current) => current.slice(0, safeSourcePaneIndex + 1));
    setActiveKnowledgePaneIndex(safeSourcePaneIndex);

    if (sourcePreviewOpen && sourcePreviewUrl === url) {
      syncCollectionBrowserBounds();
      void window.knowledgeBrowser?.browser.open(url);
      return;
    }

    setSourcePreviewUrl(url);
    setSourcePreviewOpen(true);
  }

  function closeArticleSourcePreview() {
    setSourcePreviewOpen(false);
  }

  async function expandArticleSourcePreview() {
    if (!sourcePreviewUrl || browserHandoffInProgressRef.current) {
      return;
    }

    const targetBounds = fullReadBrowserBounds();
    browserHandoffInProgressRef.current = true;

    try {
      await window.knowledgeBrowser?.browser.setPanelOpen(false);
      await animateNativeBrowserBounds(targetBounds, 560);
      await window.knowledgeBrowser?.browser.setBounds(null);
      onReturnToRead(sourcePreviewUrl);
    } finally {
      browserHandoffInProgressRef.current = false;
    }
  }

  function closeArticleDetail() {
    closeArticleSourcePreview();
    setSelectedArticleId("");
    setArticleDetail(null);
    setDetailError("");
    setKnowledgePaneTrail([]);
    setActiveKnowledgePaneIndex(-1);
    setStackedArticleStates({});
  }

  function selectCollectionTab(tab: CollectionTab) {
    setActiveTab(tab);

    if (tab !== "articles") {
      closeArticleSourcePreview();
      setSelectedArticleId("");
      setArticleDetail(null);
      setDetailError("");
      setKnowledgePaneTrail([]);
      setActiveKnowledgePaneIndex(-1);
      setStackedArticleStates({});
    }
  }

  function selectArticleFilter(filter: CollectionArticleFilter) {
    if (filter === articleFilter) {
      return;
    }

    if (filter === "collected" && selectedArticleId) {
      const selectedArticle = snapshot?.articles.find((article) => article.id === selectedArticleId);

      if (selectedArticle && !selectedArticle.isCollected) {
        closeArticleDetail();
      }
    }

    setArticleFilter(filter);
  }

  function openKnowledgePane(sourcePaneIndex: number, pane: CollectionKnowledgePane) {
    if (!pane.id) {
      return;
    }

    closeArticleSourcePreview();
    void window.knowledgeBrowser?.browser.hide();
    void window.knowledgeBrowser?.browser.setBounds(null);
    const safeSourcePaneIndex = Math.max(0, Math.min(sourcePaneIndex, knowledgePaneTrail.length - 1));
    const branch = knowledgePaneTrail.slice(0, safeSourcePaneIndex + 1);
    const existingIndex = branch.findIndex((candidate) => candidate.kind === pane.kind && candidate.id === pane.id);

    if (existingIndex >= 0) {
      setKnowledgePaneTrail(branch.slice(0, existingIndex + 1));
      setActiveKnowledgePaneIndex(existingIndex);
      return;
    }

    const nextTrail = [...branch, pane];
    setKnowledgePaneTrail(nextTrail);
    setActiveKnowledgePaneIndex(nextTrail.length - 1);

    if (pane.kind === "article" && pane.id !== selectedArticleId) {
      void loadStackedArticleDetail(pane.id);
    }
  }

  function closeKnowledgePane(paneIndex: number) {
    if (paneIndex <= 0) {
      closeArticleDetail();
      return;
    }

    setKnowledgePaneTrail((current) => current.slice(0, paneIndex));
    setActiveKnowledgePaneIndex(paneIndex - 1);
    closeArticleSourcePreview();
  }

  async function generateArticleOverview(articleId: string) {
    if (!articleId) {
      return;
    }

    setIndexGeneratingArticleId(articleId);
    setDetailError("");

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.generateArticleIndex?.(articleId);
      setArticleDetail((current) => current?.article.id === articleId ? detail || null : current);
      setStackedArticleStates((current) => current[articleId] ? {
        ...current,
        [articleId]: { detail: detail || null, loading: false, error: "" }
      } : current);
      void refreshCollection();
    } catch {
      if (articleId === selectedArticleId) {
        setDetailError("Could not generate article overview.");
      }
      setStackedArticleStates((current) => current[articleId] ? {
        ...current,
        [articleId]: {
          ...current[articleId],
          loading: false,
          error: "Could not generate article overview."
        }
      } : current);
    } finally {
      setIndexGeneratingArticleId((current) => current === articleId ? "" : current);
    }
  }

  async function saveArticleIndexEdits(articleId: string, patch: ArticleIndexEditPatch) {
    if (!articleId) {
      return;
    }

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.updateIndex?.(articleId, patch);

      if (!detail) {
        throw new Error("INDEX_UPDATE_UNAVAILABLE");
      }

      setArticleDetail((current) => current?.article.id === articleId ? detail : current);
      setStackedArticleStates((current) => current[articleId] ? {
        ...current,
        [articleId]: { detail, loading: false, error: "" }
      } : current);
      setDetailError("");
      void refreshCollection();
    } catch {
      if (articleId === selectedArticleId) {
        setDetailError("Could not save article changes.");
      }
      setStackedArticleStates((current) => current[articleId] ? {
        ...current,
        [articleId]: {
          ...current[articleId],
          error: "Could not save article changes."
        }
      } : current);
    }
  }

  function showCoverContextMenu(event: ReactMouseEvent<HTMLElement>, article: Article) {
    event.preventDefault();
    event.stopPropagation();
    setCoverContextMenu({
      article,
      x: Math.min(event.clientX, window.innerWidth - 176),
      y: Math.min(event.clientY, window.innerHeight - 86)
    });
  }

  function showArtifactContextMenu(event: ReactMouseEvent<HTMLElement>, target: ArtifactDeleteTarget) {
    event.preventDefault();
    event.stopPropagation();
    setCoverContextMenu(null);
    setArtifactContextMenu({
      target,
      x: Math.min(event.clientX, window.innerWidth - 176),
      y: Math.min(event.clientY, window.innerHeight - 52)
    });
  }

  async function openCoverDialog(article: Article) {
    const requestId = coverRequestIdRef.current + 1;
    coverRequestIdRef.current = requestId;
    setCoverContextMenu(null);
    setCoverDialogArticle(article);
    setCoverCandidates([]);
    setSelectedCoverId("");
    setCoverError("");
    setCoverLoading(true);

    try {
      const candidates = await window.knowledgeBrowser?.artifacts?.getCoverCandidates?.(article.id);

      if (!candidates) {
        throw new Error("COVER_PICKER_UNAVAILABLE");
      }

      if (requestId !== coverRequestIdRef.current) {
        return;
      }

      const nextCandidates = candidates;
      setCoverCandidates(nextCandidates);
      setSelectedCoverId(nextCandidates.find((candidate) => candidate.url === article.imageUrl)?.id || "");
    } catch {
      if (requestId === coverRequestIdRef.current) {
        setCoverError("Could not load images from this page.");
      }
    } finally {
      if (requestId === coverRequestIdRef.current) {
        setCoverLoading(false);
      }
    }
  }

  function closeCoverDialog() {
    if (coverSaving) {
      return;
    }

    coverRequestIdRef.current += 1;
    setCoverDialogArticle(null);
    setCoverCandidates([]);
    setSelectedCoverId("");
    setCoverError("");
  }

  function openDeleteDialog(article: Article) {
    setCoverContextMenu(null);
    setDeleteDialogArticle(article);
    setDeleteError("");
  }

  function closeDeleteDialog() {
    if (articleDeleting) {
      return;
    }

    setDeleteDialogArticle(null);
    setDeleteError("");
  }

  async function confirmDeleteArticle() {
    const article = deleteDialogArticle;

    if (!article || articleDeleting) {
      return;
    }

    setArticleDeleting(true);
    setDeleteError("");

    try {
      const result = await window.knowledgeBrowser?.artifacts?.deleteArticle?.(article.id);

      if (!result?.deleted) {
        throw new Error("ARTICLE_DELETE_UNAVAILABLE");
      }

      if (selectedArticleId === article.id) {
        closeArticleDetail();
      } else {
        const deletedPaneIndex = knowledgePaneTrail.findIndex((pane) => pane.kind === "article" && pane.id === article.id);
        if (deletedPaneIndex > 0) closeKnowledgePane(deletedPaneIndex);
      }

      setStackedArticleStates((current) => {
        const next = { ...current };
        delete next[article.id];
        return next;
      });

      setDeleteDialogArticle(null);
      await refreshCollection();
    } catch {
      setDeleteError("Could not delete this article.");
    } finally {
      setArticleDeleting(false);
    }
  }

  function openArtifactDeleteDialog(target: ArtifactDeleteTarget) {
    setArtifactContextMenu(null);
    setArtifactDeleteTarget(target);
    setArtifactDeleteError("");
  }

  function closeArtifactDeleteDialog() {
    if (artifactDeleting) {
      return;
    }

    setArtifactDeleteTarget(null);
    setArtifactDeleteError("");
  }

  async function confirmDeleteArtifact() {
    const target = artifactDeleteTarget;

    if (!target || artifactDeleting) {
      return;
    }

    setArtifactDeleting(true);
    setArtifactDeleteError("");

    try {
      const result = target.kind === "excerpt"
        ? await window.knowledgeBrowser?.artifacts?.deleteExcerpt?.(target.item.id)
        : await window.knowledgeBrowser?.artifacts?.deleteWord?.(target.item.id);

      if (!result?.deleted) {
        throw new Error("ARTIFACT_DELETE_UNAVAILABLE");
      }

      setArtifactDeleteTarget(null);
      await refreshCollection();
    } catch {
      setArtifactDeleteError(`Could not delete this ${target.kind}.`);
    } finally {
      setArtifactDeleting(false);
    }
  }

  async function applySelectedCover() {
    const article = coverDialogArticle;
    const candidate = coverCandidates.find((item) => item.id === selectedCoverId);

    if (!article || !candidate || coverSaving) {
      return;
    }

    setCoverSaving(true);
    setCoverError("");

    try {
      const updatedArticle = await window.knowledgeBrowser?.artifacts?.setCover?.({
        articleId: article.id,
        imageUrl: candidate.url,
        fileName: candidate.fileName,
        mime: candidate.mime
      });

      if (!updatedArticle) {
        throw new Error("COVER_UPDATE_UNAVAILABLE");
      }

      await refreshCollection();

      if (selectedArticleId === article.id) {
        void loadArticleDetail(article.id);
      } else if (stackedArticleStates[article.id]) {
        void loadStackedArticleDetail(article.id);
      }

      setCoverDialogArticle(null);
      setCoverCandidates([]);
      setSelectedCoverId("");
    } catch {
      setCoverError("Could not update this cover.");
    } finally {
      setCoverSaving(false);
    }
  }

  useEffect(() => {
    void refreshCollection();
  }, []);

  useEffect(() => {
    const query = collectionQuery.trim();
    const requestId = ++articleSearchRequestIdRef.current;

    if (activeTab !== "articles" || !query) {
      setArticleSearch({ query: "", results: [], loading: false });
      return;
    }

    setArticleSearch({ query, results: [], loading: true });
    const timer = window.setTimeout(async () => {
      try {
        const results = await window.knowledgeBrowser?.artifacts?.searchArticles?.(query);
        if (articleSearchRequestIdRef.current === requestId) {
          setArticleSearch({ query, results: results || [], loading: false });
        }
      } catch {
        if (articleSearchRequestIdRef.current === requestId) {
          setArticleSearch({ query, results: [], loading: false });
        }
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [activeTab, collectionQuery, snapshot]);

  useEffect(() => {
    onSourcePreviewOpenChange(sourcePreviewOpen);

    return () => onSourcePreviewOpenChange(false);
  }, [onSourcePreviewOpenChange, sourcePreviewOpen]);

  useEffect(() => {
    if (!initialArticleId) {
      return;
    }

    setActiveTab("articles");
    setSelectedArticleId(initialArticleId);
    setKnowledgePaneTrail([{ kind: "article", id: initialArticleId }]);
    setActiveKnowledgePaneIndex(0);
    setStackedArticleStates({});
    void loadArticleDetail(initialArticleId);

    if (initialSourcePreviewUrl) {
      setSourcePreviewUrl(initialSourcePreviewUrl);
      setSourcePreviewOpen(true);
    }
  }, [initialArticleId, initialSourcePreviewUrl]);

  useEffect(() => {
    const pane = browserPaneRef.current;

    if (!pane) {
      return;
    }

    const observer = new ResizeObserver(syncCollectionBrowserBounds);
    observer.observe(pane);
    window.addEventListener("resize", syncCollectionBrowserBounds);
    syncCollectionBrowserBounds();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncCollectionBrowserBounds);
    };
  }, []);

  useEffect(() => {
    if (previewCloseTimerRef.current !== null) {
      window.clearTimeout(previewCloseTimerRef.current);
      previewCloseTimerRef.current = null;
    }

    if (sourcePreviewOpen && sourcePreviewUrl) {
      previewWasOpenRef.current = true;

      if (browserHandoffPendingRef.current) {
        startCollectionBrowserHandoff(sourcePreviewUrl);
      } else {
        if (!browserHandoffInProgressRef.current) {
          syncCollectionBrowserBounds();
        }

        void window.knowledgeBrowser?.browser.open(sourcePreviewUrl);
      }
      return;
    }

    if (!previewWasOpenRef.current) {
      void window.knowledgeBrowser?.browser.hide();
      void window.knowledgeBrowser?.browser.setBounds(null);
      return;
    }

    previewCloseTimerRef.current = window.setTimeout(() => {
      previewWasOpenRef.current = false;
      previewCloseTimerRef.current = null;
      void window.knowledgeBrowser?.browser.hide();
      void window.knowledgeBrowser?.browser.setBounds(null);
    }, 440);

    return () => {
      if (previewCloseTimerRef.current !== null) {
        window.clearTimeout(previewCloseTimerRef.current);
        previewCloseTimerRef.current = null;
      }
    };
  }, [sourcePreviewOpen, sourcePreviewUrl]);

  useEffect(() => {
    return window.knowledgeBrowser?.browser.onPreviewClose(closeArticleSourcePreview);
  }, []);

  useEffect(() => {
    return window.knowledgeBrowser?.browser.onPreviewExpand?.(() => {
      void expandArticleSourcePreview();
    });
  }, [sourcePreviewUrl]);

  useEffect(() => {
    return window.knowledgeBrowser?.artifacts?.onChanged((payload) => {
      void refreshCollection();

      if (payload.articleId && payload.articleId === selectedArticleId) {
        void loadArticleDetail(selectedArticleId);
      }

      if (payload.entityId && selectedArticleId) {
        void loadArticleDetail(selectedArticleId);
      }

      if (payload.articleId) {
        const stackedArticleIds = knowledgePaneTrail
          .slice(1)
          .filter((pane) => pane.kind === "article" && pane.id === payload.articleId)
          .map((pane) => pane.id);
        if (stackedArticleIds.length > 0) void loadStackedArticleDetail(payload.articleId);
      }
    });
  }, [knowledgePaneTrail, selectedArticleId]);

  useLayoutEffect(() => {
    const scroller = knowledgePaneScrollerRef.current;
    const target = scroller?.querySelector<HTMLElement>(`[data-knowledge-pane-index="${activeKnowledgePaneIndex}"]`);

    if (!scroller || !target || activeKnowledgePaneIndex < 0) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      const targetLeft = target.offsetLeft;
      const targetRight = targetLeft + target.offsetWidth;
      const viewportLeft = scroller.scrollLeft;
      const viewportRight = viewportLeft + scroller.clientWidth;
      let left = viewportLeft;

      if (targetLeft < viewportLeft) left = targetLeft;
      else if (targetRight > viewportRight) left = targetRight - scroller.clientWidth;
      else return;

      scroller.scrollTo({
        left: Math.max(0, left),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [activeKnowledgePaneIndex, knowledgePaneTrail]);

  useEffect(() => {
    if (!coverContextMenu) {
      return;
    }

    const closeMenu = () => setCoverContextMenu(null);
    window.addEventListener("pointerdown", closeMenu);
    window.addEventListener("blur", closeMenu);

    return () => {
      window.removeEventListener("pointerdown", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [coverContextMenu]);

  useEffect(() => {
    if (!artifactContextMenu) {
      return;
    }

    const closeMenu = () => setArtifactContextMenu(null);
    window.addEventListener("pointerdown", closeMenu);
    window.addEventListener("blur", closeMenu);

    return () => {
      window.removeEventListener("pointerdown", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [artifactContextMenu]);

  useEffect(() => {
    if (!coverDialogArticle) {
      return;
    }

    const handleDialogKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        closeCoverDialog();
      }
    };

    window.addEventListener("keydown", handleDialogKeyDown);
    return () => window.removeEventListener("keydown", handleDialogKeyDown);
  }, [coverDialogArticle, coverSaving]);

  useEffect(() => {
    if (!deleteDialogArticle) {
      return;
    }

    const handleDialogKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        closeDeleteDialog();
      }
    };

    window.addEventListener("keydown", handleDialogKeyDown);
    return () => window.removeEventListener("keydown", handleDialogKeyDown);
  }, [deleteDialogArticle, articleDeleting]);

  useEffect(() => {
    if (!artifactDeleteTarget) {
      return;
    }

    const handleDialogKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        closeArtifactDeleteDialog();
      }
    };

    window.addEventListener("keydown", handleDialogKeyDown);
    return () => window.removeEventListener("keydown", handleDialogKeyDown);
  }, [artifactDeleteTarget, artifactDeleting]);

  useEffect(() => {
    if (knowledgePaneTrail.length <= 1) {
      return;
    }

    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing = target?.matches("input, textarea, [contenteditable='true']")
        || Boolean(target?.closest("[contenteditable='true']"));
      const modalOpen = Boolean(document.querySelector("[role='dialog'], [role='alertdialog']"));

      if (event.key === "Escape" && !event.defaultPrevented && !isEditing && !modalOpen) {
        closeKnowledgePane(knowledgePaneTrail.length - 1);
      }
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [knowledgePaneTrail]);

  const articles = snapshot?.articles ?? [];
  const articleSearchQuery = collectionQuery.trim();
  const normalizedCollectionQuery = collectionQuery.trim().toLocaleLowerCase();
  const matchesCollectionQuery = (...values: Array<string | undefined>) => !normalizedCollectionQuery || values.some((value) => (
    String(value || "").toLocaleLowerCase().includes(normalizedCollectionQuery)
  ));
  const filteredArticles = articleFilter === "collected"
    ? articles.filter((article) => article.isCollected)
    : articles;
  const filteredArticleIds = new Set(filteredArticles.map((article) => article.id));
  const articleById = new Map(articles.map((article) => [article.id, article]));
  const articleSearchCurrent = Boolean(articleSearchQuery) && articleSearch.query === articleSearchQuery;
  const articleSearchLoading = Boolean(articleSearchQuery) && (!articleSearchCurrent || articleSearch.loading);
  const articleSearchMatches = articleSearchCurrent ? articleSearch.results : [];
  const articleSearchMatchById = new Map(articleSearchMatches.map((result) => [result.articleId, result]));
  const visibleArticles = articleSearchQuery
    ? articleSearchMatches
        .filter((result) => filteredArticleIds.has(result.articleId))
        .map((result) => articleById.get(result.articleId))
        .filter((article): article is Article => Boolean(article))
    : filteredArticles;
  const hasArticleFilterChoice = articles.some((article) => !article.isCollected);
  const excerpts = snapshot?.excerpts ?? [];
  const words = snapshot?.words ?? [];
  const visibleExcerpts = excerpts.filter((item) => matchesCollectionQuery(
    item.selectedText,
    item.note,
    item.article?.title,
    item.sourceTitle,
    item.sourceUrl
  ));
  const visibleWords = words.filter((item) => matchesCollectionQuery(
    item.word,
    item.phonetic,
    item.translation,
    item.definition,
    item.sourceSentence,
    item.article?.title,
    item.sourceTitle
  ));
  const knowledgeGraph = snapshot?.knowledgeGraph || { nodes: [], edges: [] };
  const knowledgeEntityReferences = knowledgeGraph.nodes
    .filter((node) => node.kind === "entity" && node.entityId)
    .map(knowledgeEntityReferenceFromGraphNode);
  const entityGraphNodeById = new Map(knowledgeGraph.nodes
    .filter((node) => node.kind === "entity" && node.entityId)
    .map((node) => [node.entityId || "", node]));
  const entityFallbackById = new Map<string, ArticleEntity>();

  for (const detail of [articleDetail, ...Object.values(stackedArticleStates).map((state) => state.detail)]) {
    for (const entity of detail?.index?.entities || []) {
      if (!entityFallbackById.has(entity.id)) entityFallbackById.set(entity.id, entity);
    }
  }

  function getEntityPaneData(entityId: string) {
    const graphNode = entityGraphNodeById.get(entityId) || null;
    const fallback = entityFallbackById.get(entityId) || null;
    const entity = graphNode
      ? entityPanelModelFromGraphNode(graphNode)
      : fallback
        ? entityPanelModelFromArticleEntity(fallback)
        : null;
    const connections = graphNode
      ? knowledgeGraph.edges.flatMap((edge) => {
          const connectedId = edge.source === graphNode.id
            ? edge.target
            : edge.target === graphNode.id
              ? edge.source
              : "";
          const node = connectedId ? knowledgeGraph.nodes.find((candidate) => candidate.id === connectedId) : null;

          if (!node || node.kind !== "article" || !node.articleId) {
            return [];
          }

          return [{
            id: node.articleId,
            label: node.label,
            meta: node.siteName || articles.find((article) => article.id === node.articleId)?.siteName || ""
          }];
        })
      : [];

    return { entity, connections };
  }

  return (
    <section className="collection-page" aria-label="Collection" data-source-preview={sourcePreviewOpen ? "true" : "false"}>
      <div className="collection-shell">
        <header className="collection-header">
          <h1>Collection</h1>
          <div className="collection-header__controls">
            <div className="collection-tabs" role="tablist" aria-label="Collection sections">
              <button className={activeTab === "articles" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("articles")}>
                Articles
              </button>
              <button className={activeTab === "graph" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("graph")}>
                Graph
              </button>
              <button className={activeTab === "excerpts" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("excerpts")}>
                Excerpts
              </button>
              <button className={activeTab === "words" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("words")}>
                Words
              </button>
            </div>
            <div className="collection-header__tools">
              {activeTab !== "graph" ? (
                <div className="collection-search" role="search">
                  <Search size={14} strokeWidth={1.9} aria-hidden="true" />
                  <input
                    value={collectionQuery}
                    aria-label={`Search ${activeTab}`}
                    aria-busy={activeTab === "articles" && articleSearchLoading}
                    placeholder={activeTab === "articles" ? "Search article text" : `Search ${activeTab}`}
                    onChange={(event) => setCollectionQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setCollectionQuery("");
                        event.currentTarget.blur();
                      }
                    }}
                  />
                  {collectionQuery ? (
                    <button type="button" aria-label="Clear collection search" title="Clear" onClick={() => setCollectionQuery("")}>
                      <X size={13} strokeWidth={1.9} />
                    </button>
                  ) : null}
                </div>
              ) : null}
              {activeTab === "articles" && hasArticleFilterChoice ? (
                <div className="segmented-control collection-article-filter" role="group" aria-label="Filter articles">
                <button
                  className={articleFilter === "collected" ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                  type="button"
                  aria-pressed={articleFilter === "collected"}
                  onClick={() => selectArticleFilter("collected")}
                >
                  Collected
                </button>
                <button
                  className={articleFilter === "all" ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                  type="button"
                  aria-pressed={articleFilter === "all"}
                  onClick={() => selectArticleFilter("all")}
                >
                  All
                </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <div
          className="collection-content"
          data-detail-open={Boolean(selectedArticleId) && activeTab === "articles"}
          data-knowledge-stack={knowledgePaneTrail.length > 1 ? "true" : "false"}
          data-source-preview={sourcePreviewOpen ? "true" : "false"}
        >
          <div className="collection-list">
          <div className={activeTab === "graph" ? "collection-list__content collection-list__content--graph" : "collection-list__content"}>
          {activeTab === "articles" ? (
            articleSearchLoading ? (
              <EmptyCollectionState
                title="Searching articles..."
                body="Checking titles, complete article text, overviews, and Q&A."
              />
            ) : visibleArticles.length > 0 ? visibleArticles.map((article) => {
              const searchMatch = articleSearchMatchById.get(article.id);
              const showSearchMatch = searchMatch && searchMatch.match !== "title" && searchMatch.match !== "metadata";

              return (
              <button
                className={selectedArticleId === article.id ? "artifact-row artifact-row--article artifact-row--button artifact-row--selected" : "artifact-row artifact-row--article artifact-row--button"}
                key={article.id}
                type="button"
                onClick={() => openArticleDetail(article)}
                onContextMenu={(event) => showCoverContextMenu(event, article)}
              >
                <div
                  className="artifact-thumb"
                  data-has-image={article.imageLocalUrl ? "true" : "false"}
                  aria-hidden="true"
                  title="Right-click to change cover"
                  onContextMenu={(event) => showCoverContextMenu(event, article)}
                >
                  {article.imageLocalUrl ? (
                    <img
                      src={article.imageLocalUrl}
                      alt=""
                      onError={(event) => {
                        event.currentTarget.hidden = true;
                        event.currentTarget.closest<HTMLElement>(".artifact-thumb")?.setAttribute("data-has-image", "false");
                      }}
                    />
                  ) : null}
                  <BookOpen className="artifact-thumb__fallback" size={20} strokeWidth={1.8} />
                </div>
                <div className="artifact-row__main">
                  <div className="artifact-title">{article.title || article.url}</div>
                  <div className="artifact-site">
                    <span className="artifact-favicon-frame" data-has-favicon={article.faviconLocalUrl ? "true" : "false"} aria-hidden="true">
                      {article.faviconLocalUrl ? (
                        <img
                          className="artifact-favicon"
                          src={article.faviconLocalUrl}
                          alt=""
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                            event.currentTarget.closest<HTMLElement>(".artifact-favicon-frame")?.setAttribute("data-has-favicon", "false");
                          }}
                        />
                      ) : null}
                      <Globe2 className="artifact-favicon-fallback" size={13} strokeWidth={1.9} />
                    </span>
                    <span>{article.siteName || getHostLabel(article.url)}</span>
                    <span className="artifact-type-chip" data-type={getArticleDocumentType(article)}>
                      {getArticleDocumentType(article) === "pdf" ? "PDF" : "Web"}
                    </span>
                  </div>
                  {showSearchMatch ? (
                    <div className="artifact-search-match">
                      <span>Matched in {articleSearchMatchLabels[searchMatch.match]}</span>
                      <p>{searchMatch.snippet}</p>
                    </div>
                  ) : null}
                </div>
                <div className="artifact-row__side">
                  <span>{article.counts?.excerpts ?? 0} excerpts · {article.counts?.words ?? 0} words · {article.counts?.aiThreads ?? 0} AI chats</span>
                  <span>Last opened {formatTimestamp(article.lastOpenedAt)}</span>
                </div>
              </button>
              );
            }) : (
              <EmptyCollectionState
                title={normalizedCollectionQuery ? "No matching articles." : articleFilter === "collected" ? "No collected articles yet." : "No articles yet."}
                body={normalizedCollectionQuery
                  ? "Try words from the title, complete article text, overview, or Q&A."
                  : articleFilter === "collected"
                    ? "Collect an article from Read to add it here."
                    : "Save an excerpt, word, or AI chat from Read to add an article here."}
              />
            )
          ) : null}

          {activeTab === "graph" ? (
            <KnowledgeGraphView
              data={snapshot?.knowledgeGraph || { nodes: [], edges: [] }}
              articles={articles}
              onOpenArticle={openGraphArticle}
            />
          ) : null}

          {activeTab === "excerpts" ? (
            visibleExcerpts.length > 0 ? visibleExcerpts.map((item) => (
              <button
                className="artifact-row artifact-row--excerpt artifact-row--button artifact-row--deletable"
                data-highlight-color={item.highlightColor || "yellow"}
                key={item.id}
                type="button"
                onClick={() => onOpenUrl(item.sourceUrl)}
                onContextMenu={(event) => showArtifactContextMenu(event, { kind: "excerpt", item })}
              >
                <div className="artifact-excerpt-mark" aria-hidden="true">
                  <Quote size={16} strokeWidth={2} />
                </div>
                <div className="artifact-row__main">
                  <div className="artifact-quote">{clipText(item.selectedText, 360)}</div>
                  {item.note ? <div className="artifact-note artifact-note--excerpt">{item.note}</div> : null}
                  <div className="artifact-meta artifact-meta--source">{item.article?.title || item.sourceTitle || item.sourceUrl}</div>
                </div>
                <div className="artifact-row__side">
                  <span>{formatTimestamp(item.createdAt)}</span>
                </div>
              </button>
            )) : (
              <EmptyCollectionState
                title={normalizedCollectionQuery ? "No matching excerpts." : "No excerpts yet."}
                body={normalizedCollectionQuery ? "Try words from the excerpt, note, or source." : "Select text while reading and save your thoughts."}
              />
            )
          ) : null}

          {activeTab === "words" ? (
            visibleWords.length > 0 ? visibleWords.map((item) => (
              <button
                className="artifact-row artifact-row--button artifact-row--deletable"
                key={item.id}
                type="button"
                onClick={() => onOpenUrl(item.sourceUrl)}
                onContextMenu={(event) => showArtifactContextMenu(event, { kind: "word", item })}
              >
                <div className="artifact-row__main">
                  <div className="artifact-title">{item.word} {item.phonetic ? <span className="artifact-phonetic">/{item.phonetic}/</span> : null}</div>
                  <div className="artifact-note">{item.translation || item.definition || "No local definition"}</div>
                  <div className="artifact-quote">{clipText(item.sourceSentence || "", 260)}</div>
                  <div className="artifact-meta">Source: {item.article?.title || item.sourceTitle || item.sourceUrl}</div>
                </div>
                <div className="artifact-row__side">
                  <span>{formatTimestamp(item.createdAt)}</span>
                </div>
              </button>
            )) : (
              <EmptyCollectionState
                title={normalizedCollectionQuery ? "No matching words." : "No words yet."}
                body={normalizedCollectionQuery ? "Try a word, definition, sentence, or source." : "Select a word while reading and add it to your wordbook."}
              />
            )
          ) : null}

          </div>
          {sourcePreviewOpen || knowledgePaneTrail.length > 1 ? (
            <button
              className="collection-list-expander"
              type="button"
              aria-label="Show article list"
              title="Show article list"
              onClick={() => {
                closeArticleSourcePreview();
                setKnowledgePaneTrail((current) => current.slice(0, 1));
                setActiveKnowledgePaneIndex(knowledgePaneTrail.length > 0 ? 0 : -1);
              }}
            >
              <PanelLeftOpen size={18} strokeWidth={1.8} />
            </button>
          ) : null}
          </div>

          <div
            ref={knowledgePaneScrollerRef}
            className="collection-knowledge-panes"
            data-pane-count={knowledgePaneTrail.length}
            aria-label="Open knowledge notes"
          >
            {knowledgePaneTrail.map((pane, paneIndex) => {
              const paneKey = `${pane.kind}:${pane.id}`;

              if (pane.kind === "article") {
                const isRootPane = paneIndex === 0;
                const stackedState = stackedArticleStates[pane.id];
                const paneDetail = isRootPane ? articleDetail : stackedState?.detail || null;
                const paneLoading = isRootPane ? detailLoading : stackedState?.loading || false;
                const paneError = isRootPane ? detailError : stackedState?.error || "";

                return (
                  <section
                    className="collection-knowledge-pane"
                    data-knowledge-pane-index={paneIndex}
                    data-active={activeKnowledgePaneIndex === paneIndex ? "true" : "false"}
                    key={paneKey}
                  >
                    <ArticleDetailPanel
                      detail={paneDetail}
                      articles={articles}
                      knowledgeGraph={knowledgeGraph}
                      loading={paneLoading}
                      generating={indexGeneratingArticleId === pane.id}
                      error={paneError}
                      open={Boolean(selectedArticleId) && activeTab === "articles"}
                      onClose={() => closeKnowledgePane(paneIndex)}
                      onGenerate={() => void generateArticleOverview(pane.id)}
                      onUpdateIndex={(patch) => saveArticleIndexEdits(pane.id, patch)}
                      onOpenSourcePreview={(url) => openArticleSourcePreview(url, paneIndex)}
                      onOpenArticle={(articleId) => openKnowledgePane(paneIndex, { kind: "article", id: articleId })}
                      onOpenEntityPanel={(entityId) => openKnowledgePane(paneIndex, { kind: "entity", id: entityId })}
                    />
                  </section>
                );
              }

              const entityPane = getEntityPaneData(pane.id);

              return (
                <section
                  className="collection-knowledge-pane"
                  data-knowledge-pane-index={paneIndex}
                  data-active={activeKnowledgePaneIndex === paneIndex ? "true" : "false"}
                  key={paneKey}
                >
                  {entityPane.entity ? (
                    <EntityDetailPanel
                      variant="collection"
                      className="collection-entity-panel"
                      entity={entityPane.entity}
                      connections={entityPane.connections}
                      articles={articles}
                      entities={knowledgeEntityReferences}
                      onClose={() => closeKnowledgePane(paneIndex)}
                      onOpenArticle={(articleId) => openKnowledgePane(paneIndex, { kind: "article", id: articleId })}
                      onOpenEntity={(entityId) => openKnowledgePane(paneIndex, { kind: "entity", id: entityId })}
                    />
                  ) : (
                    <aside className="article-detail article-detail--open" aria-label="Entity detail">
                      <div className="article-detail__empty">This entity note is no longer available.</div>
                    </aside>
                  )}
                </section>
              );
            })}
          </div>
          <div
            ref={browserPaneRef}
            className="collection-browser-pane"
            aria-hidden={!sourcePreviewOpen}
          />
        </div>
      </div>

      {coverContextMenu ? (
        <div
          className="cover-context-menu"
          role="menu"
          style={{ left: coverContextMenu.x, top: coverContextMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button type="button" role="menuitem" onClick={() => void openCoverDialog(coverContextMenu.article)}>
            <Images size={15} strokeWidth={1.9} />
            Change cover
          </button>
          <button className="cover-context-menu__danger" type="button" role="menuitem" onClick={() => openDeleteDialog(coverContextMenu.article)}>
            <Trash2 size={15} strokeWidth={1.9} />
            Delete article
          </button>
        </div>
      ) : null}

      {artifactContextMenu ? (
        <div
          className="cover-context-menu artifact-context-menu"
          role="menu"
          style={{ left: artifactContextMenu.x, top: artifactContextMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            className="cover-context-menu__danger"
            type="button"
            role="menuitem"
            onClick={() => openArtifactDeleteDialog(artifactContextMenu.target)}
          >
            <Trash2 size={15} strokeWidth={1.9} />
            Delete {artifactContextMenu.target.kind}
          </button>
        </div>
      ) : null}

      <DialogPresence value={coverDialogArticle ? {
        article: coverDialogArticle,
        candidates: coverCandidates,
        selectedId: selectedCoverId,
        loading: coverLoading,
        saving: coverSaving,
        error: coverError
      } : null}>
        {(dialog) => (
          <ArticleCoverDialog
            article={dialog.article}
            candidates={dialog.candidates}
            selectedId={dialog.selectedId}
            loading={dialog.loading}
            saving={dialog.saving}
            error={dialog.error}
            onSelect={setSelectedCoverId}
            onClose={closeCoverDialog}
            onApply={() => void applySelectedCover()}
          />
        )}
      </DialogPresence>

      <DialogPresence value={deleteDialogArticle ? {
        article: deleteDialogArticle,
        deleting: articleDeleting,
        error: deleteError
      } : null}>
        {(dialog) => (
          <ArticleDeleteDialog
            article={dialog.article}
            deleting={dialog.deleting}
            error={dialog.error}
            onClose={closeDeleteDialog}
            onConfirm={() => void confirmDeleteArticle()}
          />
        )}
      </DialogPresence>

      <DialogPresence value={artifactDeleteTarget ? {
        target: artifactDeleteTarget,
        deleting: artifactDeleting,
        error: artifactDeleteError
      } : null}>
        {(dialog) => (
          <ArtifactDeleteDialog
            target={dialog.target}
            deleting={dialog.deleting}
            error={dialog.error}
            onClose={closeArtifactDeleteDialog}
            onConfirm={() => void confirmDeleteArtifact()}
          />
        )}
      </DialogPresence>
    </section>
  );
}

type ArticleCoverDialogProps = {
  article: Article;
  candidates: ArticleCoverCandidate[];
  selectedId: string;
  loading: boolean;
  saving: boolean;
  error: string;
  onSelect: (candidateId: string) => void;
  onClose: () => void;
  onApply: () => void;
};

function ArticleCoverDialog({ article, candidates, selectedId, loading, saving, error, onSelect, onClose, onApply }: ArticleCoverDialogProps) {
  const animationState = useDialogAnimationState();
  return (
    <div
      className="cover-dialog-backdrop"
      data-dialog-state={animationState}
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          onClose();
        }
      }}
    >
      <section className="cover-dialog" role="dialog" aria-modal="true" aria-labelledby="cover-dialog-title">
        <header className="cover-dialog__header">
          <div>
            <h2 id="cover-dialog-title">Choose cover</h2>
            <p>{article.title || article.url}</p>
          </div>
          <button className="icon-button cover-dialog__close" type="button" aria-label="Close" title="Close" disabled={saving} onClick={onClose}>
            <X size={18} strokeWidth={1.9} />
          </button>
        </header>

        <div className="cover-dialog__body">
          {loading ? (
            <div className="cover-dialog__status">
              <Images size={20} strokeWidth={1.7} />
              <strong>Finding images on this page...</strong>
              <span>Images are being cached locally for preview.</span>
            </div>
          ) : error && candidates.length === 0 ? (
            <div className="cover-dialog__status cover-dialog__status--error">
              <strong>{error}</strong>
            </div>
          ) : candidates.length > 0 ? (
            <div className="cover-candidate-grid" aria-label="Page images">
              {candidates.map((candidate) => (
                <button
                  className="cover-candidate"
                  data-selected={candidate.id === selectedId ? "true" : "false"}
                  key={candidate.id}
                  type="button"
                  title={candidate.alt || candidate.url}
                  aria-label={candidate.alt ? `Use ${candidate.alt} as cover` : "Use this image as cover"}
                  aria-pressed={candidate.id === selectedId}
                  onClick={() => onSelect(candidate.id)}
                >
                  <img src={candidate.localUrl} alt="" />
                  <span className="cover-candidate__check" aria-hidden="true">
                    <Check size={15} strokeWidth={2.3} />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="cover-dialog__status">
              <strong>No usable images found.</strong>
              <span>This page may block image downloads or contain only embedded data images.</span>
            </div>
          )}
        </div>

        <footer className="cover-dialog__footer">
          <span className={error && candidates.length > 0 ? "cover-dialog__footer-error" : ""}>
            {error && candidates.length > 0 ? error : !loading && candidates.length > 0 ? `${candidates.length} images` : ""}
          </span>
          <div>
            <button className="cover-dialog__secondary" type="button" disabled={saving} onClick={onClose}>Cancel</button>
            <button className="cover-dialog__primary" type="button" disabled={!selectedId || loading || saving} onClick={onApply}>
              {saving ? "Saving..." : "Use cover"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

type ArticleDeleteDialogProps = {
  article: Article;
  deleting: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
};

function ArticleDeleteDialog({ article, deleting, error, onClose, onConfirm }: ArticleDeleteDialogProps) {
  const animationState = useDialogAnimationState();
  return createPortal(
    <div
      className="article-delete-dialog-backdrop"
      data-dialog-state={animationState}
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          onClose();
        }
      }}
    >
      <section className="article-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="article-delete-dialog-title" aria-describedby="article-delete-dialog-description">
        <header>
          <div>
            <h2 id="article-delete-dialog-title">Delete article?</h2>
            <p>{article.title || article.url}</p>
          </div>
        </header>
        <p id="article-delete-dialog-description" className="article-delete-dialog__message">
          This permanently deletes the source text, index, excerpts, saved words, and AI chats linked to this article. Entities shared with other articles are kept; entities used only here are deleted.
        </p>
        {error ? <div className="article-delete-dialog__error">{error}</div> : null}
        <footer>
          <button className="article-delete-dialog__cancel" type="button" disabled={deleting} onClick={onClose}>Cancel</button>
          <button className="article-delete-dialog__confirm" type="button" disabled={deleting} onClick={onConfirm}>
            {deleting ? "Deleting..." : "Delete article"}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}

type ArtifactDeleteDialogProps = {
  target: ArtifactDeleteTarget;
  deleting: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
};

function ArtifactDeleteDialog({ target, deleting, error, onClose, onConfirm }: ArtifactDeleteDialogProps) {
  const animationState = useDialogAnimationState();
  const label = target.kind === "excerpt" ? "excerpt" : "word";
  const title = target.kind === "excerpt"
    ? clipText(target.item.selectedText, 120)
    : target.item.word;
  const message = target.kind === "excerpt"
    ? "This permanently deletes the excerpt and its note. The source article remains in Collection."
    : "This removes the saved word, example sentence, and source reference. The source article remains in Collection.";

  return createPortal(
    <div
      className="article-delete-dialog-backdrop"
      data-dialog-state={animationState}
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          onClose();
        }
      }}
    >
      <section className="article-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="artifact-delete-dialog-title" aria-describedby="artifact-delete-dialog-description">
        <header>
          <div>
            <h2 id="artifact-delete-dialog-title">Delete {label}?</h2>
            <p>{title}</p>
          </div>
        </header>
        <p id="artifact-delete-dialog-description" className="article-delete-dialog__message">{message}</p>
        {error ? <div className="article-delete-dialog__error">{error}</div> : null}
        <footer>
          <button className="article-delete-dialog__cancel" type="button" disabled={deleting} onClick={onClose}>Cancel</button>
          <button className="article-delete-dialog__confirm" type="button" disabled={deleting} onClick={onConfirm}>
            {deleting ? "Deleting..." : `Delete ${label}`}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}

type ArticleDetailPanelProps = {
  detail: ArticleDetail | null;
  articles: Article[];
  knowledgeGraph: KnowledgeGraph;
  loading: boolean;
  generating: boolean;
  error: string;
  open: boolean;
  onClose: () => void;
  onGenerate: () => void;
  onUpdateIndex: (patch: ArticleIndexEditPatch) => Promise<void>;
  onOpenSourcePreview: (url: string) => void;
  onOpenArticle: (articleId: string) => void;
  onOpenEntityPanel: (entityId: string) => void;
};

function ArticleDetailPanel({ detail, articles, knowledgeGraph, loading, generating, error, open, onClose, onGenerate, onUpdateIndex, onOpenSourcePreview, onOpenArticle, onOpenEntityPanel }: ArticleDetailPanelProps) {
  const article = detail?.article;
  const index = detail?.index;
  const sourceText = detail?.sourceText;
  const isReady = index?.status === "ready";
  const hasUsableIndex = Boolean(index?.markdown?.trim());
  const canShowIndex = isReady || hasUsableIndex;
  const isPending = (generating || detail?.isIndexing === true) && !isReady;
  const hasStalePendingIndex = !isPending && index?.status === "pending";
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [rawSourceText, setRawSourceText] = useState<ArticleSourceText | null>(null);
  const [sourceDialogLoading, setSourceDialogLoading] = useState(false);
  const [sourceDialogError, setSourceDialogError] = useState("");
  const localConnections = useMemo(() => article
    ? rankKnowledgeConnections(article.id, knowledgeGraph, { limit: 4 }) as Array<{
        articleId: string;
        title: string;
        siteName: string;
        score: number;
        explicit: boolean;
        sharedEntities: Array<{ id: string; label: string }>;
      }>
    : [], [article?.id, knowledgeGraph]);
  const documentEntityReferences = useMemo(() => {
    const referencesById = new Map(knowledgeGraph.nodes
      .filter((node) => node.kind === "entity" && node.entityId)
      .map((node) => {
        const reference = knowledgeEntityReferenceFromGraphNode(node);
        return [reference.id, reference] as const;
      }));

    for (const articleEntity of index?.entities || []) {
      const reference = knowledgeEntityReferenceFromArticleEntity(articleEntity);
      const existing = referencesById.get(reference.id);
      referencesById.set(reference.id, existing ? {
        ...existing,
        ...reference,
        title: reference.title || existing.title,
        aliases: Array.from(new Set([...existing.aliases, ...reference.aliases])),
        description: existing.description || reference.description,
        markdown: existing.markdown || reference.markdown,
        createdAt: existing.createdAt || reference.createdAt,
        updatedAt: existing.updatedAt || reference.updatedAt
      } : reference);
    }

    return Array.from(referencesById.values());
  }, [knowledgeGraph.nodes, index?.entities]);
  const documentEntityKeywordSignature = useMemo(
    () => knowledgeEntityKeywordSignature(documentEntityReferences),
    [documentEntityReferences]
  );

  useEffect(() => {
    setSourceDialogOpen(false);
    setRawSourceText(null);
    setSourceDialogError("");
  }, [article?.id]);

  useEffect(() => {
    if (!sourceDialogOpen) {
      return;
    }

    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setSourceDialogOpen(false);
      }
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [sourceDialogOpen]);

  async function openSourceTextDialog() {
    if (!article || sourceDialogLoading) {
      return;
    }

    setSourceDialogOpen(true);
    setSourceDialogLoading(true);
    setSourceDialogError("");

    try {
      const record = await window.knowledgeBrowser?.artifacts?.getArticleSourceText?.(article.id);

      if (!record) {
        throw new Error("ARTICLE_SOURCE_TEXT_MISSING");
      }

      setRawSourceText(record);
    } catch {
      setSourceDialogError("Could not load source text.");
    } finally {
      setSourceDialogLoading(false);
    }
  }

  return (
    <aside className={open ? "article-detail article-detail--open" : "article-detail"} aria-hidden={!open} aria-label="Article detail">
      <div className="article-detail__inner">
        <header className="article-detail__header">
          <div className="article-detail__title-wrap">
            <div className="artifact-site article-detail__site">
              <span className="artifact-favicon-frame" data-has-favicon={article?.faviconLocalUrl ? "true" : "false"} aria-hidden="true">
                {article?.faviconLocalUrl ? (
                  <img
                    className="artifact-favicon"
                    src={article.faviconLocalUrl}
                    alt=""
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                      event.currentTarget.closest<HTMLElement>(".artifact-favicon-frame")?.setAttribute("data-has-favicon", "false");
                    }}
                  />
                ) : null}
                <Globe2 className="artifact-favicon-fallback" size={13} strokeWidth={1.9} />
              </span>
              <span>Article Note · {article?.siteName || (article ? getHostLabel(article.url) : "Source")}</span>
            </div>
            <h2>
              <button
                className="article-detail__title-link"
                type="button"
                title="Open article beside details"
                onClick={() => article && onOpenSourcePreview(article.url)}
              >
                {article?.title || "Article"}
              </button>
            </h2>
            {canShowIndex && index ? (
              <EntityChips
                entities={index.entities}
                onChange={(entities) => onUpdateIndex({ entities })}
                onOpenEntityPanel={onOpenEntityPanel}
                onOpenArticle={onOpenArticle}
              />
            ) : null}
          </div>
          <button className="icon-button article-detail__close" type="button" aria-label="Close article detail" title="Close" onClick={onClose}>
            <X size={18} strokeWidth={1.9} />
          </button>
        </header>

        {loading ? (
          <div className="article-detail__empty">Loading article detail...</div>
        ) : article ? (
          <>
            <div className="article-detail__url">{article.url}</div>

            {!isReady ? (
              <div className="article-detail__actions">
                <button className="article-detail__secondary" type="button" disabled={isPending} onClick={onGenerate}>
                  <Sparkles size={15} strokeWidth={1.9} />
                  {isPending ? "Indexing..." : "Generate"}
                </button>
              </div>
            ) : null}

            {sourceText ? (
              <div className="article-detail__source">
                <span className="article-detail__source-item">
                  <AlarmClock size={14} strokeWidth={1.8} aria-hidden="true" />
                  Created: {formatTimestamp(article.createdAt)}
                </span>
                <button className="article-detail__source-link" type="button" onClick={() => void openSourceTextDialog()}>
                  <FileText size={14} strokeWidth={1.8} aria-hidden="true" />
                  Source text: {sourceText.textLength.toLocaleString()} chars
                </button>
              </div>
            ) : null}

            {error ? <div className="article-detail__status article-detail__status--error">{error}</div> : null}

            {isPending ? (
              <div className="article-detail__status">
                <strong>Indexing article...</strong>
                <span>Extracting source text and generating a useful overview.</span>
              </div>
            ) : null}

            {hasStalePendingIndex ? (
              <div className="article-detail__status">
                <strong>Previous indexing did not finish.</strong>
                <span>You can generate again.</span>
              </div>
            ) : null}

            {!canShowIndex && !isPending ? (
              <div className="article-detail__empty article-detail__empty--overview">
                <strong>No article overview yet.</strong>
                <span>Generate an overview to turn this article into a reusable knowledge object.</span>
              </div>
            ) : null}

            {index?.status === "failed" && index.error ? (
              <div className="article-detail__status article-detail__status--error">
                <strong>Generation failed.</strong>
                <span>{index.error.includes("OPENAI_KEY_MISSING") ? "Save an OpenAI API key in Settings first." : index.error}{hasUsableIndex ? " Your previous overview is still available below." : ""}</span>
              </div>
            ) : null}

            {canShowIndex && index ? (
              <div className="article-detail__content">
                <section className="article-detail-section article-detail-section--document">
                  <KnowledgeDocumentEditor
                    key={`${article.id}-document-${documentEntityKeywordSignature}`}
                    documentId={article.id}
                    documentKind="article"
                    markdown={normalizeArticleDocumentMarkdown(index.markdown || "")}
                    articles={articles}
                    entities={documentEntityReferences}
                    onCommit={(markdown) => onUpdateIndex({ markdown })}
                    onOpenArticle={onOpenArticle}
                    onOpenEntity={onOpenEntityPanel}
                  />
                </section>

                {index.qaMarkdown ? (
                  <CollapsibleDetail title="Questions & Answers">
                    <KnowledgeDocumentEditor
                      key={`${article.id}-qa-${documentEntityKeywordSignature}`}
                      documentId={article.id}
                      documentKind="article"
                      markdown={index.qaMarkdown}
                      articles={articles}
                      entities={documentEntityReferences}
                      onCommit={(qaMarkdown) => onUpdateIndex({ qaMarkdown })}
                      onOpenArticle={onOpenArticle}
                      onOpenEntity={onOpenEntityPanel}
                    />
                  </CollapsibleDetail>
                ) : null}

                {localConnections.length > 0 ? (
                  <section className="article-connections" aria-labelledby={`article-connections-${article.id}`}>
                    <div className="article-connections__heading">
                      <h3 id={`article-connections-${article.id}`}>Nearby in your library</h3>
                      <span>Connected by links and shared entities</span>
                    </div>
                    <div className="article-connections__list">
                      {localConnections.map((connection) => {
                        const reason = [
                          connection.explicit ? "Directly linked" : "",
                          connection.sharedEntities.length > 0
                            ? `Shared: ${connection.sharedEntities.map((entity) => entity.label).join(" · ")}`
                            : ""
                        ].filter(Boolean).join(" · ");

                        return (
                        <button key={connection.articleId} type="button" onClick={() => onOpenArticle(connection.articleId)}>
                          <span className="article-connections__icon" aria-hidden="true">
                            <BookOpen size={14} strokeWidth={1.8} />
                          </span>
                          <span className="article-connections__body">
                            <strong>{connection.title}</strong>
                            <small>{connection.siteName || (connection.explicit ? "Linked note" : "Local article")}</small>
                            {reason ? (
                              <span className="article-connections__reason">
                                <ListTree size={11} strokeWidth={1.9} aria-hidden="true" />
                                {reason}
                              </span>
                            ) : null}
                          </span>
                          <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {detail.referencedBy.length > 0 ? (
                  <section className="article-backlinks" aria-labelledby={`article-backlinks-${article.id}`}>
                    <h3 id={`article-backlinks-${article.id}`}>Referenced by</h3>
                    <div>
                      {detail.referencedBy.map((reference) => (
                        <button key={reference.id} type="button" onClick={() => onOpenArticle(reference.id)}>
                          <span
                            className="article-backlinks__favicon"
                            data-has-favicon={reference.faviconLocalUrl ? "true" : "false"}
                            aria-hidden="true"
                          >
                            {reference.faviconLocalUrl ? (
                              <img
                                src={reference.faviconLocalUrl}
                                alt=""
                                onError={(event) => {
                                  event.currentTarget.parentElement?.setAttribute("data-has-favicon", "false");
                                }}
                              />
                            ) : null}
                            <Globe2 size={13} strokeWidth={1.9} />
                          </span>
                          <span className="article-backlinks__title">{reference.title || reference.url}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}

                <CollapsibleDetail title={`Saved Excerpts (${detail.artifacts.excerpts.length})`}>
                  <SavedExcerpts excerpts={detail.artifacts.excerpts} />
                </CollapsibleDetail>

                <CollapsibleDetail title={`Saved Words (${detail.artifacts.words.length})`}>
                  <SavedWords words={detail.artifacts.words} />
                </CollapsibleDetail>

                <CollapsibleDetail title={`AI Chats (${detail.artifacts.aiThreads.length})`}>
                  <SavedAIChats threads={detail.artifacts.aiThreads} />
                </CollapsibleDetail>
              </div>
            ) : null}
          </>
        ) : error ? (
          <div className="article-detail__status article-detail__status--error">{error}</div>
        ) : (
          <div className="article-detail__empty">Select an article.</div>
        )}
      </div>
      <DialogPresence value={sourceDialogOpen && article ? {
        article,
        sourceText: rawSourceText,
        loading: sourceDialogLoading,
        error: sourceDialogError
      } : null}>
        {(dialog) => (
          <ArticleSourceTextDialog
            article={dialog.article}
            sourceText={dialog.sourceText}
            loading={dialog.loading}
            error={dialog.error}
            onClose={() => setSourceDialogOpen(false)}
          />
        )}
      </DialogPresence>
    </aside>
  );
}

type ArticleSourceTextDialogProps = {
  article: Article;
  sourceText: ArticleSourceText | null;
  loading: boolean;
  error: string;
  onClose: () => void;
};

function ArticleSourceTextDialog({ article, sourceText, loading, error, onClose }: ArticleSourceTextDialogProps) {
  const animationState = useDialogAnimationState();
  return createPortal(
    <div
      className="source-text-dialog-backdrop"
      data-dialog-state={animationState}
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          onClose();
        }
      }}
    >
      <section className="source-text-dialog" role="dialog" aria-modal="true" aria-labelledby="source-text-dialog-title">
        <header className="source-text-dialog__header">
          <div>
            <h2 id="source-text-dialog-title">Source text</h2>
            <p>{article.title || article.url}</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close source text" title="Close" onClick={onClose}>
            <X size={18} strokeWidth={1.9} />
          </button>
        </header>
        <div className="source-text-dialog__body">
          {loading ? <div className="source-text-dialog__status">Loading source text...</div> : null}
          {!loading && error ? <div className="source-text-dialog__status source-text-dialog__status--error">{error}</div> : null}
          {!loading && !error && sourceText ? <pre>{sourceText.readableText}</pre> : null}
        </div>
      </section>
    </div>,
    document.body
  );
}

function renderArticleMath(latex: string, displayMode: boolean) {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: "ignore",
      output: "html"
    });
  } catch {
    return latex.replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    })[character] || character);
  }
}

function normalizeArticleDocumentMarkdown(markdown: string) {
  return String(markdown || "").trim();
}

function splitTextWithInlineMath(node: Record<string, unknown>, inlineMath: Map<string, string>) {
  const text = typeof node.text === "string" ? node.text : "";
  const result: Record<string, unknown>[] = [];
  const pattern = /STARISLEINLINEMATH\d+TOKEN/g;
  let cursor = 0;
  let match: RegExpExecArray | null = null;

  while ((match = pattern.exec(text))) {
    const textBefore = text.slice(cursor, match.index);

    if (textBefore) {
      result.push({ ...node, text: textBefore });
    }

    result.push({
      type: "inlineMath",
      props: { latex: inlineMath.get(match[0]) || "" }
    });
    cursor = pattern.lastIndex;
  }

  if (cursor === 0) {
    return [node];
  }

  if (cursor < text.length) {
    result.push({ ...node, text: text.slice(cursor) });
  }

  return result;
}

type EntityKeywordMatch = {
  keyword: string;
  normalizedKeyword: string;
  entity: KnowledgeEntityReference;
};

function isUsefulEntityKeyword(value: string) {
  const compactValue = value.replace(/\s+/g, "");
  const characterCount = Array.from(compactValue).length;
  return Boolean(compactValue) && characterCount >= 2;
}

function buildEntityKeywordMatches(
  entities: KnowledgeEntityReference[],
  excludedEntityId = ""
): EntityKeywordMatch[] {
  const matches = new Map<string, EntityKeywordMatch>();
  const availableEntities = entities.filter((entity) => entity.id && entity.id !== excludedEntityId);
  const addMatch = (entity: KnowledgeEntityReference, rawKeyword: string) => {
    const keyword = String(rawKeyword || "").replace(/\s+/g, " ").trim();
    const normalizedKeyword = keyword.toLocaleLowerCase();

    if (!isUsefulEntityKeyword(keyword) || matches.has(normalizedKeyword)) {
      return;
    }

    matches.set(normalizedKeyword, { keyword, normalizedKeyword, entity });
  };

  // Canonical names win collisions with another entity's alias.
  for (const entity of availableEntities) addMatch(entity, entity.title);
  for (const entity of availableEntities) {
    for (const alias of entity.aliases || []) addMatch(entity, alias);
  }

  return Array.from(matches.values()).sort((left, right) => (
    right.keyword.length - left.keyword.length
    || left.keyword.localeCompare(right.keyword)
  ));
}

function isAsciiWordCharacter(value: string | undefined) {
  return Boolean(value && /[A-Za-z0-9_]/.test(value));
}

function hasEntityKeywordBoundaries(text: string, start: number, length: number, keyword: string) {
  const before = start > 0 ? text[start - 1] : undefined;
  const after = start + length < text.length ? text[start + length] : undefined;
  const first = keyword[0];
  const last = keyword[keyword.length - 1];

  return (!isAsciiWordCharacter(first) || !isAsciiWordCharacter(before))
    && (!isAsciiWordCharacter(last) || !isAsciiWordCharacter(after));
}

function buildEntityKeywordIndex(entityKeywordMatches: EntityKeywordMatch[]) {
  const index = new Map<string, EntityKeywordMatch[]>();

  for (const match of entityKeywordMatches) {
    const firstCharacter = match.normalizedKeyword[0];
    if (!firstCharacter) continue;
    const matches = index.get(firstCharacter) || [];
    matches.push(match);
    index.set(firstCharacter, matches);
  }

  return index;
}

function findEntityKeywordRanges(text: string, entityKeywordIndex: Map<string, EntityKeywordMatch[]>) {
  const normalizedText = text.toLocaleLowerCase();
  const result: Array<{ start: number; end: number; match: EntityKeywordMatch }> = [];
  let cursor = 0;

  while (cursor < text.length) {
    const candidates = entityKeywordIndex.get(normalizedText[cursor]) || [];
    const match = candidates.find((candidate) => (
      normalizedText.startsWith(candidate.normalizedKeyword, cursor)
      && hasEntityKeywordBoundaries(text, cursor, candidate.keyword.length, candidate.keyword)
    ));

    if (!match) {
      cursor += 1;
      continue;
    }

    result.push({
      start: cursor,
      end: cursor + match.keyword.length,
      match
    });
    cursor += match.keyword.length;
  }

  return result;
}

const ENTITY_KEYWORD_DECORATION_PLUGIN_KEY = new PluginKey("entity-keyword-decorations");

const EntityKeywordDecorationExtension = createExtension(({
  options,
  editor
}: ExtensionOptions<{ matches: EntityKeywordMatch[] }>) => {
  const entityKeywordIndex = buildEntityKeywordIndex(options.matches);

  return {
    key: "entityKeywordDecorations",
    prosemirrorPlugins: [
      new Plugin({
        key: ENTITY_KEYWORD_DECORATION_PLUGIN_KEY,
        props: {
          decorations: (state) => {
            if (options.matches.length === 0 || editor.prosemirrorView?.composing) {
              return DecorationSet.empty;
            }

            const decorations: Decoration[] = [];
            state.doc.descendants((node, position) => {
              if (node.type.name === "codeBlock") {
                return false;
              }

              if (
                !node.isText
                || !node.text
                || node.marks.some((mark) => mark.type.name === "code" || mark.type.name === "link")
              ) {
                return;
              }

              for (const range of findEntityKeywordRanges(node.text, entityKeywordIndex)) {
                decorations.push(Decoration.inline(
                  position + range.start,
                  position + range.end,
                  {
                    class: "entity-inline-mention",
                    "data-entity-id": range.match.entity.id,
                    role: "button",
                    tabindex: "0",
                    "aria-label": `Preview entity ${range.match.entity.title}`,
                    title: `${range.match.entity.title} · ${range.match.entity.type}`
                  },
                  { inclusiveStart: false, inclusiveEnd: false }
                ));
              }
            });

            return DecorationSet.create(state.doc, decorations);
          }
        }
      })
    ]
  };
});

function parseKnowledgeDocumentHref(href: string, currentKind: KnowledgeDocumentKind): { kind: KnowledgeDocumentKind; id: string } | null {
  const normalizedHref = href.split("#", 1)[0];
  const explicitArticle = normalizedHref.match(/^\.\.\/\.\.\/articles\/([^/]+)\/note\.md$/);
  if (explicitArticle) return { kind: "article", id: explicitArticle[1] };

  const explicitEntity = normalizedHref.match(/^\.\.\/\.\.\/entities\/([^/]+)(?:\/note)?\.md$/);
  if (explicitEntity) return { kind: "entity", id: explicitEntity[1] };

  const sibling = normalizedHref.match(/^\.\.\/([^/]+)\/note\.md$/);
  return sibling ? { kind: currentKind, id: sibling[1] } : null;
}

function addKnowledgeNodesToInlineContent(
  content: unknown,
  inlineMath: Map<string, string>,
  articleReferences: Map<string, Article>,
  entityReferences: Map<string, KnowledgeEntityReference>,
  documentKind: KnowledgeDocumentKind
): Record<string, any>[] {
  if (!Array.isArray(content)) {
    return [];
  }

  return content.flatMap((item: Record<string, any>) => {
    if (item?.type === "text") {
      return splitTextWithInlineMath(item, inlineMath);
    }

    if (item?.type === "link") {
      const href = String(item.href || item.props?.href || "");
      const reference = parseKnowledgeDocumentHref(href, documentKind);
      const article = reference?.kind === "article" ? articleReferences.get(reference.id) : null;
      const entity = reference?.kind === "entity" ? entityReferences.get(reference.id) : null;

      if (article) {
        return [{
          type: "articleReference",
          props: {
            articleId: article.id,
            title: article.title || serializeArticleInlineContent(item.content) || article.url,
            href,
            faviconUrl: article.faviconLocalUrl || ""
          }
        }];
      }

      if (entity) {
        return [{
          type: "entityReference",
          props: {
            entityId: entity.id,
            title: entity.title || serializeArticleInlineContent(item.content) || entity.id,
            entityType: entity.type,
            href
          }
        }];
      }

      return [{
        ...item,
        content: addKnowledgeNodesToInlineContent(
          item.content,
          inlineMath,
          articleReferences,
          entityReferences,
          documentKind
        )
      }];
    }

    if (Array.isArray(item?.content)) {
      return [{
        ...item,
        content: addKnowledgeNodesToInlineContent(
          item.content,
          inlineMath,
          articleReferences,
          entityReferences,
          documentKind
        )
      }];
    }

    return [item];
  });
}

function addKnowledgeNodesToTableContent(
  content: Record<string, any>,
  inlineMath: Map<string, string>,
  articleReferences: Map<string, Article>,
  entityReferences: Map<string, KnowledgeEntityReference>,
  documentKind: KnowledgeDocumentKind
) {
  if (content?.type !== "tableContent" || !Array.isArray(content.rows)) {
    return content;
  }

  return {
    ...content,
    rows: content.rows.map((row: Record<string, any>) => ({
      ...row,
      cells: Array.isArray(row.cells)
        ? row.cells.map((cell: Record<string, any>[] | Record<string, any>) => {
            if (Array.isArray(cell)) {
              return addKnowledgeNodesToInlineContent(
                cell,
                inlineMath,
                articleReferences,
                entityReferences,
                documentKind
              );
            }

            return {
              ...cell,
              content: addKnowledgeNodesToInlineContent(
                cell?.content,
                inlineMath,
                articleReferences,
                entityReferences,
                documentKind
              )
            };
          })
        : []
    }))
  };
}

function addKnowledgeNodesToBlock(
  block: Record<string, any>,
  displayMath: Map<string, string>,
  inlineMath: Map<string, string>,
  articleReferences: Map<string, Article>,
  entityReferences: Map<string, KnowledgeEntityReference>,
  documentKind: KnowledgeDocumentKind
): Record<string, any> {
  const hasInlineContent = Array.isArray(block.content);
  const content = hasInlineContent ? block.content : [];
  const placeholderText = content.length === 1 && content[0]?.type === "text" ? String(content[0].text || "").trim() : "";

  if (displayMath.has(placeholderText)) {
    return {
      id: block.id,
      type: "mathBlock",
      props: { latex: displayMath.get(placeholderText) || "" },
      children: []
    };
  }

  return {
    ...block,
    ...(hasInlineContent ? {
      content: addKnowledgeNodesToInlineContent(
        content,
        inlineMath,
        articleReferences,
        entityReferences,
        documentKind
      )
    } : block.content?.type === "tableContent" ? {
      content: addKnowledgeNodesToTableContent(
        block.content,
        inlineMath,
        articleReferences,
        entityReferences,
        documentKind
      )
    } : {}),
    children: Array.isArray(block.children)
      ? block.children.map((child: Record<string, any>) => addKnowledgeNodesToBlock(
          child,
          displayMath,
          inlineMath,
          articleReferences,
          entityReferences,
          documentKind
        ))
      : []
  };
}

function parseKnowledgeMarkdownToBlocks(
  editor: { tryParseMarkdownToBlocks: (markdown: string) => Record<string, any>[] },
  markdown: string,
  articleReferences: Map<string, Article>,
  entityReferences: Map<string, KnowledgeEntityReference>,
  documentKind: KnowledgeDocumentKind,
  documentId = ""
) {
  const displayMath = new Map<string, string>();
  const inlineMath = new Map<string, string>();
  const withResolvedImages = String(markdown || "").replace(
    /(!\[[^\]]*\]\()((?:\.\/)?images\/[^)\s]+)(\))/g,
    (_match, prefix: string, imagePath: string, suffix: string) => {
      if (!documentId) return `${prefix}${imagePath}${suffix}`;
      const normalizedPath = imagePath.replace(/^\.\//, "");
      const encodedPath = [`${documentKind}s`, documentId, ...normalizedPath.split("/")]
        .map((segment) => encodeURIComponent(segment))
        .join("/");
      return `${prefix}kb-image://library/${encodedPath}${suffix}`;
    }
  );
  const withoutDisplayMath = withResolvedImages.replace(/\$\$([\s\S]+?)\$\$/g, (_match, latex: string) => {
    const placeholder = `STARISLEDISPLAYMATH${displayMath.size}TOKEN`;
    displayMath.set(placeholder, latex.trim());
    return `\n\n${placeholder}\n\n`;
  });
  const preparedMarkdown = withoutDisplayMath.replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_match, prefix: string, latex: string) => {
    const placeholder = `STARISLEINLINEMATH${inlineMath.size}TOKEN`;
    inlineMath.set(placeholder, latex.trim());
    return `${prefix}${placeholder}`;
  });
  return editor
    .tryParseMarkdownToBlocks(preparedMarkdown)
    .map((block) => addKnowledgeNodesToBlock(
      block,
      displayMath,
      inlineMath,
      articleReferences,
      entityReferences,
      documentKind
    ));
}

type MathEditorPopoverProps = {
  anchorRef: RefObject<HTMLElement | null>;
  latex: string;
  displayMode: boolean;
  onChange: (latex: string) => void;
  onClose: () => void;
};

function MathEditorPopover({ anchorRef, latex, displayMode, onChange, onClose }: MathEditorPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const onCloseRef = useRef(onClose);
  const [position, setPosition] = useState({ left: 12, top: 12, width: 360 });
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const updatePosition = () => {
      const anchor = anchorRef.current;
      const popover = popoverRef.current;

      if (!anchor || !popover) {
        return;
      }

      const anchorBounds = anchor.getBoundingClientRect();
      const popoverBounds = popover.getBoundingClientRect();
      const width = Math.min(380, Math.max(280, window.innerWidth - 24));
      const left = Math.min(
        Math.max(12, anchorBounds.left + (anchorBounds.width - width) / 2),
        window.innerWidth - width - 12
      );
      const spaceBelow = window.innerHeight - anchorBounds.bottom;
      const top = spaceBelow >= popoverBounds.height + 20
        ? anchorBounds.bottom + 8
        : Math.max(12, anchorBounds.top - popoverBounds.height - 8);

      setPosition({ left, top, width });
    };

    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef]);

  useEffect(() => {
    inputRef.current?.focus();
    const inputLength = inputRef.current?.value.length || 0;
    inputRef.current?.setSelectionRange(inputLength, inputLength);

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;

      if (!popoverRef.current?.contains(target) && !anchorRef.current?.contains(target)) {
        onCloseRef.current();
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [anchorRef]);

  return createPortal(
    <div
      ref={popoverRef}
      className="math-editor-popover"
      style={{ left: position.left, top: position.top, width: position.width }}
      role="dialog"
      aria-label="Edit formula"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="math-editor-popover__header">
        <span>Formula</span>
        <button type="button" aria-label="Close formula editor" title="Close" onClick={onClose}>
          <X size={15} strokeWidth={1.9} />
        </button>
      </div>
      <div
        className={`math-editor-popover__preview${displayMode ? " math-editor-popover__preview--block" : ""}`}
        data-empty={latex.trim() ? "false" : "true"}
      >
        {latex.trim() ? (
          <span dangerouslySetInnerHTML={{ __html: renderArticleMath(latex, displayMode) }} />
        ) : (
          <span className="math-editor-popover__placeholder">Formula preview</span>
        )}
      </div>
      <textarea
        ref={inputRef}
        value={latex}
        rows={3}
        spellCheck={false}
        aria-label="LaTeX formula"
        placeholder="x^2 + y^2"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>,
    document.body
  );
}

function InlineMathEditor({ inlineContent, updateInlineContent, editor }: {
  inlineContent: { props: { latex: string } };
  updateInlineContent: (update: { type: "inlineMath"; props: { latex: string } }) => void;
  editor: { isEditable: boolean };
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const latex = inlineContent.props.latex;

  return (
    <>
      <button
        ref={anchorRef}
        className="article-math article-math--inline article-math-trigger"
        type="button"
        data-editable={editor.isEditable ? "true" : "false"}
        aria-label={editor.isEditable ? "Edit inline formula" : "Inline formula"}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (editor.isEditable) setOpen(true);
        }}
        dangerouslySetInnerHTML={{ __html: renderArticleMath(latex, false) }}
      />
      {open ? (
        <MathEditorPopover
          anchorRef={anchorRef}
          latex={latex}
          displayMode={false}
          onChange={(nextLatex) => updateInlineContent({ type: "inlineMath", props: { latex: nextLatex } })}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function BlockMathEditor({ block, editor }: {
  block: { id: string; props: { latex: string } };
  editor: { isEditable: boolean; updateBlock: (id: string, update: { props: { latex: string } }) => unknown };
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const latex = block.props.latex;

  return (
    <>
      <button
        ref={anchorRef}
        className="article-math article-math--block article-math-trigger article-math-trigger--block"
        type="button"
        data-editable={editor.isEditable ? "true" : "false"}
        aria-label={editor.isEditable ? "Edit display formula" : "Display formula"}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (editor.isEditable) setOpen(true);
        }}
        dangerouslySetInnerHTML={{ __html: renderArticleMath(latex, true) }}
      />
      {open ? (
        <MathEditorPopover
          anchorRef={anchorRef}
          latex={latex}
          displayMode
          onChange={(nextLatex) => editor.updateBlock(block.id, { props: { latex: nextLatex } })}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

const InlineMathContent = createReactInlineContentSpec(
  {
    type: "inlineMath",
    propSchema: {
      latex: { default: "" }
    },
    content: "none"
  },
  {
    render: InlineMathEditor
  }
);

const ArticleReferenceContent = createReactInlineContentSpec(
  {
    type: "articleReference",
    propSchema: {
      articleId: { default: "" },
      title: { default: "" },
      href: { default: "" },
      faviconUrl: { default: "" }
    },
    content: "none"
  },
  {
    render: ({ inlineContent }) => (
      <a
        className="article-reference-chip"
        href={inlineContent.props.href}
        data-article-id={inlineContent.props.articleId}
        title={inlineContent.props.title}
      >
        <span
          className="article-reference-chip__favicon"
          data-has-favicon={inlineContent.props.faviconUrl ? "true" : "false"}
          aria-hidden="true"
        >
          {inlineContent.props.faviconUrl ? (
            <img
              src={inlineContent.props.faviconUrl}
              alt=""
              onError={(event) => {
                event.currentTarget.parentElement?.setAttribute("data-has-favicon", "false");
              }}
            />
          ) : null}
          <Globe2 size={13} strokeWidth={1.9} />
        </span>
        <span className="article-reference-chip__title">{inlineContent.props.title}</span>
      </a>
    )
  }
);

const EntityReferenceContent = createReactInlineContentSpec(
  {
    type: "entityReference",
    propSchema: {
      entityId: { default: "" },
      title: { default: "" },
      entityType: { default: "other" },
      href: { default: "" }
    },
    content: "none"
  },
  {
    render: ({ inlineContent }) => (
      <a
        className="article-reference-chip entity-reference-chip"
        href={inlineContent.props.href}
        data-entity-id={inlineContent.props.entityId}
        title={inlineContent.props.title}
      >
        <span className="entity-reference-chip__icon" aria-hidden="true">
          <ListTree size={12} strokeWidth={2} />
        </span>
        <span className="article-reference-chip__title">{inlineContent.props.title}</span>
        <small>{inlineContent.props.entityType}</small>
      </a>
    )
  }
);

const MathBlock = createReactBlockSpec(
  {
    type: "mathBlock",
    propSchema: {
      latex: { default: "" }
    },
    content: "none"
  },
  {
    render: BlockMathEditor
  }
);

const knowledgeDocumentEditorSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    mathBlock: MathBlock()
  },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    inlineMath: InlineMathContent,
    articleReference: ArticleReferenceContent,
    entityReference: EntityReferenceContent
  },
  styleSpecs: defaultStyleSpecs
});

type KnowledgeDocumentKind = "article" | "entity";

type KnowledgeEntityReference = {
  id: string;
  title: string;
  type: ArticleEntity["type"];
  aliases: string[];
  description: string;
  markdown: string;
  createdAt: string;
  updatedAt: string;
};

function knowledgeEntityReferenceFromGraphNode(node: KnowledgeGraphNode): KnowledgeEntityReference {
  return {
    id: node.entityId || node.id.replace(/^entity:/, ""),
    title: node.label,
    type: node.entityType || "other",
    aliases: node.aliases || [],
    description: node.description || "",
    markdown: node.markdown || node.description || "",
    createdAt: node.entityCreatedAt || "",
    updatedAt: node.entityUpdatedAt || ""
  };
}

function knowledgeEntityReferenceFromArticleEntity(entity: ArticleEntity): KnowledgeEntityReference {
  return {
    id: entity.id,
    title: entity.name,
    type: entity.type || "other",
    aliases: entity.aliases || [],
    description: entity.description || "",
    markdown: entity.entityMarkdown || entity.description || "",
    createdAt: entity.entityCreatedAt || "",
    updatedAt: entity.entityUpdatedAt || ""
  };
}

function knowledgeEntityKeywordSignature(entities: KnowledgeEntityReference[]) {
  const source = entities
    .map((entity) => `${entity.id}\u0000${entity.title}\u0000${(entity.aliases || []).join("\u0001")}`)
    .sort()
    .join("\u0002");
  let hash = 2166136261;

  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
}

type KnowledgeDocumentEditorProps = {
  documentId?: string;
  documentKind?: KnowledgeDocumentKind;
  markdown: string;
  articles?: Article[];
  entities?: KnowledgeEntityReference[];
  onCommit: (markdown: string) => void | Promise<void>;
  onOpenArticle: (articleId: string) => void;
  onOpenEntity?: (entityId: string) => void;
  editable?: boolean;
};

function serializeArticleInlineContent(content: unknown): string {
  if (!Array.isArray(content)) {
    return "";
  }

  return content.map((item: Record<string, any>): string => {
    if (item?.type === "inlineMath") {
      return `$${String(item.props?.latex || "").trim()}$`;
    }

    if (item?.type === "articleReference") {
      const title = String(item.props?.title || "").replace(/([\\\[\]])/g, "\\$1");
      const href = String(item.props?.href || "").replace(/\)/g, "\\)");
      return `[${title}](${href})`;
    }

    if (item?.type === "entityReference") {
      const title = String(item.props?.title || "").replace(/([\\\[\]])/g, "\\$1");
      const href = String(item.props?.href || "").replace(/\)/g, "\\)");
      return `[${title}](${href})`;
    }

    if (item?.type === "link") {
      const label: string = serializeArticleInlineContent(item.content);
      const href = String(item.href || item.props?.href || "").replace(/\)/g, "\\)");
      return `[${label}](${href})`;
    }

    if (item?.type !== "text") {
      return "";
    }

    let text = String(item.text || "");
    const styles = item.styles || {};

    if (styles.code) text = `\`${text.replace(/`/g, "\\`")}\``;
    if (styles.bold) text = `**${text}**`;
    if (styles.italic) text = `*${text}*`;
    if (styles.strike) text = `~~${text}~~`;
    if (styles.underline) text = `<u>${text}</u>`;
    return text;
  }).join("");
}

function indentMarkdown(markdown: string, indentation = "  ") {
  return markdown.split("\n").map((line) => line ? `${indentation}${line}` : line).join("\n");
}

function serializeArticleTableCell(cell: Record<string, any>[] | Record<string, any>) {
  const content = Array.isArray(cell) ? cell : cell?.content;
  return serializeArticleInlineContent(content)
    .replace(/\|/g, "\\|")
    .replace(/\n/g, "<br>");
}

function serializeArticleTable(content: Record<string, any>) {
  if (content?.type !== "tableContent" || !Array.isArray(content.rows) || content.rows.length === 0) {
    return "";
  }

  const rows = content.rows.map((row: Record<string, any>) => (
    Array.isArray(row.cells) ? row.cells.map(serializeArticleTableCell) : []
  ));
  const columnCount = Math.max(...rows.map((row: string[]) => row.length), 1);
  const normalizedRows = rows.map((row: string[]) => [
    ...row,
    ...Array.from({ length: Math.max(0, columnCount - row.length) }, () => "")
  ]);
  const header = normalizedRows[0];
  const divider = Array.from({ length: columnCount }, () => "---");
  const body = normalizedRows.slice(1);
  return [header, divider, ...body]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");
}

function serializeKnowledgeDocumentImageUrl(value: string, documentKind: KnowledgeDocumentKind, documentId = "") {
  if (!documentId) return value;

  try {
    const url = new URL(value);
    const expectedPrefix = `/${documentKind}s/${documentId}/`;
    const pathname = decodeURIComponent(url.pathname);
    return url.protocol === "kb-image:" && url.hostname === "library" && pathname.startsWith(expectedPrefix)
      ? pathname.slice(expectedPrefix.length)
      : value;
  } catch {
    return value;
  }
}

function serializeKnowledgeDocumentBlock(block: Record<string, any>, depth = 0, documentKind: KnowledgeDocumentKind = "article", documentId = ""): string {
  const content = serializeArticleInlineContent(block.content);
  const children = Array.isArray(block.children)
    ? block.children.map((child: Record<string, any>) => serializeKnowledgeDocumentBlock(child, depth + 1, documentKind, documentId)).filter(Boolean)
    : [];
  let own = "";

  switch (block.type) {
    case "heading":
      own = `${"#".repeat(Math.max(1, Math.min(6, Number(block.props?.level) || 1)))} ${content}`;
      break;
    case "bulletListItem":
      own = `- ${content}`;
      break;
    case "numberedListItem":
      own = `${Number(block.props?.start) || 1}. ${content}`;
      break;
    case "checkListItem":
      own = `- [${block.props?.checked ? "x" : " "}] ${content}`;
      break;
    case "quote":
      own = content.split("\n").map((line: string) => `> ${line}`).join("\n");
      break;
    case "codeBlock": {
      const language = String(block.props?.language || "").trim();
      own = `\`\`\`${language}\n${content}\n\`\`\``;
      break;
    }
    case "divider":
      own = "---";
      break;
    case "mathBlock":
      own = `$$\n${String(block.props?.latex || "").trim()}\n$$`;
      break;
    case "table":
      own = serializeArticleTable(block.content);
      break;
    case "image": {
      const imageUrl = serializeKnowledgeDocumentImageUrl(String(block.props?.url || ""), documentKind, documentId).replace(/\)/g, "\\)");
      const caption = String(block.props?.caption || block.props?.name || "").replace(/\]/g, "\\]");
      own = imageUrl ? `![${caption}](${imageUrl})` : "";
      break;
    }
    case "paragraph":
      own = content;
      break;
    default:
      own = content;
      break;
  }

  if (children.length === 0) {
    return own;
  }

  const nested = children.map((child) => indentMarkdown(child)).join("\n");
  return own ? `${own}\n${nested}` : nested;
}

function serializeKnowledgeDocumentToMarkdown(blocks: readonly Record<string, any>[], documentKind: KnowledgeDocumentKind, documentId = "") {
  const listTypes = new Set(["bulletListItem", "numberedListItem", "checkListItem"]);
  let markdown = "";
  let previousType = "";

  for (const block of blocks) {
    const serialized = serializeKnowledgeDocumentBlock(block, 0, documentKind, documentId);

    if (!serialized.trim()) {
      continue;
    }

    const separator = markdown && listTypes.has(previousType) && listTypes.has(block.type) ? "\n" : (markdown ? "\n\n" : "");
    markdown += `${separator}${serialized}`;
    previousType = block.type;
  }

  return markdown
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function KnowledgeDocumentEditor({
  documentId = "",
  documentKind = "article",
  markdown,
  articles = [],
  entities = [],
  onCommit,
  onOpenArticle,
  onOpenEntity,
  editable = true
}: KnowledgeDocumentEditorProps) {
  const articleReferences = useMemo(() => new Map(articles.map((article) => [article.id, article])), [articles]);
  const entityReferences = useMemo(() => new Map(entities.map((entity) => [entity.id, entity])), [entities]);
  const entityKeywordMatches = useMemo(() => buildEntityKeywordMatches(
    entities,
    documentKind === "entity" ? documentId : ""
  ), [documentId, documentKind, entities]);
  const entityKeywordDecorationSignature = `${documentKind}:${documentId}:${knowledgeEntityKeywordSignature(entities)}`;
  const editor = useCreateBlockNote({
    schema: knowledgeDocumentEditorSchema,
    extensions: [EntityKeywordDecorationExtension({ matches: entityKeywordMatches })]
  }, [entityKeywordDecorationSignature]);
  const hydratedRef = useRef(false);
  const lastSavedDocumentRef = useRef("");
  const saveTimerRef = useRef<number | null>(null);
  const [preview, setPreview] = useState<{ entity: EntityPanelModel; position: EntityPreviewPosition } | null>(null);

  useEffect(() => {
    hydratedRef.current = false;
    const blocks = parseKnowledgeMarkdownToBlocks(editor, markdown, articleReferences, entityReferences, documentKind, documentId);

    if (blocks.length > 0) {
      editor.replaceBlocks(editor.document, blocks as typeof editor.document);
    }
    lastSavedDocumentRef.current = JSON.stringify(editor.document);
    const hydrationTimer = window.setTimeout(() => {
      hydratedRef.current = true;
    });

    return () => {
      window.clearTimeout(hydrationTimer);

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }

      commitNow();
    };
  }, [editor]);

  useEffect(() => {
    if (!preview) {
      return;
    }

    const closePreview = () => setPreview(null);
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closePreview();
    };

    window.addEventListener("pointerdown", closePreview);
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", closePreview);
    return () => {
      window.removeEventListener("pointerdown", closePreview);
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", closePreview);
    };
  }, [preview]);

  function commitNow() {
    if (!editable || !hydratedRef.current) {
      return;
    }

    const serializedDocument = JSON.stringify(editor.document);

    if (serializedDocument === lastSavedDocumentRef.current) {
      return;
    }

    lastSavedDocumentRef.current = serializedDocument;
    void onCommit(serializeKnowledgeDocumentToMarkdown(editor.document as unknown as Record<string, any>[], documentKind, documentId));
  }

  function scheduleSave() {
    if (!hydratedRef.current) {
      return;
    }

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = window.setTimeout(() => {
      commitNow();
    }, 650);
  }

  function handleEditorClick(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const entityTarget = target.closest<HTMLElement>("[data-entity-id]");
    const entityId = entityTarget?.dataset.entityId || "";
    const entity = entityReferences.get(entityId);

    if (entityTarget && entity) {
      event.preventDefault();
      event.stopPropagation();
      setPreview({
        entity: entityPanelModelFromKnowledgeEntityReference(entity),
        position: getEntityPreviewPosition(entityTarget)
      });
      return;
    }

    const anchor = target.closest<HTMLAnchorElement>("a");
    const href = anchor?.getAttribute("href") || "";
    const reference = parseKnowledgeDocumentHref(href, documentKind);

    if (!reference) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (reference.kind === "article") onOpenArticle(reference.id);
    else onOpenEntity?.(reference.id);
  }

  function handleEditorDoubleClick(event: ReactMouseEvent<HTMLDivElement>) {
    const entityTarget = (event.target as HTMLElement).closest<HTMLElement>("[data-entity-id]");
    const entityId = entityTarget?.dataset.entityId || "";

    if (!entityTarget || !entityId || !onOpenEntity) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    setPreview(null);
    onOpenEntity(entityId);
  }

  return (
    <>
      <BlockNoteView
        className="notion-markdown-editor"
        editor={editor}
        theme="light"
        editable={editable}
        sideMenu={false}
        onChange={scheduleSave}
        onBlur={commitNow}
        onClickCapture={handleEditorClick}
        onDoubleClickCapture={handleEditorDoubleClick}
      />
      {preview ? (
        <EntityPreviewCard
          entity={preview.entity}
          position={preview.position}
          onExpand={() => {
            onOpenEntity?.(preview.entity.id);
            setPreview(null);
          }}
          onOpenArticle={onOpenArticle}
        />
      ) : null}
    </>
  );
}

type EntityPanelModel = {
  id: string;
  name: string;
  type: ArticleEntity["type"];
  description: string;
  markdown: string;
  aliases: string[];
  createdAt: string;
  updatedAt: string;
};

type EntityPreviewPosition = {
  left: number;
  top?: number;
  bottom?: number;
};

function entityPanelModelFromArticleEntity(entity: ArticleEntity): EntityPanelModel {
  return {
    id: entity.id,
    name: entity.name,
    type: entity.type,
    description: entity.description || "",
    markdown: entity.entityMarkdown || entity.description || "",
    aliases: entity.aliases || [],
    createdAt: entity.entityCreatedAt || "",
    updatedAt: entity.entityUpdatedAt || ""
  };
}

function entityPanelModelFromGraphNode(node: KnowledgeGraphNode): EntityPanelModel {
  return {
    id: node.entityId || node.id.replace(/^entity:/, ""),
    name: node.label,
    type: node.entityType || "other",
    description: node.description || "",
    markdown: node.markdown || node.description || "",
    aliases: node.aliases || [],
    createdAt: node.entityCreatedAt || "",
    updatedAt: node.entityUpdatedAt || ""
  };
}

function entityPanelModelFromKnowledgeEntityReference(entity: KnowledgeEntityReference): EntityPanelModel {
  return {
    id: entity.id,
    name: entity.title,
    type: entity.type,
    description: entity.description,
    markdown: entity.markdown || entity.description,
    aliases: entity.aliases,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt
  };
}

function getEntityPreviewPosition(anchor: HTMLElement): EntityPreviewPosition {
  const rect = anchor.getBoundingClientRect();
  const cardWidth = 380;
  const viewportMargin = 12;
  const left = Math.max(viewportMargin, Math.min(rect.left, window.innerWidth - cardWidth - viewportMargin));
  const hasRoomBelow = window.innerHeight - rect.bottom >= 280;

  return hasRoomBelow
    ? { left, top: rect.bottom + 8 }
    : { left, bottom: window.innerHeight - rect.top + 8 };
}

function EntityPreviewCard({ entity, position, onExpand, onOpenArticle }: {
  entity: EntityPanelModel;
  position: EntityPreviewPosition;
  onExpand: () => void;
  onOpenArticle: (articleId: string) => void;
}) {
  return createPortal(
    <section
      className="entity-preview-card"
      style={{ left: position.left, top: position.top, bottom: position.bottom }}
      role="dialog"
      aria-label={`${entity.name} preview`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <header className="entity-preview-card__header">
        <div className="entity-preview-card__heading">
          <span>{entity.type}</span>
          <h3
            contentEditable
            suppressContentEditableWarning
            spellCheck={false}
            onPaste={(event) => insertPlainText(event, true)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }

              if (event.key === "Escape") {
                event.preventDefault();
                event.currentTarget.innerText = entity.name;
                event.currentTarget.blur();
              }
            }}
            onBlur={(event) => {
              const title = event.currentTarget.innerText.replace(/\s+/g, " ").trim();

              if (!title) {
                event.currentTarget.innerText = entity.name;
                return;
              }

              if (title !== entity.name) {
                void window.knowledgeBrowser?.entities.updateTitle(entity.id, title);
              }
            }}
          >
            {entity.name}
          </h3>
        </div>
        <button className="entity-preview-card__expand" type="button" aria-label="Open entity in side panel" title="Open in side panel" onClick={onExpand}>
          <PanelRightOpen size={16} strokeWidth={1.8} />
        </button>
      </header>
      <div className="entity-preview-card__body">
        <KnowledgeDocumentEditor
          key={`${entity.id}-preview`}
          documentId={entity.id}
          documentKind="entity"
          markdown={entity.markdown}
          onCommit={() => undefined}
          onOpenArticle={onOpenArticle}
          editable={false}
        />
      </div>
    </section>,
    document.body
  );
}

function EntityChips({ entities, onChange, onOpenEntityPanel, onOpenArticle }: {
  entities: ArticleEntity[];
  onChange: (entities: ArticleEntity[]) => void | Promise<void>;
  onOpenEntityPanel: (entityId: string) => void;
  onOpenArticle: (articleId: string) => void;
}) {
  const [draftEntities, setDraftEntities] = useState(entities);
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const [collapsedEntityCount, setCollapsedEntityCount] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ entity: EntityPanelModel; position: EntityPreviewPosition } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const measuredWidthRef = useRef(0);

  useEffect(() => {
    setDraftEntities(entities);
    setExpanded(false);
    setCollapsedEntityCount(null);
    setPreview((current) => {
      if (!current) return null;
      const nextEntity = entities.find((entity) => entity.id === current.entity.id);
      return nextEntity ? { ...current, entity: entityPanelModelFromArticleEntity(nextEntity) } : null;
    });
  }, [entities]);

  useEffect(() => {
    if (!preview) {
      return;
    }

    const closePreview = () => setPreview(null);
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closePreview();
    };

    window.addEventListener("pointerdown", closePreview);
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", closePreview);
    return () => {
      window.removeEventListener("pointerdown", closePreview);
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", closePreview);
    };
  }, [preview]);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;

      if (width > 0 && Math.abs(width - measuredWidthRef.current) > 1) {
        measuredWidthRef.current = width;
        setCollapsedEntityCount(null);
      }
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (collapsedEntityCount !== null) {
      return;
    }

    const container = containerRef.current;

    if (!container || container.clientWidth <= 0) {
      return;
    }

    const chips = Array.from(container.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
    const entityWidths = chips.slice(0, draftEntities.length).map((chip) => chip.getBoundingClientRect().width);
    const addWidth = chips[draftEntities.length]?.getBoundingClientRect().width || 0;
    const availableWidth = container.clientWidth;
    const gap = 6;

    const fitsInTwoRows = (widths: number[]) => {
      let rows = 1;
      let usedWidth = 0;

      for (const rawWidth of widths) {
        const width = Math.min(rawWidth, availableWidth);

        if (usedWidth > 0 && usedWidth + gap + width > availableWidth + 0.5) {
          rows += 1;
          usedWidth = width;
        } else {
          usedWidth += (usedWidth > 0 ? gap : 0) + width;
        }

        if (rows > 2) {
          return false;
        }
      }

      return true;
    };

    if (fitsInTwoRows([...entityWidths, addWidth])) {
      setCanExpand(false);
      setCollapsedEntityCount(draftEntities.length);
      setExpanded(false);
      return;
    }

    let visibleCount = 0;

    for (let count = 0; count <= entityWidths.length; count += 1) {
      if (fitsInTwoRows([...entityWidths.slice(0, count), 32])) {
        visibleCount = count;
      } else {
        break;
      }
    }

    setCanExpand(true);
    setCollapsedEntityCount(visibleCount);
  }, [collapsedEntityCount, draftEntities]);

  function commitEntities(nextEntities: ArticleEntity[]) {
    setCollapsedEntityCount(null);
    setDraftEntities(nextEntities);
    void onChange(nextEntities);
  }

  function addEntity() {
    if (draftEntities.length >= 24) {
      return;
    }

    const id = `entity_local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const newEntity: ArticleEntity = { id, name: "", type: "other", description: "" };
    const nextEntities = [...draftEntities, newEntity];
    setCollapsedEntityCount(null);
    setDraftEntities(nextEntities);

    window.setTimeout(() => {
      containerRef.current?.querySelector<HTMLElement>(`[data-entity-editor="${id}"]`)?.focus();
    });
  }

  function openEntityPreview(entity: ArticleEntity, anchor: HTMLElement) {
    setPreview({
      entity: entityPanelModelFromArticleEntity(entity),
      position: getEntityPreviewPosition(anchor)
    });
  }

  const measuring = collapsedEntityCount === null;
  const visibleEntities = !measuring && canExpand && !expanded
    ? draftEntities.slice(0, collapsedEntityCount)
    : draftEntities;
  const showAdd = measuring || expanded || !canExpand;

  return (
    <div className="entity-chips-wrap">
      <div
        ref={containerRef}
        className={expanded ? "entity-chips entity-chips--expanded" : "entity-chips entity-chips--collapsed"}
        id="article-entity-chips"
      >
        {visibleEntities.map((entity) => (
          <span
            className="entity-chip"
            key={entity.id || entity.name}
            title={entity.description || entity.type}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("button")) return;
              openEntityPreview(entity, event.currentTarget);
            }}
            onDoubleClick={(event) => {
              if ((event.target as HTMLElement).closest("button")) return;
              event.preventDefault();
              event.stopPropagation();
              setPreview(null);
              onOpenEntityPanel(entity.id);
            }}
          >
            <span
              className="entity-chip__name"
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-label="Entity name"
              data-empty={entity.name.trim() ? "false" : "true"}
              data-entity-editor={entity.id}
              data-placeholder="Entity"
              spellCheck={false}
              onInput={(event) => {
                event.currentTarget.dataset.empty = event.currentTarget.innerText.trim() ? "false" : "true";
              }}
              onPaste={(event) => insertPlainText(event, true)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }

                if (event.key === "Escape") {
                  event.preventDefault();
                  event.currentTarget.innerText = entity.name;
                  event.currentTarget.blur();
                }
              }}
              onBlur={(event) => {
                const name = event.currentTarget.innerText.replace(/\s+/g, " ").trim();
                const nextEntities = name
                  ? draftEntities.map((item) => item.id === entity.id ? { ...item, name } : item)
                  : draftEntities.filter((item) => item.id !== entity.id);

                if (name !== entity.name || !name) {
                  commitEntities(nextEntities);
                }
              }}
            >
              {entity.name}
            </span>
            <button
              className="entity-chip__remove"
              type="button"
              aria-label={`Remove ${entity.name || "entity"}`}
              title="Remove"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => commitEntities(draftEntities.filter((item) => item.id !== entity.id))}
            >
              <X size={12} strokeWidth={2.2} />
            </button>
          </span>
        ))}
        {showAdd ? (
          <button className="entity-chip entity-chip--add" type="button" disabled={draftEntities.length >= 24} onClick={addEntity}>
            <Plus size={12} strokeWidth={2.2} />
            Add
          </button>
        ) : null}
        {canExpand && !measuring ? (
          <button
            className="entity-chips__toggle"
            type="button"
            aria-controls="article-entity-chips"
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse entities" : "Show all entities"}
            title={expanded ? "Collapse" : "Show all"}
            onClick={() => setExpanded((current) => !current)}
          >
            ...
          </button>
        ) : null}
      </div>
      {preview ? (
        <EntityPreviewCard
          entity={preview.entity}
          position={preview.position}
          onExpand={() => {
            onOpenEntityPanel(preview.entity.id);
            setPreview(null);
          }}
          onOpenArticle={onOpenArticle}
        />
      ) : null}
    </div>
  );
}

function CollapsibleDetail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="article-detail-section">
      <summary>{title}</summary>
      <div className="article-detail-section__body">
        {children}
      </div>
    </details>
  );
}

function SavedExcerpts({ excerpts }: { excerpts: ExcerptItem[] }) {
  if (!excerpts.length) {
    return <div className="article-detail__muted">No excerpts saved.</div>;
  }

  return (
    <div className="detail-artifact-list">
      {excerpts.slice(0, 8).map((item) => (
        <article className="detail-artifact detail-artifact--excerpt" data-highlight-color={item.highlightColor || "yellow"} key={item.id}>
          <p>{clipText(item.selectedText, 260)}</p>
          {item.note ? <span>{item.note}</span> : null}
          <time>{formatTimestamp(item.createdAt)}</time>
        </article>
      ))}
    </div>
  );
}

function SavedWords({ words }: { words: WordItem[] }) {
  if (!words.length) {
    return <div className="article-detail__muted">No words saved.</div>;
  }

  return (
    <div className="detail-artifact-list">
      {words.slice(0, 12).map((item) => (
        <article className="detail-artifact detail-artifact--word" key={item.id}>
          <strong>{item.word}{item.phonetic ? ` /${item.phonetic}/` : ""}</strong>
          <p>{clipText(item.translation || item.definition || item.sourceSentence || "", 220)}</p>
          <time>{formatTimestamp(item.createdAt)}</time>
        </article>
      ))}
    </div>
  );
}

function SavedAIChats({ threads }: { threads: AIThread[] }) {
  if (!threads.length) {
    return <div className="article-detail__muted">No AI chats saved.</div>;
  }

  return (
    <div className="detail-artifact-list">
      {threads.slice(0, 8).map((thread) => (
        <article className="detail-artifact" key={thread.id}>
          <strong>{thread.title || thread.messages.find((message) => message.role === "user")?.content || "Question"}</strong>
          <p>{clipText(thread.messages.find((message) => message.role === "assistant")?.content || thread.selectedText || "", 260)}</p>
          <time>{formatTimestamp(thread.updatedAt)}</time>
        </article>
      ))}
    </div>
  );
}

type KnowledgeGraphNodeAttributes = {
  [key: string]: unknown;
  label: string;
  x: number;
  y: number;
  size: number;
  color: string;
  labelColor: string;
  fullLabel: string;
  kind: "article" | "entity";
  articleId?: string;
  entityType?: ArticleEntity["type"];
  description?: string;
  articleIds?: string[];
  forceLabel?: boolean;
  zIndex?: number;
};

type KnowledgeGraphEdgeAttributes = {
  [key: string]: unknown;
  color: string;
  size: number;
  kind?: "entity-relation";
  relationType?: string;
  zIndex?: number;
};

type GraphFocusRequest = {
  nodeId: string;
  nonce: number;
};

type ForceGraphNode = SimulationNodeDatum & {
  id: string;
  kind: "article" | "entity";
  radius: number;
};

type ForceGraphLink = SimulationLinkDatum<ForceGraphNode>;

const entityGraphColors: Record<ArticleEntity["type"], string> = {
  concept: "#55758a",
  method: "#3f806f",
  system: "#6f7190",
  paper: "#a16f43",
  person: "#9a6268",
  organization: "#747d89",
  dataset: "#8b7745",
  model: "#626f9a",
  tool: "#4f7b82",
  other: "#7c8389"
};

const knowledgeGraphSigmaSettings: Partial<SigmaSettings<KnowledgeGraphNodeAttributes, KnowledgeGraphEdgeAttributes>> = {
  allowInvalidContainer: true,
  defaultNodeColor: "#7c8389",
  defaultEdgeColor: "#d5d5d5",
  defaultDrawNodeHover: () => undefined,
  hideEdgesOnMove: false,
  hideLabelsOnMove: false,
  labelColor: { attribute: "labelColor", color: "#7c8389" },
  labelDensity: 0.85,
  labelFont: "Inter, ui-sans-serif, system-ui, sans-serif",
  labelGridCellSize: 124,
  labelRenderedSizeThreshold: 5.5,
  labelSize: 11,
  labelWeight: "500",
  minCameraRatio: 0.12,
  maxCameraRatio: 4,
  minEdgeThickness: 0.5,
  renderEdgeLabels: false,
  stagePadding: 56,
  zIndex: true
};

function getInitialGraphPosition(key: string, index: number) {
  let seed = 2166136261;

  for (const character of key) {
    seed ^= character.charCodeAt(0);
    seed = Math.imul(seed, 16777619);
  }

  const normalizedSeed = seed >>> 0;
  const angle = ((normalizedSeed % 10000) / 10000) * Math.PI * 2 + index * 0.37;
  const radius = 0.8 + (((normalizedSeed >>> 8) % 1000) / 1000) * 2.6;

  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius
  };
}

function getGraphDisplayLabel(label: string, kind: "article" | "entity") {
  const characters = Array.from(label.trim());
  const maxLength = kind === "article" ? 52 : 34;
  return characters.length > maxLength ? `${characters.slice(0, maxLength - 1).join("")}…` : label;
}

function mixGraphColor(from: string, to: string, progress: number) {
  const fromMatch = /^#([0-9a-f]{6})$/i.exec(from);
  const toMatch = /^#([0-9a-f]{6})$/i.exec(to);
  const amount = Math.max(0, Math.min(1, progress));

  if (!fromMatch || !toMatch) {
    return amount < 0.5 ? from : to;
  }

  const fromValue = Number.parseInt(fromMatch[1], 16);
  const toValue = Number.parseInt(toMatch[1], 16);
  const channels = [16, 8, 0].map((shift) => {
    const start = (fromValue >> shift) & 0xff;
    const end = (toValue >> shift) & 0xff;
    return Math.round(start + (end - start) * amount).toString(16).padStart(2, "0");
  });

  return `#${channels.join("")}`;
}

function buildKnowledgeGraph(data: KnowledgeGraph) {
  const graph = new Graph<KnowledgeGraphNodeAttributes, KnowledgeGraphEdgeAttributes>({
    type: "undirected",
    allowSelfLoops: false,
    multi: false
  });
  data.nodes.forEach((node, index) => {
    const position = getInitialGraphPosition(node.id, index);
    const articleCount = node.articleCount || 1;

    graph.addNode(node.id, {
      label: getGraphDisplayLabel(node.label, node.kind),
      fullLabel: node.label,
      x: position.x,
      y: position.y,
      size: node.kind === "article" ? 12.5 : 5.8 + Math.min(4.5, Math.sqrt(articleCount) * 1.6),
      color: node.kind === "article" ? "#202124" : entityGraphColors[node.entityType || "other"],
      labelColor: node.kind === "article" ? "#60676d" : "#92999f",
      kind: node.kind,
      articleId: node.articleId,
      entityType: node.entityType,
      description: node.description,
      articleIds: node.articleIds,
      forceLabel: false,
      zIndex: node.kind === "article" ? 2 : 1
    });
  });

  data.edges.forEach((edge) => {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target) || graph.hasEdge(edge.source, edge.target)) {
      return;
    }

    graph.addUndirectedEdgeWithKey(edge.id, edge.source, edge.target, {
      color: "#d5d5d5",
      size: edge.kind === "entity-relation" ? 1.55 : 1.15,
      kind: edge.kind,
      relationType: edge.relationType,
      zIndex: 0
    });
  });

  return graph;
}

type KnowledgeGraphControllerProps = {
  selectedNodeId: string;
  focusRequest: GraphFocusRequest | null;
  onSelectNode: (nodeId: string) => void;
  onOpenArticle: (articleId: string) => void;
};

function KnowledgeGraphController({ selectedNodeId, focusRequest, onSelectNode, onOpenArticle }: KnowledgeGraphControllerProps) {
  const sigma = useSigma<KnowledgeGraphNodeAttributes, KnowledgeGraphEdgeAttributes>();
  const registerEvents = useRegisterEvents<KnowledgeGraphNodeAttributes, KnowledgeGraphEdgeAttributes>();
  const setSettings = useSetSettings<KnowledgeGraphNodeAttributes, KnowledgeGraphEdgeAttributes>();
  const { zoomIn, zoomOut, reset, gotoNode } = useCamera({ duration: 260, factor: 1.35 });
  const [hoveredNodeId, setHoveredNodeId] = useState("");
  const hoveredNodeRef = useRef("");
  const hoverProgressRef = useRef(0);
  const hoverAnimationFrameRef = useRef<number | null>(null);
  const simulationRef = useRef<Simulation<ForceGraphNode, ForceGraphLink> | null>(null);
  const forceNodesRef = useRef(new Map<string, ForceGraphNode>());
  const draggedNodeRef = useRef("");
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);
  const suppressedClickRef = useRef<{ node: string; until: number } | null>(null);

  useEffect(() => {
    const graph = sigma.getGraph();
    const forceNodes: ForceGraphNode[] = [];
    const forceLinks: ForceGraphLink[] = [];
    const graphExtent = Math.max(4.2, Math.sqrt(Math.max(1, graph.order)) * 1.05);

    sigma.setCustomBBox({
      x: [-graphExtent, graphExtent],
      y: [-graphExtent, graphExtent]
    });

    graph.forEachNode((node, attributes) => {
      forceNodes.push({
        id: node,
        kind: attributes.kind,
        radius: attributes.kind === "article" ? 0.42 : 0.24,
        x: attributes.x,
        y: attributes.y
      });
    });

    graph.forEachEdge((_edge, _attributes, source, target) => {
      forceLinks.push({ source, target });
    });

    const forceNodesById = new Map(forceNodes.map((node) => [node.id, node]));
    const simulation = forceSimulation<ForceGraphNode, ForceGraphLink>(forceNodes)
      .alpha(0.55)
      .alphaMin(0.003)
      .alphaDecay(0.035)
      .velocityDecay(0.58)
      .force("link", forceLink<ForceGraphNode, ForceGraphLink>(forceLinks).id((node) => node.id).distance(0.82).strength(0.48))
      .force("charge", forceManyBody<ForceGraphNode>().strength((node) => node.kind === "article" ? -1.25 : -0.7).distanceMax(6).theta(0.92))
      .force("collision", forceCollide<ForceGraphNode>().radius((node) => node.radius).strength(0.82).iterations(2))
      .force("x", forceX<ForceGraphNode>(0).strength(0.065))
      .force("y", forceY<ForceGraphNode>(0).strength(0.065))
      .on("tick", () => {
        graph.updateEachNodeAttributes((node, attributes) => {
          const forceNode = forceNodesById.get(node);

          if (!forceNode || !Number.isFinite(forceNode.x) || !Number.isFinite(forceNode.y)) {
            return attributes;
          }

          return {
            ...attributes,
            x: forceNode.x as number,
            y: forceNode.y as number
          };
        }, { attributes: ["x", "y"] });
      });

    forceNodesRef.current = forceNodesById;
    simulationRef.current = simulation;

    return () => {
      simulation.stop();
      simulationRef.current = null;
      forceNodesRef.current = new Map();
      draggedNodeRef.current = "";
      dragStartRef.current = null;
      didDragRef.current = false;
      suppressedClickRef.current = null;
      sigma.setSetting("enableCameraPanning", true);
      sigma.setCustomBBox(null);
    };
  }, [sigma]);

  useEffect(() => {
    function animateNodeHover(node: string, target: 0 | 1) {
      if (target === 0 && hoveredNodeRef.current !== node) {
        return;
      }

      if (hoverAnimationFrameRef.current !== null) {
        window.cancelAnimationFrame(hoverAnimationFrameRef.current);
        hoverAnimationFrameRef.current = null;
      }

      if (target === 1 && hoveredNodeRef.current !== node) {
        hoveredNodeRef.current = node;
        hoverProgressRef.current = 0;
        setHoveredNodeId(node);
      }

      const startValue = hoverProgressRef.current;
      const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : target === 1 ? 180 : 220;

      function finish() {
        hoverProgressRef.current = target;
        sigma.refresh({ skipIndexation: true });

        if (target === 0 && hoveredNodeRef.current === node) {
          hoveredNodeRef.current = "";
          setHoveredNodeId("");
        }
      }

      if (duration === 0 || startValue === target) {
        finish();
        return;
      }

      const startedAt = performance.now();

      function drawFrame(now: number) {
        const elapsed = Math.min(1, (now - startedAt) / duration);
        const eased = elapsed * elapsed * (3 - 2 * elapsed);
        hoverProgressRef.current = startValue + (target - startValue) * eased;
        sigma.refresh({ skipIndexation: true });

        if (elapsed < 1) {
          hoverAnimationFrameRef.current = window.requestAnimationFrame(drawFrame);
        } else {
          hoverAnimationFrameRef.current = null;
          finish();
        }
      }

      hoverAnimationFrameRef.current = window.requestAnimationFrame(drawFrame);
    }

    function releaseDraggedNode() {
      if (!draggedNodeRef.current) {
        return;
      }

      const forceNode = forceNodesRef.current.get(draggedNodeRef.current);
      const simulation = simulationRef.current;

      if (didDragRef.current) {
        suppressedClickRef.current = {
          node: draggedNodeRef.current,
          until: performance.now() + 350
        };
      }

      if (forceNode) {
        forceNode.fx = null;
        forceNode.fy = null;
      }

      draggedNodeRef.current = "";
      dragStartRef.current = null;
      didDragRef.current = false;
      sigma.setSetting("enableCameraPanning", true);

      if (simulation) {
        simulation.alphaTarget(0);
        simulation.restart();
      }
    }

    registerEvents({
      enterNode: ({ node }) => animateNodeHover(node, 1),
      leaveNode: ({ node }) => animateNodeHover(node, 0),
      clickNode: ({ node }) => {
        const suppressedClick = suppressedClickRef.current;

        if (suppressedClick?.node === node && performance.now() < suppressedClick.until) {
          return;
        }

        onSelectNode(node);
      },
      clickStage: () => onSelectNode(""),
      downNode: ({ node, event }) => {
        const forceNode = forceNodesRef.current.get(node);
        const position = sigma.viewportToGraph(event);

        draggedNodeRef.current = node;
        dragStartRef.current = { x: event.x, y: event.y };
        didDragRef.current = false;
        sigma.setSetting("enableCameraPanning", false);

        if (forceNode) {
          forceNode.fx = position.x;
          forceNode.fy = position.y;
          forceNode.x = position.x;
          forceNode.y = position.y;
        }

        const simulation = simulationRef.current;

        if (simulation) {
          simulation.alpha(Math.max(simulation.alpha(), 0.04)).alphaTarget(0.055).restart();
        }
        event.preventSigmaDefault();
      },
      moveBody: ({ event }) => {
        const node = draggedNodeRef.current;

        if (!node) {
          return;
        }

        const position = sigma.viewportToGraph(event);
        const forceNode = forceNodesRef.current.get(node);
        const dragStart = dragStartRef.current;

        if (dragStart && Math.hypot(event.x - dragStart.x, event.y - dragStart.y) > 4) {
          didDragRef.current = true;
        }

        if (forceNode) {
          forceNode.fx = position.x;
          forceNode.fy = position.y;
          forceNode.x = position.x;
          forceNode.y = position.y;
        }

        event.preventSigmaDefault();
      },
      upNode: releaseDraggedNode,
      upStage: releaseDraggedNode,
      doubleClickNode: ({ node, event }) => {
        event.preventSigmaDefault();
        const articleId = sigma.getGraph().getNodeAttribute(node, "articleId");

        if (typeof articleId === "string" && articleId) {
          onOpenArticle(articleId);
        }
      }
    });

    window.addEventListener("pointerup", releaseDraggedNode);
    return () => {
      window.removeEventListener("pointerup", releaseDraggedNode);

      if (hoverAnimationFrameRef.current !== null) {
        window.cancelAnimationFrame(hoverAnimationFrameRef.current);
        hoverAnimationFrameRef.current = null;
      }
    };
  }, [onOpenArticle, onSelectNode, registerEvents, sigma]);

  useEffect(() => {
    if (focusRequest?.nodeId && sigma.getGraph().hasNode(focusRequest.nodeId)) {
      gotoNode(focusRequest.nodeId, { duration: 280 });
    }
  }, [focusRequest, gotoNode, sigma]);

  useEffect(() => {
    const graph = sigma.getGraph();
    const hoverActive = Boolean(hoveredNodeId && graph.hasNode(hoveredNodeId));
    const focusedNodeId = hoverActive ? hoveredNodeId : selectedNodeId;

    if (!focusedNodeId || !graph.hasNode(focusedNodeId)) {
      setSettings({ nodeReducer: null, edgeReducer: null });
      return;
    }

    const neighbors = new Set(graph.neighbors(focusedNodeId));

    setSettings({
      nodeReducer: (node, attributes) => {
        const hoverProgress = hoverProgressRef.current;

        if (node === focusedNodeId) {
          return {
            ...attributes,
            label: attributes.fullLabel,
            forceLabel: true,
            highlighted: true,
            color: hoverActive ? mixGraphColor(attributes.color, "#806be8", hoverProgress) : attributes.color,
            labelColor: hoverActive ? mixGraphColor(attributes.labelColor, "#27242f", hoverProgress) : "#25292d",
            size: attributes.size * (hoverActive ? 1 + 0.18 * hoverProgress : 1.14),
            zIndex: 4
          };
        }

        if (neighbors.has(node)) {
          return hoverActive
            ? {
                ...attributes,
                color: mixGraphColor(attributes.color, "#555a5d", hoverProgress),
                forceLabel: true,
                labelColor: mixGraphColor(attributes.labelColor, "#34383b", hoverProgress),
                zIndex: 3
              }
            : { ...attributes, forceLabel: true, labelColor: "#626970", zIndex: 3 };
        }

        return hoverActive
          ? {
              ...attributes,
              color: mixGraphColor(attributes.color, "#dedede", hoverProgress),
              forceLabel: false,
              labelColor: mixGraphColor(attributes.labelColor, "#c7c9ca", hoverProgress),
              zIndex: 0
            }
          : { ...attributes, color: "#dfe2e3", label: "", zIndex: 0 };
      },
      edgeReducer: (edge, attributes) => {
        const [source, target] = graph.extremities(edge);
        const connected = source === focusedNodeId || target === focusedNodeId;

        if (hoverActive) {
          const hoverProgress = hoverProgressRef.current;
          const targetSize = connected ? Math.max(attributes.size, 1.7) : 0.45;

          return connected
            ? {
                ...attributes,
                color: mixGraphColor(attributes.color, "#9a86ee", hoverProgress),
                size: attributes.size + (targetSize - attributes.size) * hoverProgress,
                zIndex: 2
              }
            : {
                ...attributes,
                color: mixGraphColor(attributes.color, "#eeeeee", hoverProgress),
                size: attributes.size + (targetSize - attributes.size) * hoverProgress,
                zIndex: 0
              };
        }

        return connected
          ? { ...attributes, color: "#8f9ba3", size: 2, zIndex: 2 }
          : { ...attributes, color: "#eceeef", size: 0.45, zIndex: 0 };
      }
    });
  }, [hoveredNodeId, selectedNodeId, setSettings, sigma]);

  return (
    <div className="knowledge-graph__camera-controls" aria-label="Graph view controls">
      <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomOut()}>
        <Minus size={16} strokeWidth={1.9} />
      </button>
      <button type="button" aria-label="Reset graph view" title="Reset view" onClick={() => reset()}>
        <Maximize2 size={15} strokeWidth={1.8} />
      </button>
      <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomIn()}>
        <Plus size={16} strokeWidth={1.9} />
      </button>
    </div>
  );
}

function formatEntityMetadataTime(value?: string) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? formatTimestamp(timestamp) : "—";
}

type EntityPanelConnection = {
  id: string;
  label: string;
  meta?: string;
};

function EntityDetailPanel({ entity, connections, articles = [], entities = [], onClose, onOpenArticle, onOpenEntity, className = "", variant = "graph" }: {
  entity: EntityPanelModel;
  connections: EntityPanelConnection[];
  articles?: Article[];
  entities?: KnowledgeEntityReference[];
  onClose: () => void;
  onOpenArticle: (articleId: string) => void;
  onOpenEntity?: (entityId: string) => void;
  className?: string;
  variant?: "collection" | "graph";
}) {
  const aliases = entity.aliases.filter((alias) => alias.trim() && alias.trim().toLocaleLowerCase() !== entity.name.trim().toLocaleLowerCase());
  const title = (
    <div className="knowledge-graph__entity-title" data-has-aliases={aliases.length > 0 ? "true" : "false"}>
      <h2>
        <span
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          tabIndex={0}
          aria-label="Entity note title"
          aria-describedby={aliases.length > 0 ? `entity-alias-history-${entity.id}` : undefined}
          onPaste={(event) => insertPlainText(event, true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }

            if (event.key === "Escape") {
              event.preventDefault();
              event.currentTarget.innerText = entity.name;
              event.currentTarget.blur();
            }
          }}
          onBlur={(event) => {
            const nextTitle = event.currentTarget.innerText.replace(/\s+/g, " ").trim();
            if (!nextTitle) event.currentTarget.innerText = entity.name;
            else if (nextTitle !== entity.name) void window.knowledgeBrowser?.entities.updateTitle(entity.id, nextTitle);
          }}
        >
          {entity.name}
        </span>
      </h2>
      {aliases.length > 0 ? (
        <div className="knowledge-graph__alias-history" id={`entity-alias-history-${entity.id}`} role="tooltip">
          <strong>Also known as</strong>
          <ul>
            {aliases.map((alias) => <li key={alias}>{alias}</li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
  const editor = (
    <KnowledgeDocumentEditor
      key={`${entity.id}-detail-${knowledgeEntityKeywordSignature(entities)}`}
      documentId={entity.id}
      documentKind="entity"
      markdown={entity.markdown}
      articles={articles}
      entities={entities}
      onCommit={(markdown) => void window.knowledgeBrowser?.entities.updateMarkdown(entity.id, markdown)}
      onOpenArticle={onOpenArticle}
      onOpenEntity={onOpenEntity}
    />
  );

  if (variant === "collection") {
    return (
      <aside className={`article-detail article-detail--open entity-detail-panel ${className}`.trim()} aria-label={`${entity.name} details`}>
        <div className="article-detail__inner">
          <header className="article-detail__header">
            <div className="article-detail__title-wrap">
              <div className="artifact-site article-detail__site">
                <ListTree size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>Entity Note · {entity.type}</span>
              </div>
              {title}
            </div>
            <button className="icon-button article-detail__close" type="button" aria-label="Close entity details" title="Close" onClick={onClose}>
              <X size={18} strokeWidth={1.9} />
            </button>
          </header>
          <div className="article-detail__source entity-detail-panel__metadata">
            <span>Created {formatEntityMetadataTime(entity.createdAt)}</span>
            <span>Updated {formatEntityMetadataTime(entity.updatedAt)}</span>
          </div>
          <div className="article-detail__content">
            <section className="article-detail-section article-detail-section--document">
              <div className="knowledge-graph__entity-editor">{editor}</div>
            </section>
            {connections.length > 0 ? (
              <section className="article-backlinks entity-detail-panel__connections">
                <h3>Articles</h3>
                <div>
                  {connections.map((connection) => (
                    <button key={connection.id} type="button" title={connection.meta} onClick={() => onOpenArticle(connection.id)}>
                      <span className="article-backlinks__favicon" aria-hidden="true"><BookOpen size={13} strokeWidth={1.9} /></span>
                      <span className="article-backlinks__title">{connection.label}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`knowledge-graph__inspector entity-detail-panel ${className}`.trim()} aria-label={`${entity.name} details`}>
      <button className="knowledge-graph__inspector-close" type="button" aria-label="Close entity details" title="Close" onClick={onClose}>
        <X size={16} strokeWidth={1.9} />
      </button>
      <div className="knowledge-graph__node-kind">Entity Note · {entity.type}</div>
      {title}
      <dl className="knowledge-graph__entity-metadata">
        <div><dt>Created</dt><dd>{formatEntityMetadataTime(entity.createdAt)}</dd></div>
        <div><dt>Updated</dt><dd>{formatEntityMetadataTime(entity.updatedAt)}</dd></div>
        <div className="knowledge-graph__entity-id"><dt>ID</dt><dd title={entity.id}>{entity.id}</dd></div>
      </dl>
      <div className="knowledge-graph__entity-editor">{editor}</div>
      {connections.length > 0 ? (
        <div className="knowledge-graph__connections">
          <h3>Articles</h3>
          {connections.map((connection) => (
            <button key={connection.id} type="button" onClick={() => onOpenArticle(connection.id)}>
              <span>{connection.label}</span>
              {connection.meta ? <small>{connection.meta}</small> : null}
            </button>
          ))}
        </div>
      ) : null}
    </aside>
  );
}

function KnowledgeGraphView({ data, articles, onOpenArticle }: { data: KnowledgeGraph; articles: Article[]; onOpenArticle: (articleId: string) => void }) {
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [focusRequest, setFocusRequest] = useState<GraphFocusRequest | null>(null);
  const [query, setQuery] = useState("");
  const graph = useMemo(() => buildKnowledgeGraph(data), [data]);
  const nodeById = useMemo(() => new Map(data.nodes.map((node) => [node.id, node])), [data.nodes]);
  const articleById = useMemo(() => new Map(articles.map((article) => [article.id, article])), [articles]);
  const selectedNode = nodeById.get(selectedNodeId) || null;
  const connectedNodeIds = useMemo(() => {
    if (!selectedNodeId) {
      return [];
    }

    return data.edges.flatMap((edge) => {
      if (edge.source === selectedNodeId) {
        return [edge.target];
      }

      if (edge.target === selectedNodeId) {
        return [edge.source];
      }

      return [];
    });
  }, [data.edges, selectedNodeId]);
  const connectedNodes = connectedNodeIds.map((nodeId) => nodeById.get(nodeId)).filter((node): node is KnowledgeGraphNode => Boolean(node));
  const articleCount = data.nodes.filter((node) => node.kind === "article").length;
  const entityCount = data.nodes.length - articleCount;
  const selectedEntity = selectedNode?.kind === "entity" ? entityPanelModelFromGraphNode(selectedNode) : null;
  const selectedEntityConnections = selectedEntity
    ? connectedNodes.flatMap((node) => {
        if (node.kind !== "article" || !node.articleId) return [];
        return [{
          id: node.articleId,
          label: node.label,
          meta: articleById.get(node.articleId)?.siteName || node.siteName || ""
        }];
      })
    : [];

  useEffect(() => {
    if (selectedNodeId && !nodeById.has(selectedNodeId)) {
      setSelectedNodeId("");
    }
  }, [nodeById, selectedNodeId]);

  function focusNode(nodeId: string) {
    setSelectedNodeId(nodeId);
    setFocusRequest(nodeId ? { nodeId, nonce: Date.now() } : null);
  }

  function searchGraph(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedQuery = query.trim().toLocaleLowerCase();

    if (!normalizedQuery) {
      return;
    }

    const match = data.nodes.find((node) => node.label.toLocaleLowerCase() === normalizedQuery)
      || data.nodes.find((node) => node.label.toLocaleLowerCase().startsWith(normalizedQuery))
      || data.nodes.find((node) => node.label.toLocaleLowerCase().includes(normalizedQuery));

    if (match) {
      focusNode(match.id);
    }
  }

  if (graph.order === 0) {
    return <EmptyCollectionState title="No graph yet." body="Indexed articles and their important entities will appear here." />;
  }

  return (
    <div className="knowledge-graph" data-inspector-open={selectedNode ? "true" : "false"}>
      <div className="knowledge-graph__stage">
        <div className="knowledge-graph__topbar">
          <form className="knowledge-graph__search" role="search" onSubmit={searchGraph}>
            <Search size={15} strokeWidth={1.9} aria-hidden="true" />
            <input value={query} aria-label="Search graph" placeholder="Search articles and entities" onChange={(event) => setQuery(event.target.value)} />
          </form>
          <span>{articleCount} article notes · {entityCount} entity notes</span>
        </div>

        <SigmaContainer className="knowledge-graph__canvas" graph={graph} settings={knowledgeGraphSigmaSettings}>
          <KnowledgeGraphController
            selectedNodeId={selectedNodeId}
            focusRequest={focusRequest}
            onSelectNode={setSelectedNodeId}
            onOpenArticle={onOpenArticle}
          />
        </SigmaContainer>

        <div className="knowledge-graph__legend" aria-label="Graph legend">
          <span><i data-kind="article" />Article Note</span>
          <span><i data-kind="entity" />Entity Note</span>
        </div>
      </div>

      {selectedEntity ? (
        <EntityDetailPanel
          entity={selectedEntity}
          connections={selectedEntityConnections}
          articles={articles}
          entities={data.nodes
            .filter((node) => node.kind === "entity" && node.entityId)
            .map(knowledgeEntityReferenceFromGraphNode)}
          onClose={() => setSelectedNodeId("")}
          onOpenArticle={onOpenArticle}
          onOpenEntity={(entityId) => focusNode(`entity:${entityId}`)}
        />
      ) : selectedNode ? (
        <aside className="knowledge-graph__inspector">
          <button className="knowledge-graph__inspector-close" type="button" aria-label="Close graph details" title="Close" onClick={() => setSelectedNodeId("")}>
            <X size={16} strokeWidth={1.9} />
          </button>
          <div className="knowledge-graph__node-kind">{selectedNode.kind === "article" ? "Article" : selectedNode.entityType || "Entity"}</div>
          <h2>{selectedNode.label}</h2>
          {selectedNode.kind === "article" ? (
            <>
              <div className="knowledge-graph__node-meta">{selectedNode.siteName || articleById.get(selectedNode.articleId || "")?.siteName}</div>
              <button className="knowledge-graph__open-article" type="button" onClick={() => selectedNode.articleId && onOpenArticle(selectedNode.articleId)}>
                Open article
                <ArrowRight size={15} strokeWidth={1.9} />
              </button>
            </>
          ) : null}
          <div className="knowledge-graph__connections">
            <h3>{selectedNode.kind === "article" ? "Entities" : "Articles"}</h3>
            {connectedNodes.map((node) => (
              <button key={node.id} type="button" onClick={() => setSelectedNodeId(node.id)}>
                <span>{node.label}</span>
                {node.kind === "article" ? <small>{articleById.get(node.articleId || "")?.siteName || node.siteName}</small> : <small>{node.entityType}</small>}
              </button>
            ))}
          </div>
        </aside>
      ) : null}
    </div>
  );
}

function EmptyCollectionState({ title, body }: { title: string; body: string }) {
  return (
    <div className="collection-empty">
      <div>{title}</div>
      <p>{body}</p>
    </div>
  );
}

function relativeExploreTime(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  const elapsed = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d` : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(timestamp);
}

function watchSourceDisplayUrl(value: string) {
  try {
    const url = new URL(value);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "")}`;
  } catch {
    return value;
  }
}

function RecommendedWatchlists({ lists, busySourceId, onWatch }: {
  lists: WatchRecommendationList[];
  busySourceId: string;
  onWatch: (source: WatchRecommendationSource) => void;
}) {
  return (
    <div className="recommended-watchlists">
      {lists.map((list) => (
        <section className="recommended-watchlist" key={list.id}>
          <header>
            <h2>{list.title}</h2>
            <span>{list.sources.length} sources</span>
          </header>
          <div className="recommended-watchlist__sources">
            {list.sources.map((source) => {
              const busy = busySourceId === source.id;
              return (
                <article className="recommended-watch-source" data-watched={source.watched ? "true" : "false"} key={source.id}>
                  <span className="recommended-watch-source__mark" aria-hidden="true">
                    <img
                      src={source.iconUrl}
                      alt=""
                      loading="lazy"
                      draggable="false"
                      onError={(event) => { event.currentTarget.hidden = true; }}
                    />
                    <Globe2 size={17} strokeWidth={1.8} />
                  </span>
                  <div className="recommended-watch-source__body">
                    <strong>{source.title}</strong>
                    <p>{source.description}</p>
                  </div>
                  <button
                    type="button"
                    disabled={source.watched || Boolean(busySourceId)}
                    aria-label={source.watched ? `${source.title} is already watched` : `Watch ${source.title}`}
                    onClick={() => onWatch(source)}
                  >
                    {source.watched ? <Check size={14} strokeWidth={2.1} /> : busy ? <RefreshCw size={14} strokeWidth={2} className="explore-refresh-icon--active" /> : <Plus size={14} strokeWidth={2.1} />}
                    {source.watched ? "Watching" : busy ? "Preparing" : "Watch"}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function WatchSourcesDialog({ watches, recommendations, recommendationBusySourceId, recommendationError, onClose, onOpenUrl, onChanged, onWatch }: {
  watches: WatchSubscription[];
  recommendations: WatchRecommendationList[];
  recommendationBusySourceId: string;
  recommendationError: string;
  onClose: () => void;
  onOpenUrl: (url: string) => void;
  onChanged: () => void;
  onWatch: (source: WatchRecommendationSource) => void;
}) {
  const animationState = useDialogAnimationState();
  const [busyWatchId, setBusyWatchId] = useState("");
  const [removeTarget, setRemoveTarget] = useState<WatchSubscription | null>(null);
  const [error, setError] = useState("");
  const dialogBusy = busyWatchId || recommendationBusySourceId;

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" && !dialogBusy) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dialogBusy, onClose]);

  async function updateInterval(watch: WatchSubscription, intervalHours: 1 | 3 | 6) {
    if (watch.intervalHours === intervalHours || busyWatchId) return;
    setBusyWatchId(watch.id);
    setError("");
    try {
      await window.knowledgeBrowser?.watch.update({ watchId: watch.id, intervalHours });
      onChanged();
    } catch {
      setError("Could not update this source.");
    } finally {
      setBusyWatchId("");
    }
  }

  async function removeWatch() {
    if (!removeTarget || busyWatchId) return;
    setBusyWatchId(removeTarget.id);
    setError("");
    try {
      await window.knowledgeBrowser?.watch.remove(removeTarget.id);
      setRemoveTarget(null);
      onChanged();
    } catch {
      setError("Could not remove this source.");
    } finally {
      setBusyWatchId("");
    }
  }

  return createPortal(
    <div className="watch-sources-backdrop" data-dialog-state={animationState} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !dialogBusy) onClose();
    }}>
      <section className="watch-sources-dialog watch-sources-dialog--catalog" role="dialog" aria-modal="true" aria-labelledby="watch-sources-title">
        <header className="watch-sources-dialog__header">
          <h2 id="watch-sources-title">Sources</h2>
          <button className="icon-button" type="button" aria-label="Close sources" title="Close" disabled={Boolean(dialogBusy)} onClick={onClose}>
            <X size={18} strokeWidth={1.9} />
          </button>
        </header>

        <div className="watch-sources-dialog__body">
          {watches.length ? <section className="watch-sources-dialog__active">
            <header>
              <h3>Watching</h3>
              <span>{watches.length}</span>
            </header>
            <div className="watch-sources-list">
              {watches.map((watch) => (
                <div className="watch-source-row" data-error={watch.lastError ? "true" : "false"} key={watch.id}>
                  <button className="watch-source-row__identity" type="button" title={`Open ${watch.url}`} onClick={() => {
                    onClose();
                    onOpenUrl(watch.url);
                  }}>
                    <span className="watch-source-row__favicon">
                      {watch.favicon ? <img src={watch.favicon} alt="" /> : <Globe2 size={16} strokeWidth={1.8} />}
                    </span>
                    <span>
                      <strong>{watch.title || watch.siteName}</strong>
                      <small>{watchSourceDisplayUrl(watch.url)}</small>
                    </span>
                  </button>

                  <div className="watch-source-row__status">
                    <span data-mode={watch.mode}>{watch.mode === "rss" ? "RSS" : watch.scriptOrigin === "curated" ? "Page" : "AI"}</span>
                    <small>{watch.lastError
                      ? "Needs attention"
                      : watch.lastCheckedAt
                        ? `Checked ${relativeExploreTime(watch.lastCheckedAt)}`
                        : "Not checked yet"}</small>
                  </div>

                  <div className="watch-source-row__interval" role="radiogroup" aria-label={`Check interval for ${watch.title}`}>
                    {([1, 3, 6] as const).map((hours) => (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={watch.intervalHours === hours}
                        disabled={busyWatchId === watch.id}
                        key={hours}
                        onClick={() => void updateInterval(watch, hours)}
                      >
                        {hours}h
                      </button>
                    ))}
                  </div>

                  <button className="watch-source-row__remove" type="button" aria-label={`Remove ${watch.title}`} title="Stop watching" disabled={Boolean(busyWatchId)} onClick={() => setRemoveTarget(watch)}>
                    <Trash2 size={15} strokeWidth={1.8} />
                  </button>
                  {watch.lastError ? <div className="watch-source-row__error">{watch.lastError}</div> : null}
                </div>
              ))}
            </div>
          </section> : null}

          <section className="watch-sources-dialog__recommendations">
            {recommendations.length
              ? <RecommendedWatchlists lists={recommendations} busySourceId={recommendationBusySourceId} onWatch={onWatch} />
              : <div className="explore-loading">Loading recommendations...</div>}
          </section>
        </div>

        {error || recommendationError ? <div className="watch-sources-dialog__error">{error || recommendationError}</div> : null}
        {removeTarget ? (
          <footer className="watch-sources-dialog__confirm">
            <div>
              <strong>Stop watching {removeTarget.siteName || removeTarget.title}?</strong>
              <span>Updates from this source will also be removed from Explore.</span>
            </div>
            <button type="button" disabled={Boolean(busyWatchId)} onClick={() => setRemoveTarget(null)}>Cancel</button>
            <button className="watch-sources-dialog__remove" type="button" disabled={Boolean(busyWatchId)} onClick={() => void removeWatch()}>
              {busyWatchId ? "Removing..." : "Remove"}
            </button>
          </footer>
        ) : null}
      </section>
    </div>,
    document.body
  );
}

function ExplorePage({ onOpenUrl, onPreviewOpenChange, onReturnToRead }: {
  onOpenUrl: (url: string) => void;
  onPreviewOpenChange: (open: boolean) => void;
  onReturnToRead: (url: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<ExploreSnapshot>({ watches: [], items: [] });
  const [recommendationLists, setRecommendationLists] = useState<WatchRecommendationList[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [recommendationBusySourceId, setRecommendationBusySourceId] = useState("");
  const [recommendationError, setRecommendationError] = useState("");
  const [watchPreview, setWatchPreview] = useState<WatchPreview | null>(null);
  const [watchPreviewBusy, setWatchPreviewBusy] = useState(false);
  const [watchPreviewError, setWatchPreviewError] = useState("");
  const [watchIntervalHours, setWatchIntervalHours] = useState<1 | 3 | 6>(3);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewItemId, setPreviewItemId] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const browserPaneRef = useRef<HTMLDivElement>(null);
  const previewWasOpenRef = useRef(false);
  const previewCloseTimerRef = useRef<number | null>(null);
  const browserExpandInProgressRef = useRef(false);

  async function loadSnapshot(refresh = false) {
    if (refresh) setRefreshing(true);
    try {
      const next = refresh
        ? await window.knowledgeBrowser?.watch.refresh()
        : await window.knowledgeBrowser?.watch.list();
      if (next) setSnapshot(next);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function loadRecommendations() {
    const lists = await window.knowledgeBrowser?.watch.getRecommendations();
    if (lists) setRecommendationLists(lists);
  }

  useEffect(() => {
    void loadSnapshot();
    void loadRecommendations();
    return window.knowledgeBrowser?.watch.onChanged(() => {
      void loadSnapshot();
      void loadRecommendations();
    });
  }, []);

  async function prepareRecommendation(source: WatchRecommendationSource) {
    if (recommendationBusySourceId || source.watched) return;
    setRecommendationBusySourceId(source.id);
    setRecommendationError("");
    setWatchPreviewError("");
    try {
      const result = await window.knowledgeBrowser?.watch.prepareRecommendation(source.id);
      if (!result) throw new Error("WATCH_RECOMMENDATION_UNAVAILABLE");
      if (result.status === "watched") {
        await loadRecommendations();
        return;
      }
      setSourcesOpen(false);
      setWatchPreview(result.preview);
    } catch {
      setRecommendationError(`Could not prepare ${source.title}. Please try again.`);
    } finally {
      setRecommendationBusySourceId("");
    }
  }

  async function confirmRecommendedWatch() {
    if (!watchPreview || watchPreviewBusy) return;
    setWatchPreviewBusy(true);
    setWatchPreviewError("");
    try {
      await window.knowledgeBrowser?.watch.confirm({
        token: watchPreview.token,
        intervalHours: watchIntervalHours
      });
      setWatchPreview(null);
      await Promise.all([loadSnapshot(), loadRecommendations()]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "WATCH_CONFIRM_FAILED";
      setWatchPreviewError(message.includes("WATCH_PREVIEW_EXPIRED")
        ? "This preview expired. Close it and prepare the source again."
        : "Could not subscribe to this source.");
    } finally {
      setWatchPreviewBusy(false);
    }
  }

  function syncExploreBrowserBounds() {
    const pane = browserPaneRef.current;
    if (!pane || !previewWasOpenRef.current || browserExpandInProgressRef.current) return false;
    void window.knowledgeBrowser?.browser.setBounds(nativeBrowserPaneBounds(pane));
    return true;
  }

  function openItem(item: ExploreItem) {
    setSnapshot((current) => ({
      ...current,
      items: current.items.map((candidate) => candidate.id === item.id ? { ...candidate, read: true } : candidate)
    }));
    void window.knowledgeBrowser?.watch.markRead(item.id);
    setPreviewItemId(item.id);
    if (previewOpen && previewUrl === item.url) {
      syncExploreBrowserBounds();
      void window.knowledgeBrowser?.browser.open(item.url);
      return;
    }
    setPreviewUrl(item.url);
    setPreviewOpen(true);
  }

  function closePreview() {
    setPreviewOpen(false);
  }

  async function expandPreview() {
    if (!previewUrl || browserExpandInProgressRef.current) return;
    browserExpandInProgressRef.current = true;
    try {
      await window.knowledgeBrowser?.browser.setPanelOpen(false);
      await animateNativeBrowserBounds(fullReadBrowserBounds(), 560);
      await window.knowledgeBrowser?.browser.setBounds(null);
      onReturnToRead(previewUrl);
    } finally {
      browserExpandInProgressRef.current = false;
    }
  }

  useEffect(() => {
    onPreviewOpenChange(previewOpen);
    return () => onPreviewOpenChange(false);
  }, [onPreviewOpenChange, previewOpen]);

  useEffect(() => {
    const pane = browserPaneRef.current;
    if (!pane) return;
    const observer = new ResizeObserver(syncExploreBrowserBounds);
    observer.observe(pane);
    window.addEventListener("resize", syncExploreBrowserBounds);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncExploreBrowserBounds);
    };
  }, []);

  useEffect(() => {
    if (previewCloseTimerRef.current !== null) {
      window.clearTimeout(previewCloseTimerRef.current);
      previewCloseTimerRef.current = null;
    }

    if (previewOpen && previewUrl) {
      previewWasOpenRef.current = true;
      syncExploreBrowserBounds();
      void window.knowledgeBrowser?.browser.open(previewUrl);
      return;
    }

    if (!previewWasOpenRef.current) {
      void window.knowledgeBrowser?.browser.hide();
      void window.knowledgeBrowser?.browser.setBounds(null);
      return;
    }

    previewCloseTimerRef.current = window.setTimeout(() => {
      previewWasOpenRef.current = false;
      previewCloseTimerRef.current = null;
      void window.knowledgeBrowser?.browser.hide();
      void window.knowledgeBrowser?.browser.setBounds(null);
    }, 460);

    return () => {
      if (previewCloseTimerRef.current !== null) {
        window.clearTimeout(previewCloseTimerRef.current);
        previewCloseTimerRef.current = null;
      }
    };
  }, [previewOpen, previewUrl]);

  useEffect(() => window.knowledgeBrowser?.browser.onPreviewClose(closePreview), []);
  useEffect(() => window.knowledgeBrowser?.browser.onPreviewExpand?.(() => void expandPreview()), [previewUrl]);

  return (
    <section className="explore-page" aria-label="Explore" data-browser-preview={previewOpen ? "true" : "false"}>
      <div className="explore-shell">
        <header className="collection-header explore-header">
          <div>
            <h1>Explore</h1>
            <span>{snapshot.watches.length} watched {snapshot.watches.length === 1 ? "source" : "sources"}</span>
          </div>
          <div className="explore-header__actions">
            <button className="explore-sources-button" type="button" onClick={() => {
              setRecommendationError("");
              setSourcesOpen(true);
            }}>
              <SettingsIcon size={15} strokeWidth={1.8} />
              Sources
            </button>
            <button className="icon-button" type="button" aria-label="Refresh watched sources" title="Refresh" disabled={refreshing} onClick={() => void loadSnapshot(true)}>
              <RefreshCw size={17} strokeWidth={1.9} className={refreshing ? "explore-refresh-icon explore-refresh-icon--active" : "explore-refresh-icon"} />
            </button>
          </div>
        </header>
        <div className="explore-content" data-browser-preview={previewOpen ? "true" : "false"}>
          <div className="explore-feed-pane">
            {loading ? (
              <div className="explore-loading">Checking watched sources...</div>
            ) : snapshot.items.length === 0 ? (
              <div className="explore-onboarding">
                <div className="explore-onboarding__intro">
                  <h2>{snapshot.watches.length ? "No updates yet." : "Build your first watchlist."}</h2>
                </div>
                {recommendationLists.length ? (
                  <RecommendedWatchlists
                    lists={recommendationLists}
                    busySourceId={recommendationBusySourceId}
                    onWatch={(source) => void prepareRecommendation(source)}
                  />
                ) : <div className="explore-loading">Loading recommendations...</div>}
                {recommendationError ? <div className="explore-recommendation-error">{recommendationError}</div> : null}
              </div>
            ) : (
              <div className="explore-timeline" aria-label="Watched updates">
                {snapshot.items.map((item) => (
                  <button
                    className="explore-item"
                    data-read={item.read ? "true" : "false"}
                    data-selected={previewOpen && previewItemId === item.id ? "true" : "false"}
                    type="button"
                    key={item.id}
                    onClick={() => void openItem(item)}
                  >
                    <span className="explore-item__rail" aria-hidden="true"><i /></span>
                    <span className="explore-item__content">
                      <span className="explore-item__source">
                        {item.favicon ? <img src={item.favicon} alt="" /> : <Globe2 size={14} strokeWidth={1.8} />}
                        <span>{item.sourceTitle || item.siteName}</span>
                        <small>{item.publishedAt
                          ? relativeExploreTime(item.publishedAt)
                          : `Found ${relativeExploreTime(item.discoveredAt)}`}</small>
                      </span>
                      <strong>{item.title}</strong>
                      {item.summary ? <p>{clipText(item.summary.replace(/<[^>]+>/g, " "), 280)}</p> : null}
                    </span>
                    {item.imageLocalUrl ? (
                      <span className="explore-item__cover" aria-hidden="true">
                        <img
                          src={item.imageLocalUrl}
                          alt=""
                          loading="lazy"
                          onError={(event) => { event.currentTarget.parentElement?.setAttribute("hidden", ""); }}
                        />
                      </span>
                    ) : null}
                    <ChevronRight size={17} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div ref={browserPaneRef} className="explore-browser-pane" aria-hidden={!previewOpen} />
        </div>
      </div>
      <DialogPresence value={sourcesOpen ? true : null}>
        {() => (
          <WatchSourcesDialog
            watches={snapshot.watches}
            recommendations={recommendationLists}
            recommendationBusySourceId={recommendationBusySourceId}
            recommendationError={recommendationError}
            onClose={() => {
              if (recommendationBusySourceId) return;
              setSourcesOpen(false);
              setRecommendationError("");
            }}
            onOpenUrl={(url) => {
              setSourcesOpen(false);
              window.setTimeout(() => onOpenUrl(url), 300);
            }}
            onChanged={() => void Promise.all([loadSnapshot(), loadRecommendations()])}
            onWatch={(source) => void prepareRecommendation(source)}
          />
        )}
      </DialogPresence>
      <DialogPresence value={watchPreview ? {
        preview: watchPreview,
        intervalHours: watchIntervalHours,
        busy: watchPreviewBusy,
        error: watchPreviewError
      } : null}>
        {(dialog) => (
          <WatchPreviewDialog
            preview={dialog.preview}
            backgroundSnapshot={null}
            intervalHours={dialog.intervalHours}
            busy={dialog.busy}
            error={dialog.error}
            onIntervalChange={setWatchIntervalHours}
            onCancel={() => {
              if (watchPreviewBusy) return;
              setWatchPreview(null);
              setWatchPreviewError("");
            }}
            onConfirm={() => void confirmRecommendedWatch()}
          />
        )}
      </DialogPresence>
    </section>
  );
}

type SettingsPageProps = {
  wallpaperSettings: WallpaperSettings;
  translationSettings: TranslationSettings;
  onWallpaperSettingsChange: (settings: WallpaperSettings) => void;
  onTranslationSettingsChange: (settings: TranslationSettings) => void;
};

function SettingsPage({ wallpaperSettings, translationSettings, onWallpaperSettingsChange, onTranslationSettingsChange }: SettingsPageProps) {
  const fallbackFileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef("");
  const [hasOpenAIKey, setHasOpenAIKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiBase, setApiBase] = useState(defaultOpenAIBase);
  const [openAIModel, setOpenAIModel] = useState("");
  const [availableOpenAIModels, setAvailableOpenAIModels] = useState<string[]>([]);
  const [openAIModelsLoading, setOpenAIModelsLoading] = useState(false);
  const [openAIModelsStatus, setOpenAIModelsStatus] = useState("");
  const [hasTavilyKey, setHasTavilyKey] = useState(false);
  const [tavilyKeyInput, setTavilyKeyInput] = useState("");
  const [settingsStatus, setSettingsStatus] = useState("");
  const [tavilyStatus, setTavilyStatus] = useState("");
  const [translationStatus, setTranslationStatus] = useState("");
  const [wallpaperStatus, setWallpaperStatus] = useState("");
  const [trajectoryViewerOpen, setTrajectoryViewerOpen] = useState(false);

  useEffect(() => {
    window.knowledgeBrowser?.settings.getOpenAIConfig().then((result) => {
      setHasOpenAIKey(result.hasKey);
      setApiBase(result.apiBase || defaultOpenAIBase);
      setOpenAIModel(result.model || "");
      if (result.hasKey) {
        void loadOpenAIModels();
      }
    });
    window.knowledgeBrowser?.settings.getTavilyConfig().then((result) => {
      setHasTavilyKey(result.hasKey);
    });

    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    };
  }, []);

  function updateWallpaperSettings(patch: Partial<WallpaperSettings>) {
    onWallpaperSettingsChange(normalizeWallpaperSettings({
      ...wallpaperSettings,
      ...patch
    }));
  }

  function updateTranslationSettings(patch: Partial<TranslationSettings>) {
    onTranslationSettingsChange(normalizeTranslationSettings({
      ...translationSettings,
      ...patch
    }));
  }

  async function loadOpenAIModels(announce = false) {
    const listModels = window.knowledgeBrowser?.settings.listOpenAIModels;

    if (!listModels) {
      setOpenAIModelsStatus("Model discovery is unavailable in this build.");
      return;
    }

    setOpenAIModelsLoading(true);
    setOpenAIModelsStatus("Loading models…");

    try {
      const result = await listModels();
      const models = Array.isArray(result?.models) ? result.models : [];
      setAvailableOpenAIModels(models);
      setOpenAIModelsStatus(models.length === 1 ? "1 model available." : `${models.length} models available.`);
      if (announce) {
        setSettingsStatus("Model list refreshed.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error || "");
      setAvailableOpenAIModels([]);
      setOpenAIModelsStatus(message.includes("OPENAI_KEY_MISSING")
        ? "Save an API key to load available models."
        : "Could not load models. You can still enter a model ID manually.");
    } finally {
      setOpenAIModelsLoading(false);
    }
  }

  async function saveOpenAIKey() {
    if (!apiKeyInput.trim()) {
      return;
    }

    try {
      await window.knowledgeBrowser?.settings.saveOpenAIKey(apiKeyInput);
      setHasOpenAIKey(true);
      setApiKeyInput("");
      setSettingsStatus("OpenAI key saved.");
      void loadOpenAIModels();
    } catch {
      setSettingsStatus("Could not save OpenAI key.");
    }
  }

  async function clearOpenAIKey() {
    await window.knowledgeBrowser?.settings.clearOpenAIKey();
    setHasOpenAIKey(false);
    setApiKeyInput("");
    setAvailableOpenAIModels([]);
    setOpenAIModelsStatus("Save an API key to load available models.");
    setSettingsStatus("OpenAI key cleared.");
  }

  async function saveOpenAIBase() {
    const nextBase = apiBase.trim() || defaultOpenAIBase;

    try {
      const result = await window.knowledgeBrowser?.settings.saveOpenAIBase(nextBase);
      setApiBase(result?.apiBase || nextBase);
      setSettingsStatus("API base saved.");
      if (hasOpenAIKey) {
        void loadOpenAIModels();
      }
    } catch {
      setSettingsStatus("Could not save API base.");
    }
  }

  async function saveOpenAIModel() {
    const nextModel = openAIModel.trim();

    try {
      const result = await window.knowledgeBrowser?.settings.saveOpenAIModel?.(nextModel);
      const savedModel = result?.model ?? nextModel;

      setOpenAIModel(savedModel);
      setSettingsStatus(savedModel ? "Model saved." : "No default model selected.");
    } catch {
      setSettingsStatus("Could not save model.");
    }
  }

  async function saveTavilyKey() {
    if (!tavilyKeyInput.trim()) return;

    try {
      await window.knowledgeBrowser?.settings.saveTavilyKey(tavilyKeyInput);
      setHasTavilyKey(true);
      setTavilyKeyInput("");
      setTavilyStatus("Tavily key saved.");
    } catch {
      setTavilyStatus("Could not save Tavily key.");
    }
  }

  async function clearTavilyKey() {
    await window.knowledgeBrowser?.settings.clearTavilyKey();
    setHasTavilyKey(false);
    setTavilyKeyInput("");
    setTavilyStatus("Tavily key cleared.");
  }

  function saveTargetLanguage(nextLanguage: string) {
    const normalizedLanguage = nextLanguage.trim() || defaultTargetLanguage;

    updateTranslationSettings({ targetLanguage: normalizedLanguage });
    setTranslationStatus("Target language saved.");
  }

  async function chooseLocalWallpaper() {
    try {
      const result = await window.knowledgeBrowser?.wallpaper?.chooseLocalImage?.();

      if (result?.cancelled) {
        return;
      }

      if (result?.settings) {
        onWallpaperSettingsChange(normalizeWallpaperSettings(result.settings));
        setWallpaperStatus("Local wallpaper selected.");
        return;
      }
    } catch {
      setWallpaperStatus("Could not choose local wallpaper.");
      return;
    }

    fallbackFileInputRef.current?.click();
  }

  function handleFallbackLocalWallpaper(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
    }

    const objectUrl = URL.createObjectURL(file);
    objectUrlRef.current = objectUrl;
    updateWallpaperSettings({
      enabled: true,
      source: "local",
      localOriginalName: file.name,
      localUrl: objectUrl
    });
    setWallpaperStatus("Local wallpaper selected for this session.");
    event.target.value = "";
  }

  return (
    <section className="settings-page" aria-label="Settings">
      <div className="settings-shell">
        <header className="collection-header">
          <h1>Settings</h1>
        </header>

        <div className="settings-list">
          <section className="settings-section" aria-labelledby="settings-model">
            <div className="settings-section__head">
              <h2 id="settings-model">Model</h2>
              <p>{hasOpenAIKey ? "OpenAI key saved" : "No OpenAI key saved"}</p>
            </div>

            <div className="settings-field">
              <label htmlFor="settings-openai-key">OpenAI key</label>
              <input
                id="settings-openai-key"
                className="panel-input"
                type="password"
                value={apiKeyInput}
                placeholder={hasOpenAIKey ? "Saved" : "sk-..."}
                onChange={(event) => setApiKeyInput(event.target.value)}
                onBlur={saveOpenAIKey}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
              />
              {hasOpenAIKey ? (
                <button className="panel-link-button" type="button" onClick={clearOpenAIKey}>
                  Clear key
                </button>
              ) : null}
            </div>

            <div className="settings-field">
              <label htmlFor="settings-openai-base">API base</label>
              <input
                id="settings-openai-base"
                className="panel-input"
                value={apiBase}
                placeholder={defaultOpenAIBase}
                spellCheck={false}
                onChange={(event) => setApiBase(event.target.value)}
                onBlur={saveOpenAIBase}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
              />
            </div>

            <div className="settings-field">
              <label htmlFor="settings-openai-model">Default model</label>
              <div className="settings-row settings-row--local">
                <input
                  id="settings-openai-model"
                  className="panel-input"
                  list="settings-openai-model-options"
                  value={openAIModel}
                  placeholder="Choose or enter a model"
                  spellCheck={false}
                  aria-describedby="settings-openai-model-status"
                  onChange={(event) => setOpenAIModel(event.target.value)}
                  onBlur={saveOpenAIModel}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                />
                <datalist id="settings-openai-model-options">
                  {availableOpenAIModels.map((model) => <option key={model} value={model} />)}
                </datalist>
                <button
                  className="settings-secondary-button settings-secondary-button--quiet"
                  type="button"
                  disabled={!hasOpenAIKey || openAIModelsLoading}
                  onClick={() => void loadOpenAIModels(true)}
                >
                  <RefreshCw size={14} strokeWidth={1.9} className={openAIModelsLoading ? "spin" : ""} />
                  {openAIModelsLoading ? "Loading" : "Refresh"}
                </button>
              </div>
              <span className="settings-field__hint" id="settings-openai-model-status">
                {openAIModelsStatus || (hasOpenAIKey ? "Choose a model returned by this API, or enter an ID manually." : "Save an API key to load available models.")}
              </span>
            </div>

            <div className="settings-status" role="status" aria-live="polite">
              {settingsStatus}
            </div>
          </section>

          <section className="settings-section" aria-labelledby="settings-web-research">
            <div className="settings-section__head">
              <h2 id="settings-web-research">Web research</h2>
              <p>{hasTavilyKey ? "Tavily available to the indexing agent" : "Add Tavily for search and fact-checking"}</p>
            </div>

            <div className="settings-field">
              <label htmlFor="settings-tavily-key">Tavily API key</label>
              <input
                id="settings-tavily-key"
                className="panel-input"
                type="password"
                value={tavilyKeyInput}
                placeholder={hasTavilyKey ? "Saved" : "tvly-..."}
                onChange={(event) => setTavilyKeyInput(event.target.value)}
                onBlur={saveTavilyKey}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
              />
              {hasTavilyKey ? (
                <button className="panel-link-button" type="button" onClick={clearTavilyKey}>
                  Clear key
                </button>
              ) : null}
            </div>

            <div className="settings-status" role="status" aria-live="polite">
              {tavilyStatus}
            </div>
          </section>

          <section className="settings-section" aria-labelledby="settings-translation">
            <div className="settings-section__head">
              <h2 id="settings-translation">Immersive translation</h2>
              <p>{translationSettings.enabled ? "Starts automatically while reading" : "Off until enabled"}</p>
            </div>

            <div className="settings-field">
              <label>Start immersive translation</label>
              <div className="segmented-control" role="group" aria-label="Start immersive translation">
                <button
                  className={translationSettings.enabled ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                  type="button"
                  onClick={() => updateTranslationSettings({ enabled: true })}
                >
                  Yes
                </button>
                <button
                  className={!translationSettings.enabled ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                  type="button"
                  onClick={() => updateTranslationSettings({ enabled: false })}
                >
                  No
                </button>
              </div>
            </div>

            <div className="settings-field">
              <label htmlFor="settings-target-language">Target language</label>
              <select
                id="settings-target-language"
                className="panel-input settings-select"
                value={translationSettings.targetLanguage}
                onChange={(event) => saveTargetLanguage(event.target.value)}
              >
                {getTargetLanguageOptions(translationSettings.targetLanguage).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="settings-status" role="status" aria-live="polite">
              {translationStatus}
            </div>
          </section>

          <section className="settings-section" aria-labelledby="settings-library">
            <div className="settings-section__head">
              <h2 id="settings-library">Library</h2>
              <p>Articles and entities are stored as portable files.</p>
            </div>

            <div className="settings-field">
              <label>StarIsle Library</label>
              <div className="settings-row settings-row--local">
                <div className="settings-local-name">File-native knowledge base</div>
                <div className="settings-row__actions">
                  <button className="settings-secondary-button settings-secondary-button--quiet" type="button" onClick={() => setTrajectoryViewerOpen(true)}>
                    <FileText size={15} strokeWidth={1.9} />
                    View logs
                  </button>
                  <button
                    className="settings-secondary-button"
                    type="button"
                    onClick={() => void window.knowledgeBrowser?.library.openFolder()}
                  >
                    <FolderOpen size={15} strokeWidth={1.9} />
                    Open folder
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="settings-section" aria-labelledby="settings-wallpaper">
            <div className="settings-section__head">
              <h2 id="settings-wallpaper">Wallpaper</h2>
              <p>{wallpaperSettings.enabled ? "Shown on Read home" : "Hidden on Read home"}</p>
            </div>

            <div className="settings-field">
              <label>Show wallpaper</label>
              <div className="segmented-control" role="group" aria-label="Show wallpaper">
                <button
                  className={wallpaperSettings.enabled ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                  type="button"
                  onClick={() => updateWallpaperSettings({ enabled: true })}
                >
                  Yes
                </button>
                <button
                  className={!wallpaperSettings.enabled ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                  type="button"
                  onClick={() => updateWallpaperSettings({ enabled: false })}
                >
                  No
                </button>
              </div>
            </div>

            {wallpaperSettings.enabled ? (
              <>
                <div className="settings-field">
                  <label>Source</label>
                  <div className="segmented-control segmented-control--wide" role="group" aria-label="Wallpaper source">
                    <button
                      className={wallpaperSettings.source === "bing-daily" ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                      type="button"
                      onClick={() => updateWallpaperSettings({ source: "bing-daily" })}
                    >
                      Bing daily image
                    </button>
                    <button
                      className={wallpaperSettings.source === "local" ? "segmented-control__item segmented-control__item--active" : "segmented-control__item"}
                      type="button"
                      onClick={() => updateWallpaperSettings({ source: "local" })}
                    >
                      Local image
                    </button>
                  </div>
                </div>

                {wallpaperSettings.source === "local" ? (
                  <div className="settings-field">
                    <label>Local image</label>
                    <div className="settings-row settings-row--local">
                      <div className="settings-local-name">
                        {wallpaperSettings.localOriginalName || wallpaperSettings.localFileName || "No image selected"}
                      </div>
                      <button className="settings-secondary-button" type="button" onClick={chooseLocalWallpaper}>
                        <Upload size={15} strokeWidth={1.9} />
                        Choose
                      </button>
                    </div>
                    <input
                      ref={fallbackFileInputRef}
                      className="settings-file-input"
                      type="file"
                      accept="image/*"
                      onChange={handleFallbackLocalWallpaper}
                    />
                  </div>
                ) : null}
              </>
            ) : null}

            <div className="settings-status" role="status" aria-live="polite">
              {wallpaperStatus}
            </div>
          </section>
        </div>
      </div>
      <DialogPresence value={trajectoryViewerOpen ? true : null}>
        {() => <TrajectoryViewerDialog onClose={() => setTrajectoryViewerOpen(false)} />}
      </DialogPresence>
    </section>
  );
}

function formatTrajectoryTime(value: string) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? formatTimestamp(timestamp) : "Unknown time";
}

function formatTrajectoryJson(value: unknown) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function TrajectoryViewerDialog({ onClose }: { onClose: () => void }) {
  const animationState = useDialogAnimationState();
  const [summaries, setSummaries] = useState<TrajectorySummary[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [trajectory, setTrajectory] = useState<AgentTrajectory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let firstLoad = true;

    async function loadSummaries() {
      if (firstLoad) setLoading(true);
      setError("");

      try {
        const nextSummaries = await window.knowledgeBrowser?.trajectories.list(200) || [];

        if (!cancelled) {
          setSummaries(nextSummaries);
          setSelectedId((current) => current || nextSummaries[0]?.id || "");
        }
      } catch {
        if (!cancelled) setError("Could not load trajectories.");
      } finally {
        if (!cancelled && firstLoad) setLoading(false);
        firstLoad = false;
      }
    }

    void loadSummaries();
    const refreshTimer = window.setInterval(loadSummaries, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setTrajectory(null);
      return;
    }

    let cancelled = false;
    setTrajectory(null);

    function loadTrajectory() {
      window.knowledgeBrowser?.trajectories.get(selectedId).then((nextTrajectory) => {
        if (!cancelled) setTrajectory(nextTrajectory || null);
      }).catch(() => {
        if (!cancelled) setError("Could not read this trajectory.");
      });
    }

    loadTrajectory();
    const refreshTimer = window.setInterval(loadTrajectory, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [selectedId]);

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const selectedSummary = summaries.find((summary) => summary.id === selectedId) || null;

  return createPortal(
    <div
      className="trajectory-dialog-backdrop"
      data-dialog-state={animationState}
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section className="trajectory-dialog" role="dialog" aria-modal="true" aria-labelledby="trajectory-dialog-title">
        <header className="trajectory-dialog__header">
          <div>
            <h2 id="trajectory-dialog-title">Agent trajectories</h2>
            <p>ATIF v1.7 · complete indexing runs</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close trajectories" title="Close" onClick={onClose}>
            <X size={18} strokeWidth={1.9} />
          </button>
        </header>

        <div className="trajectory-dialog__body">
          <nav className="trajectory-list" aria-label="Indexing trajectories">
            {loading ? <div className="trajectory-list__empty">Loading...</div> : null}
            {!loading && error && summaries.length === 0 ? <div className="trajectory-list__empty">{error}</div> : null}
            {!loading && !error && summaries.length === 0 ? <div className="trajectory-list__empty">No trajectories yet.</div> : null}
            {summaries.map((summary) => (
              <button
                key={summary.id}
                className={summary.id === selectedId ? "trajectory-list__item trajectory-list__item--active" : "trajectory-list__item"}
                type="button"
                onClick={() => setSelectedId(summary.id)}
              >
                <span className="trajectory-list__title">{summary.title}</span>
                <span className="trajectory-list__meta">
                  <i data-status={summary.status} />
                  {formatTrajectoryTime(summary.startedAt)} · {summary.toolCallCount} tools
                </span>
              </button>
            ))}
          </nav>

          <main className="trajectory-detail">
            {selectedSummary ? (
              <header className="trajectory-detail__summary">
                <div>
                  <span className="trajectory-status" data-status={selectedSummary.status}>{selectedSummary.status}</span>
                  <h3>{selectedSummary.title}</h3>
                </div>
                <p>
                  {selectedSummary.model || "Unknown model"} · {selectedSummary.stepCount} steps · {(selectedSummary.promptTokens + selectedSummary.completionTokens).toLocaleString()} tokens
                </p>
              </header>
            ) : null}

            {!selectedSummary ? <div className="trajectory-detail__empty">Select a trajectory.</div> : null}
            {selectedSummary && !trajectory ? <div className="trajectory-detail__empty">Loading trajectory...</div> : null}

            {trajectory ? (
              <div className="trajectory-steps">
                {trajectory.steps.map((step) => (
                  <article className="trajectory-step" data-source={step.source} key={step.step_id}>
                    <div className="trajectory-step__rail"><span>{step.step_id}</span></div>
                    <div className="trajectory-step__content">
                      <header>
                        <strong>{step.source === "agent" ? `Agent${step.extra?.round ? ` · round ${step.extra.round}` : ""}` : step.source}</strong>
                        <time>{formatTrajectoryTime(step.timestamp || "")}</time>
                      </header>

                      {step.message ? (
                        step.source === "agent" && step.message.length < 500
                          ? <p className="trajectory-step__message">{step.message}</p>
                          : (
                            <details className="trajectory-payload" open={step.source === "user"}>
                              <summary>{step.source === "system" ? "System prompt" : "Message"}</summary>
                              <pre>{step.message}</pre>
                            </details>
                          )
                      ) : null}

                      {step.reasoning_content ? (
                        <details className="trajectory-payload">
                          <summary>Reasoning</summary>
                          <pre>{step.reasoning_content}</pre>
                        </details>
                      ) : null}

                      {step.tool_calls?.map((toolCall) => {
                        const result = step.observation?.results.find((item) => item.source_call_id === toolCall.tool_call_id);

                        return (
                          <details className="trajectory-tool" key={toolCall.tool_call_id}>
                            <summary>
                              <span>{toolCall.function_name}</span>
                              <small>{result ? "completed" : "no observation"}</small>
                            </summary>
                            <div>
                              <label>Arguments</label>
                              <pre>{formatTrajectoryJson(toolCall.arguments)}</pre>
                              {result?.content ? (
                                <>
                                  <label>Observation</label>
                                  <pre>{result.content}</pre>
                                </>
                              ) : null}
                            </div>
                          </details>
                        );
                      })}

                      {step.metrics ? (
                        <div className="trajectory-step__metrics">
                          <span>{step.metrics.prompt_tokens?.toLocaleString() || 0} in</span>
                          <span>{step.metrics.completion_tokens?.toLocaleString() || 0} out</span>
                          {step.metrics.cached_tokens ? <span>{step.metrics.cached_tokens.toLocaleString()} cached</span> : null}
                        </div>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
          </main>
        </div>
      </section>
    </div>,
    document.body
  );
}

function getHostLabel(value: string) {
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}

function getArticleDocumentType(article: Article): "pdf" | "web" {
  if (article.documentType === "pdf") {
    return "pdf";
  }

  try {
    const url = new URL(article.url);
    return /\.pdf$/i.test(url.pathname) || /\/pdf(?:\/|$)/i.test(url.pathname) ? "pdf" : "web";
  } catch {
    return "web";
  }
}

const highlightColorOptions: Array<{ value: HighlightColor; label: string }> = [
  { value: "yellow", label: "Yellow" },
  { value: "green", label: "Green" },
  { value: "blue", label: "Blue" },
  { value: "pink", label: "Pink" },
  { value: "purple", label: "Purple" }
];

function HighlightColorSwatches({ value = "yellow", onChange }: { value?: HighlightColor; onChange: (color: HighlightColor) => void }) {
  return (
    <div className="highlight-swatches" role="radiogroup" aria-label="Highlight color">
      {highlightColorOptions.map((option) => (
        <button
          key={option.value}
          type="button"
          data-color={option.value}
          aria-label={option.label}
          aria-checked={value === option.value}
          role="radio"
          title={option.label}
          onClick={() => onChange(option.value)}
        />
      ))}
    </div>
  );
}

type BrowserPageProps = {
  initialUrl: string;
  revealToolbar?: boolean;
  notice: string;
  onHome: () => void;
  onOpenUrl: (input: string) => void;
  onCurrentUrlChange: (url: string, title: string, documentType: "web" | "pdf") => void;
  onOpenCollectedArticle: (articleId: string, sourcePreviewUrl: string) => void;
  onShowNotice: (message: string) => void;
};

type CollectSnapshotEffect = {
  dataUrl: string;
  bounds: { x: number; y: number; width: number; height: number };
  endX: number;
  endY: number;
  midX: number;
  midY: number;
  endScale: number;
  active: boolean;
};

type BrowserBackgroundSnapshot = Pick<CollectSnapshotEffect, "dataUrl" | "bounds">;

type TranslationPanelState = {
  source: string;
  result: string;
  status: "idle" | "loading" | "result" | "error";
};

type AssistantRunState = {
  runId: string;
  question: string;
  annotations: AssistantAnnotation[];
  reasoning: string;
  tools: AssistantToolActivity[];
  content: string;
  status: "running" | "done" | "error";
  error?: string;
};

function cleanWatchPreviewText(value: string) {
  const document = new DOMParser().parseFromString(value, "text/html");
  return (document.body.textContent || "").replace(/\s+/g, " ").trim();
}

function formatWatchPreviewDate(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return cleanWatchPreviewText(value);
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric"
  }).format(timestamp);
}

function WatchDialogBackground({ snapshot, staging = false }: {
  snapshot: BrowserBackgroundSnapshot;
  staging?: boolean;
}) {
  return (
    <div
      className={staging ? "watch-dialog-background watch-dialog-background--staging" : "watch-dialog-background"}
      aria-hidden="true"
      style={{
        left: snapshot.bounds.x,
        top: snapshot.bounds.y,
        width: snapshot.bounds.width,
        height: snapshot.bounds.height
      }}
    >
      <img src={snapshot.dataUrl} alt="" draggable={false} />
    </div>
  );
}

function WatchAgentConsentDialog({ consent, backgroundSnapshot, busy, error, onCancel, onConfirm }: {
  consent: WatchAgentConsent;
  backgroundSnapshot: BrowserBackgroundSnapshot | null;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const animationState = useDialogAnimationState();
  return createPortal(
    <div className="watch-dialog-backdrop" data-dialog-state={animationState} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      {backgroundSnapshot ? <WatchDialogBackground snapshot={backgroundSnapshot} /> : null}
      <section className="watch-agent-consent-dialog" role="dialog" aria-modal="true" aria-labelledby="watch-agent-consent-title" aria-describedby="watch-agent-consent-description">
        <div className="watch-agent-consent-dialog__icon" aria-hidden="true">
          <Sparkles size={20} strokeWidth={1.8} />
        </div>
        <button className="icon-button watch-agent-consent-dialog__close" type="button" aria-label="Close" title="Close" disabled={busy} onClick={onCancel}>
          <X size={18} strokeWidth={1.9} />
        </button>
        <h2 id="watch-agent-consent-title">No feed found</h2>
        <p id="watch-agent-consent-description">
          StarIsle couldn’t find an RSS, Atom, or JSON Feed for <strong>{consent.sourceTitle || consent.siteName}</strong>.
        </p>
        <div className="watch-agent-consent-dialog__explanation">
          Use an AI monitor instead? It will periodically open this source and identify new articles from the page structure.
        </div>
        <small title={consent.baseUrl}>{consent.baseUrl}</small>
        {error ? <p className="watch-dialog__error">{error}</p> : null}
        <footer>
          <button className="watch-dialog__cancel" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
          <button className="watch-dialog__confirm" type="button" disabled={busy} onClick={onConfirm}>
            {busy ? "Preparing monitor..." : "Use AI monitor"}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}

function WatchPreviewDialog({ preview, backgroundSnapshot, intervalHours, busy, error, onIntervalChange, onCancel, onConfirm }: {
  preview: WatchPreview;
  backgroundSnapshot: BrowserBackgroundSnapshot | null;
  intervalHours: 1 | 3 | 6;
  busy: boolean;
  error: string;
  onIntervalChange: (value: 1 | 3 | 6) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const animationState = useDialogAnimationState();
  return createPortal(
    <div className="watch-dialog-backdrop" data-dialog-state={animationState} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      {backgroundSnapshot ? <WatchDialogBackground snapshot={backgroundSnapshot} /> : null}
      <section className="watch-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="watch-dialog-title">
        <header className="watch-preview-dialog__header">
          <div>
            <h2 id="watch-dialog-title">Watch this source?</h2>
            <p>Review what StarIsle found before subscribing.</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close" title="Close" disabled={busy} onClick={onCancel}>
            <X size={18} strokeWidth={1.9} />
          </button>
        </header>

        <div className="watch-preview-dialog__body">
          <aside className="watch-preview-source">
            <div className="watch-preview-source__identity">
              <span>
                {preview.favicon ? <img src={preview.favicon} alt="" /> : <Globe2 size={18} strokeWidth={1.8} />}
              </span>
              <div>
                <strong>{preview.sourceTitle || preview.siteName}</strong>
                <small>{preview.siteName}</small>
              </div>
            </div>

            <dl className="watch-preview-source__facts">
              <div>
                <dt>Base URL</dt>
                <dd title={preview.baseUrl}>{preview.baseUrl}</dd>
              </div>
              <div>
                <dt>Method</dt>
                <dd><span data-method={preview.method}>{preview.method === "rss" ? "RSS / Atom" : preview.monitorKind === "built-in" ? "Page monitor" : "AI monitor"}</span></dd>
              </div>
              {preview.feedUrl ? (
                <div>
                  <dt>Feed</dt>
                  <dd title={preview.feedUrl}>{watchSourceDisplayUrl(preview.feedUrl)}</dd>
                </div>
              ) : null}
            </dl>

            <div className="watch-dialog__interval">
              <label>Check for updates</label>
              <div role="radiogroup" aria-label="Watch interval">
                {([1, 3, 6] as const).map((hours) => (
                  <button type="button" role="radio" aria-checked={intervalHours === hours} key={hours} onClick={() => onIntervalChange(hours)}>
                    {hours}h
                  </button>
                ))}
              </div>
            </div>
          </aside>

          <main className="watch-preview-items">
            <header>
              <h3>Latest articles</h3>
            </header>
            <div>
              {preview.items.map((item, index) => (
                <article className="watch-preview-item" key={`${item.url}-${index}`}>
                  <div>
                    <strong>{cleanWatchPreviewText(item.title)}</strong>
                    {item.summary ? <p>{cleanWatchPreviewText(item.summary)}</p> : null}
                    {item.publishedText ? <small>{formatWatchPreviewDate(item.publishedText)}</small> : null}
                  </div>
                </article>
              ))}
            </div>
          </main>
        </div>

        {error ? <p className="watch-dialog__error">{error}</p> : null}
        <footer className="watch-preview-dialog__footer">
          <button className="watch-dialog__cancel" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
          <button className="watch-dialog__confirm" type="button" disabled={busy} onClick={onConfirm}>
            {busy ? "Subscribing..." : "Start watching"}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}

function AssistantDisclosure({
  icon,
  label,
  meta,
  running = false,
  children
}: {
  icon: ReactNode;
  label: string;
  meta?: string;
  running?: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(running);

  return (
    <section className="assistant-disclosure" data-expanded={expanded} data-running={running}>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
        <span className="assistant-disclosure__label">
          {icon}
          <span>{label}</span>
          {running ? <i aria-label="Running" /> : null}
        </span>
        <span className="assistant-disclosure__meta">
          {meta ? <small>{meta}</small> : null}
          <ChevronRight size={14} strokeWidth={1.9} />
        </span>
      </button>
      <div className="assistant-disclosure__reveal">
        <div className="assistant-disclosure__content">{children}</div>
      </div>
    </section>
  );
}

function AssistantToolTrace({ tool }: { tool: AssistantToolActivity }) {
  const friendlyName = tool.name === "read_source"
    ? "Read source"
    : tool.name === "search_source"
      ? "Search source"
      : tool.name === "report_progress"
        ? "Update reasoning"
        : tool.name;

  return (
    <AssistantDisclosure
      icon={<Wrench size={14} strokeWidth={1.9} />}
      label={friendlyName}
      meta={tool.status === "running" ? "running" : tool.status}
      running={tool.status === "running"}
    >
      <div className="assistant-tool-trace__detail" data-status={tool.status}>
        <pre>{JSON.stringify(tool.arguments, null, 2)}</pre>
        {tool.result ? <pre>{tool.result}</pre> : null}
      </div>
    </AssistantDisclosure>
  );
}

function AssistantActivityView({ reasoning, tools, running = false }: { reasoning?: string; tools?: AssistantToolActivity[]; running?: boolean }) {
  if (!reasoning && (!tools || tools.length === 0) && !running) return null;

  return (
    <div className="assistant-activity">
      {reasoning || running ? (
        <AssistantDisclosure
          icon={<ListTree size={14} strokeWidth={1.9} />}
          label={running ? "Thinking" : "Reasoning"}
          running={running}
        >
          <p className="assistant-reasoning__content">{reasoning || "Reading the source and deciding what to inspect."}</p>
        </AssistantDisclosure>
      ) : null}
      {tools?.map((tool) => <AssistantToolTrace key={tool.id} tool={tool} />)}
    </div>
  );
}

function stripAssistantEntityProposalMarkup(value: string) {
  const source = String(value || "");
  const marker = "<entity_proposal>";
  const markerIndex = source.toLocaleLowerCase().indexOf(marker);

  if (markerIndex >= 0) return source.slice(0, markerIndex).trim();
  const lowerSource = source.toLocaleLowerCase();
  for (let length = marker.length - 1; length > 0; length -= 1) {
    if (lowerSource.endsWith(marker.slice(0, length))) {
      return source.slice(0, -length).trim();
    }
  }
  return source.trim();
}

function AssistantEntityProposalCard({ proposal, busy, error, onDecision }: {
  proposal: AssistantEntityProposal;
  busy: boolean;
  error: string;
  onDecision: (decision: "accept" | "decline") => void;
}) {
  if (proposal.status === "declined") return null;

  if (proposal.status === "accepted") {
    return (
      <div className="assistant-entity-proposal" data-status="accepted">
        <Check size={16} strokeWidth={2} aria-hidden="true" />
        <div>
          <strong>Added to Entities</strong>
          <span>{proposal.entityTitle || proposal.term}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="assistant-entity-proposal" data-status="pending">
      <div className="assistant-entity-proposal__heading">
        <span aria-hidden="true"><Sparkles size={15} strokeWidth={1.9} /></span>
        <div>
          <strong>Add “{proposal.term}” to Entities?</strong>
          <p>StarIsle will create its Markdown entity and connect it to this article.</p>
        </div>
      </div>
      {error ? <p className="assistant-entity-proposal__error">{error}</p> : null}
      <div className="assistant-entity-proposal__actions">
        <button type="button" disabled={busy} onClick={() => onDecision("decline")}>No</button>
        <button type="button" disabled={busy} onClick={() => onDecision("accept")}>
          {busy ? "Adding…" : "Yes, add"}
        </button>
      </div>
    </div>
  );
}

function BrowserPage({ initialUrl, revealToolbar = false, notice, onHome, onOpenUrl, onCurrentUrlChange, onOpenCollectedArticle, onShowNotice }: BrowserPageProps) {
  const addressInputRef = useRef<HTMLInputElement>(null);
  const collectButtonRef = useRef<HTMLButtonElement>(null);
  const assistantConversationRef = useRef<HTMLDivElement>(null);
  const assistantInputRef = useRef<HTMLTextAreaElement>(null);
  const [currentUrl, setCurrentUrl] = useState(initialUrl);
  const [currentTitle, setCurrentTitle] = useState("");
  const [addressInput, setAddressInput] = useState(initialUrl);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [currentDocumentType, setCurrentDocumentType] = useState<"web" | "pdf">(() => inferRecentDocumentType(initialUrl));
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>("assistant");
  const [translationPanel, setTranslationPanel] = useState<TranslationPanelState>({
    source: "",
    result: "",
    status: "idle"
  });
  const [translationStatus, setTranslationStatus] = useState("");
  const [assistantAnnotations, setAssistantAnnotations] = useState<AssistantAnnotation[]>([]);
  const [assistantInput, setAssistantInput] = useState("");
  const [annotationsExpanded, setAnnotationsExpanded] = useState(true);
  const [assistantRun, setAssistantRun] = useState<AssistantRunState | null>(null);
  const [assistantProposalBusyId, setAssistantProposalBusyId] = useState("");
  const [assistantProposalErrors, setAssistantProposalErrors] = useState<Record<string, string>>({});
  const [focusedExcerptId, setFocusedExcerptId] = useState("");
  const [collectState, setCollectState] = useState<"idle" | "collecting" | "collected" | "error">("idle");
  const [collectedArticleId, setCollectedArticleId] = useState("");
  const [artifactsSnapshot, setArtifactsSnapshot] = useState<ArtifactsSnapshot | null>(null);
  const [activeThread, setActiveThread] = useState<AIThread | null>(null);
  const [collectSnapshotEffect, setCollectSnapshotEffect] = useState<CollectSnapshotEffect | null>(null);
  const [watchState, setWatchState] = useState<"idle" | "checking" | "watched" | "error">("idle");
  const [watchPreview, setWatchPreview] = useState<WatchPreview | null>(null);
  const [watchAgentConsent, setWatchAgentConsent] = useState<WatchAgentConsent | null>(null);
  const [watchAgentConsentBusy, setWatchAgentConsentBusy] = useState(false);
  const [watchAgentConsentError, setWatchAgentConsentError] = useState("");
  const [watchBackgroundSnapshot, setWatchBackgroundSnapshot] = useState<BrowserBackgroundSnapshot | null>(null);
  const [watchIntervalHours, setWatchIntervalHours] = useState<1 | 3 | 6>(3);
  const [watchPreviewError, setWatchPreviewError] = useState("");
  const [watchPreviewBusy, setWatchPreviewBusy] = useState(false);
  const collectEffectTimerRef = useRef<number | null>(null);
  const watchBackgroundReleaseTimerRef = useRef<number | null>(null);
  const collectEffectMountedRef = useRef(true);
  const collectRequestActiveRef = useRef(false);
  const browserHandoffRef = useRef(false);
  const artifactsRequestIdRef = useRef(0);
  const assistantNewConversationRef = useRef(false);

  const currentExcerpts = artifactsSnapshot?.currentArticleArtifacts.excerpts ?? [];
  const visibleAssistantRunContent = stripAssistantEntityProposalMarkup(assistantRun?.content || "");

  function selectPanelTab(nextTab: PanelTab) {
    setPanelTab(nextTab);
    if (nextTab !== "translation") {
      void window.knowledgeBrowser?.translation?.deactivatePanel?.();
    }
  }

  useEffect(() => {
    collectEffectMountedRef.current = true;

    return () => {
      collectEffectMountedRef.current = false;

      if (collectEffectTimerRef.current !== null) {
        window.clearTimeout(collectEffectTimerRef.current);
      }
      if (watchBackgroundReleaseTimerRef.current !== null) {
        window.clearTimeout(watchBackgroundReleaseTimerRef.current);
      }
    };
  }, []);

  async function refreshArtifacts(url = currentUrl, title = "") {
    const requestId = artifactsRequestIdRef.current + 1;
    artifactsRequestIdRef.current = requestId;
    const snapshot = await window.knowledgeBrowser?.artifacts?.getSnapshot({
      url,
      title
    });

    if (snapshot && requestId === artifactsRequestIdRef.current) {
      setArtifactsSnapshot(snapshot);
      if (!assistantNewConversationRef.current) {
        setActiveThread(snapshot.currentArticleArtifacts.aiThreads[0] || null);
      }
    }
  }

  useEffect(() => {
    setCurrentUrl(initialUrl);
    setAddressInput(initialUrl);
    setArtifactsSnapshot(null);
    setIsLoading(true);
    void window.knowledgeBrowser?.browser.setBounds(null);
    window.knowledgeBrowser?.browser.open(initialUrl).catch(() => {
      onShowNotice("Could not open this page.");
      window.setTimeout(() => onShowNotice(""), 2200);
    });
    void refreshArtifacts(initialUrl);
  }, [initialUrl]);

  useEffect(() => {
    return window.knowledgeBrowser?.browser.onState((state) => {
      if (state.url) {
        const originalUrl = restoreOriginalPageUrl(state.url) || initialUrl;
        setCurrentUrl(originalUrl);
        setCurrentTitle(state.title || "");
        setAddressInput(originalUrl);
        setArtifactsSnapshot(null);
        onCurrentUrlChange(originalUrl, state.title || "", state.documentType || inferRecentDocumentType(originalUrl));
        void refreshArtifacts(originalUrl);
      }

      setCanGoBack(state.canGoBack);
      setCanGoForward(state.canGoForward);
      setIsLoading(state.isLoading);
      setCurrentDocumentType(state.documentType || inferRecentDocumentType(state.url || currentUrl));
    });
  }, []);

  useEffect(() => {
    window.knowledgeBrowser?.browser.setPanelOpen(aiPanelOpen);
  }, [aiPanelOpen]);

  useEffect(() => {
    if (currentDocumentType !== "pdf" && panelTab === "translation") {
      setPanelTab("assistant");
      void window.knowledgeBrowser?.translation?.deactivatePanel?.();
    }
  }, [currentDocumentType, panelTab]);

  useEffect(() => {
    assistantNewConversationRef.current = false;
    setActiveThread(null);
    setAssistantAnnotations([]);
    setAssistantInput("");
    setAssistantRun(null);
    setAssistantProposalBusyId("");
    setAssistantProposalErrors({});
    collectRequestActiveRef.current = false;
    setCollectState("idle");
    setCollectedArticleId("");
    setWatchPreview(null);
    setWatchAgentConsent(null);
    setWatchAgentConsentBusy(false);
    setWatchAgentConsentError("");
    if (watchBackgroundReleaseTimerRef.current !== null) {
      window.clearTimeout(watchBackgroundReleaseTimerRef.current);
      watchBackgroundReleaseTimerRef.current = null;
    }
    setWatchBackgroundSnapshot(null);
    setWatchPreviewError("");
    setWatchState("idle");
    if (inferRecentDocumentType(currentUrl) === "web") {
      void window.knowledgeBrowser?.watch.getByUrl(currentUrl).then((watch) => {
        setWatchState(watch ? "watched" : "idle");
      });
    }
  }, [currentUrl]);

  useEffect(() => {
    return window.knowledgeBrowser?.watch.onChanged(() => {
      if (currentDocumentType !== "web") return;
      void window.knowledgeBrowser?.watch.getByUrl(currentUrl).then((watch) => setWatchState(watch ? "watched" : "idle"));
    });
  }, [currentDocumentType, currentUrl]);

  useEffect(() => {
    const indexStatus = artifactsSnapshot?.currentArticleIndex?.status;
    if (collectRequestActiveRef.current && indexStatus !== "ready" && indexStatus !== "failed") {
      setCollectState("collecting");
      return;
    }

    if (artifactsSnapshot?.currentArticleIsIndexing) {
      setCollectState("collecting");
      return;
    }

    setCollectState(indexStatus === "ready" ? "collected" : indexStatus === "failed" ? "error" : "idle");
    setCollectedArticleId(indexStatus === "ready" ? artifactsSnapshot?.currentArticle?.id || "" : "");
  }, [artifactsSnapshot?.currentArticle?.id, artifactsSnapshot?.currentArticleIndex?.status, artifactsSnapshot?.currentArticleIsIndexing]);

  useEffect(() => {
    return window.knowledgeBrowser?.selection?.onAction((payload) => {
      setAiPanelOpen(true);
      selectPanelTab(payload.action === "excerpt" ? "excerpts" : "assistant");

      if (payload.action === "ask" && payload.draft) {
        const annotation: AssistantAnnotation = {
          id: `annotation-${payload.createdAt}-${Math.random().toString(36).slice(2, 7)}`,
          text: payload.text,
          markdown: payload.markdown || payload.text,
          comment: payload.input || "",
          url: payload.url,
          title: payload.title,
          selector: payload.selector,
          createdAt: payload.createdAt
        };
        setAssistantAnnotations((current) => [...current, annotation]);
        setAnnotationsExpanded(true);
        return;
      }

      setTranslationStatus(payload.error ? "保存失败，请重试" : "已保存摘录");
      onShowNotice(payload.error ? "保存失败，请重试" : "已保存摘录");
      window.setTimeout(() => onShowNotice(""), 1600);
      void refreshArtifacts(payload.url, payload.title);
    });
  }, [onShowNotice]);

  useEffect(() => {
    return window.knowledgeBrowser?.artifacts?.onExcerptFocus?.((excerptId) => {
      setAiPanelOpen(true);
      selectPanelTab("excerpts");
      setFocusedExcerptId(excerptId);
    });
  }, []);

  useEffect(() => {
    if (!focusedExcerptId || !aiPanelOpen || panelTab !== "excerpts") {
      return;
    }

    let clearTimer = 0;
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(`[data-excerpt-id="${CSS.escape(focusedExcerptId)}"]`);
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
        clearTimer = window.setTimeout(() => setFocusedExcerptId(""), 1600);
      });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      if (clearTimer) window.clearTimeout(clearTimer);
    };
  }, [aiPanelOpen, currentExcerpts.length, focusedExcerptId, panelTab]);

  useEffect(() => {
    return window.knowledgeBrowser?.translation?.onPanelEvent?.((event) => {
      if (event.type === "open") {
        if (currentDocumentType !== "pdf") return;
        setAiPanelOpen(true);
        setPanelTab("translation");
        setTranslationPanel({
          source: event.source || "",
          result: "",
          status: "idle"
        });
        return;
      }

      setTranslationPanel((current) => {
        if (event.type === "source") {
          return { ...current, source: event.source || current.source };
        }

        if (event.type === "loading") {
          return { ...current, result: "", status: "loading" };
        }

        if (event.type === "result" || event.type === "error") {
          return {
            ...current,
            result: event.content || "",
            status: event.type
          };
        }

        return current;
      });
    });
  }, [currentDocumentType]);

  useEffect(() => {
    return window.knowledgeBrowser?.assistant?.onEvent((event) => {
      if (event.type === "done" && event.thread) {
        assistantNewConversationRef.current = false;
        setActiveThread(event.thread);
        setAssistantRun(null);
        void refreshArtifacts(event.thread.sourceUrl, event.thread.sourceTitle || "");
        return;
      }

      setAssistantRun((current) => {
        if (!current || current.runId !== event.runId) return current;

        if (event.type === "reasoning-delta") {
          return { ...current, reasoning: current.reasoning + (event.delta || "") };
        }

        if (event.type === "content-delta") {
          return { ...current, content: current.content + (event.delta || "") };
        }

        if (event.type === "content-reset") {
          return { ...current, content: "" };
        }

        if (event.type === "tool-start" && event.tool) {
          return { ...current, tools: [...current.tools, event.tool] };
        }

        if (event.type === "tool-result" && event.tool) {
          return {
            ...current,
            tools: current.tools.map((tool) => tool.id === event.tool?.id ? event.tool : tool)
          };
        }

        if (event.type === "error") {
          return { ...current, status: "error", error: event.error || "Assistant failed." };
        }

        return current;
      });
    });
  }, [currentUrl]);

  useEffect(() => {
    const container = assistantConversationRef.current;
    if (!container || panelTab !== "assistant") return;
    window.requestAnimationFrame(() => container.scrollTo({
      top: container.scrollHeight,
      behavior: assistantRun?.status === "running" ? "auto" : "smooth"
    }));
  }, [assistantRun?.content, assistantRun?.reasoning, assistantRun?.tools.length, activeThread?.updatedAt, panelTab]);

  useEffect(() => {
    return window.knowledgeBrowser?.wordbook?.onSaved((payload) => {
      setTranslationStatus(payload.duplicate ? "已在单词本中" : "已加入单词本");
      onShowNotice(payload.duplicate ? "已在单词本中" : "已加入单词本");
      window.setTimeout(() => onShowNotice(""), 1600);
      void refreshArtifacts(payload.sourceUrl, payload.sourceTitle);
    });
  }, [onShowNotice]);

  useEffect(() => {
    return window.knowledgeBrowser?.artifacts?.onChanged(() => {
      void refreshArtifacts();
    });
  }, [currentUrl]);

  useEffect(() => {
    return () => {
      if (browserHandoffRef.current) {
        return;
      }

      window.knowledgeBrowser?.browser.hide();
      void window.knowledgeBrowser?.browser.setBounds(null);
    };
  }, []);

  useEffect(() => {
    function handleGlobalShortcut(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "l") {
        event.preventDefault();
        addressInputRef.current?.focus();
        addressInputRef.current?.select();
      }
    }

    window.addEventListener("keydown", handleGlobalShortcut);
    return () => window.removeEventListener("keydown", handleGlobalShortcut);
  }, []);

  function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeInputToUrl(addressInput);

    if (!normalized) {
      onShowNotice("Paste a valid URL to navigate.");
      window.setTimeout(() => onShowNotice(""), 2200);
      return;
    }

    setCurrentUrl(normalized);
    setAddressInput(normalized);
    onOpenUrl(normalized);
  }

  async function playCollectSnapshotEffect() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    try {
      const buttonRect = collectButtonRef.current?.getBoundingClientRect();

      if (!buttonRect || !collectEffectMountedRef.current) {
        return;
      }

      const snapshot = await window.knowledgeBrowser?.browser.captureSnapshot({
        left: buttonRect.left,
        top: buttonRect.top,
        width: buttonRect.width,
        height: buttonRect.height
      });

      if (!snapshot || !collectEffectMountedRef.current) {
        return;
      }

      setCollectSnapshotEffect({
        ...snapshot,
        active: false
      });

      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

      if (!collectEffectMountedRef.current) {
        return;
      }

      await window.knowledgeBrowser?.browser.playCollectFlash();
      window.requestAnimationFrame(() => {
        if (!collectEffectMountedRef.current) {
          return;
        }

        setCollectSnapshotEffect((current) => current ? { ...current, active: true } : current);
        collectEffectTimerRef.current = window.setTimeout(() => {
          setCollectSnapshotEffect(null);
          collectEffectTimerRef.current = null;
        }, 1260);
      });
    } catch {
      setCollectSnapshotEffect(null);
    }
  }

  async function collectCurrentArticle() {
    if (collectState === "collecting" || collectRequestActiveRef.current) {
      return;
    }

    void playCollectSnapshotEffect();
    collectRequestActiveRef.current = true;
    setCollectState("collecting");
    onShowNotice("Collecting and indexing article...");

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.collectAndIndexCurrent?.({ url: currentUrl });

      if (!detail) {
        throw new Error("COLLECT_UNAVAILABLE");
      }

      collectRequestActiveRef.current = false;
      void refreshArtifacts(currentUrl, detail.article.title);

      if (detail.index?.status === "ready") {
        setCollectState("collected");
        setCollectedArticleId(detail.article.id);
        onShowNotice("Article collected and indexed.");
      } else {
        setCollectState("error");
        onShowNotice(detail.index?.error?.includes("OPENAI_KEY_MISSING")
          ? "Article collected. Add an OpenAI key in Settings to finish indexing."
          : "Article collected, but indexing did not finish.");
      }
    } catch {
      collectRequestActiveRef.current = false;
      setCollectState("error");
      onShowNotice("Could not collect this article.");
    }

    window.setTimeout(() => onShowNotice(""), 2600);
  }

  function handleCollectButtonClick() {
    if (collectState === "collected") {
      if (collectedArticleId) {
        browserHandoffRef.current = true;
        onOpenCollectedArticle(collectedArticleId, currentUrl);
      } else {
        void refreshArtifacts();
      }
      return;
    }

    void collectCurrentArticle();
  }

  async function stageWatchDialogBackground() {
    const backgroundSnapshot = await window.knowledgeBrowser?.browser.captureBackground();

    if (watchBackgroundReleaseTimerRef.current !== null) {
      window.clearTimeout(watchBackgroundReleaseTimerRef.current);
      watchBackgroundReleaseTimerRef.current = null;
    }

    if (backgroundSnapshot) {
      const decoded = new Image();
      decoded.src = backgroundSnapshot.dataUrl;
      await decoded.decode().catch(() => undefined);
    }

    setWatchBackgroundSnapshot(backgroundSnapshot || null);
    if (backgroundSnapshot) {
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      }));
    }
  }

  async function handleWatchButtonClick() {
    if (watchState === "checking" || watchState === "watched" || currentDocumentType === "pdf") return;
    setWatchState("checking");
    setWatchPreviewError("");
    onShowNotice("Analyzing this source...");

    try {
      const result = await window.knowledgeBrowser?.watch.watchCurrentPage();
      if (!result) throw new Error("WATCH_UNAVAILABLE");
      if (result.status === "preview" || result.status === "agent-consent") {
        await stageWatchDialogBackground();
        setWatchState("idle");
        if (result.status === "preview") {
          setWatchPreview(result.preview);
        } else {
          setWatchAgentConsent(result.consent);
          setWatchAgentConsentError("");
        }
        onShowNotice("");
        return;
      }
      setWatchState("watched");
      onShowNotice("Watching this source.");
    } catch (error) {
      setWatchState("error");
      const message = error instanceof Error ? error.message : "Could not watch this page.";
      onShowNotice(message.includes("OPENAI_KEY_MISSING") ? "Add an OpenAI key in Settings first." : "Could not watch this page.");
    }
    window.setTimeout(() => onShowNotice(""), 2200);
  }

  async function confirmAgentMonitor() {
    if (!watchAgentConsent || watchAgentConsentBusy) return;
    setWatchAgentConsentBusy(true);
    setWatchAgentConsentError("");
    setWatchState("checking");

    try {
      const result = await window.knowledgeBrowser?.watch.watchCurrentPage({ allowAgent: true });
      if (!result) throw new Error("WATCH_UNAVAILABLE");

      if (result.status === "preview") {
        setWatchAgentConsent(null);
        setWatchPreview(result.preview);
        setWatchState("idle");
        return;
      }

      if (result.status === "watched") {
        setWatchAgentConsent(null);
        scheduleWatchBackgroundRelease();
        setWatchState("watched");
        onShowNotice("Watching this source.");
        window.setTimeout(() => onShowNotice(""), 2200);
        return;
      }

      throw new Error("WATCH_AGENT_CONSENT_REPEATED");
    } catch (error) {
      const message = error instanceof Error ? error.message : "WATCH_AGENT_PREPARE_FAILED";
      setWatchAgentConsentError(message.includes("OPENAI_KEY_MISSING")
        ? "Add an OpenAI key in Settings before using an AI monitor."
        : "Could not prepare the AI monitor. Please try again.");
      setWatchState("error");
    } finally {
      setWatchAgentConsentBusy(false);
    }
  }

  async function confirmWatch() {
    if (!watchPreview || watchPreviewBusy) return;
    setWatchPreviewBusy(true);
    setWatchPreviewError("");
    try {
      await window.knowledgeBrowser?.watch.confirm({
        token: watchPreview.token,
        intervalHours: watchIntervalHours
      });
      setWatchPreview(null);
      scheduleWatchBackgroundRelease();
      setWatchState("watched");
      onShowNotice("Watching this source.");
      window.setTimeout(() => onShowNotice(""), 2200);
    } catch (error) {
      const message = error instanceof Error ? error.message : "WATCH_CONFIRM_FAILED";
      setWatchPreviewError(message.includes("WATCH_PREVIEW_EXPIRED")
        ? "This preview expired. Close it and analyze the source again."
        : "Could not subscribe to this source.");
      setWatchState("error");
    } finally {
      setWatchPreviewBusy(false);
    }
  }

  function scheduleWatchBackgroundRelease() {
    if (watchBackgroundReleaseTimerRef.current !== null) {
      window.clearTimeout(watchBackgroundReleaseTimerRef.current);
    }
    watchBackgroundReleaseTimerRef.current = window.setTimeout(() => {
      watchBackgroundReleaseTimerRef.current = null;
      setWatchBackgroundSnapshot(null);
    }, 450);
  }

  function removeAssistantAnnotation(annotationId: string) {
    setAssistantAnnotations((current) => current.filter((annotation) => annotation.id !== annotationId));
  }

  function startNewAssistantConversation() {
    if (assistantRun?.status === "running") return;
    assistantNewConversationRef.current = true;
    setActiveThread(null);
    setAssistantRun(null);
    setAssistantInput("");
    setAssistantAnnotations([]);
    setAnnotationsExpanded(false);
    setAssistantProposalBusyId("");
    setAssistantProposalErrors({});
    window.requestAnimationFrame(() => assistantInputRef.current?.focus());
  }

  async function resolveAssistantEntityProposal(message: AIMessage, decision: "accept" | "decline") {
    const proposal = message.entityProposal;
    if (!activeThread || !proposal || assistantProposalBusyId) return;
    setAssistantProposalBusyId(proposal.id);
    setAssistantProposalErrors((current) => ({ ...current, [proposal.id]: "" }));

    try {
      const result = await window.knowledgeBrowser?.assistant.resolveEntityProposal({
        threadId: activeThread.id,
        messageId: message.id,
        decision
      });
      if (!result) throw new Error("ASSISTANT_ENTITY_DECISION_UNAVAILABLE");
      setActiveThread(result.thread);
      void refreshArtifacts(result.thread.sourceUrl, result.thread.sourceTitle || "");
    } catch {
      setAssistantProposalErrors((current) => ({
        ...current,
        [proposal.id]: decision === "accept" ? "Could not create this entity." : "Could not dismiss this suggestion."
      }));
    } finally {
      setAssistantProposalBusyId("");
    }
  }

  async function updateExcerptColor(excerptId: string, highlightColor: HighlightColor) {
    setArtifactsSnapshot((current) => current ? {
      ...current,
      excerpts: current.excerpts.map((item) => item.id === excerptId ? { ...item, highlightColor } : item),
      currentArticleArtifacts: {
        ...current.currentArticleArtifacts,
        excerpts: current.currentArticleArtifacts.excerpts.map((item) => item.id === excerptId ? { ...item, highlightColor } : item)
      }
    } : current);

    try {
      await window.knowledgeBrowser?.artifacts?.updateExcerptColor?.(excerptId, highlightColor);
    } catch {
      void refreshArtifacts();
      onShowNotice("Could not update highlight color.");
      window.setTimeout(() => onShowNotice(""), 1800);
    }
  }

  async function sendAssistantMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const question = assistantInput.trim() || (assistantAnnotations.length > 0 ? "请结合这些标注解释相关内容。" : "");

    if (!question || assistantRun?.status === "running") return;
    const runId = `assistant_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const annotations = assistantAnnotations.slice();
    setAssistantRun({
      runId,
      question,
      annotations,
      reasoning: "",
      tools: [],
      content: "",
      status: "running"
    });
    setAssistantInput("");
    setAssistantAnnotations([]);
    setAnnotationsExpanded(false);

    try {
      const currentArticleId = artifactsSnapshot?.currentArticle?.id || "";
      const activeThreadMatchesArticle = Boolean(activeThread && (
        (currentArticleId && activeThread.articleId === currentArticleId)
        || restoreOriginalPageUrl(activeThread.sourceUrl) === restoreOriginalPageUrl(currentUrl)
      ));
      await window.knowledgeBrowser?.assistant.send({
        runId,
        threadId: activeThreadMatchesArticle ? activeThread?.id : undefined,
        url: currentUrl,
        title: currentTitle || activeThread?.sourceTitle || "",
        question,
        annotations
      });
    } catch (error) {
      setAssistantRun((current) => current?.runId === runId ? {
        ...current,
        status: "error",
        error: error instanceof Error ? error.message : "Assistant failed."
      } : current);
    }
  }

  return (
    <section className={revealToolbar ? "browser-page browser-page--toolbar-reveal" : "browser-page"} aria-label="Browser">
      <header className="browser-toolbar">
        <div className="traffic-spacer" aria-hidden="true" />

        <nav className="browser-toolbar__cluster" aria-label="Navigation">
          <button className="icon-button" type="button" aria-label="Home" title="Home" onClick={onHome}>
            <Home size={18} strokeWidth={1.9} />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label="Back"
            title="Back"
            disabled={!canGoBack}
            onClick={() => window.knowledgeBrowser?.browser.goBack()}
          >
            <ArrowLeft size={19} strokeWidth={1.9} />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label="Forward"
            title="Forward"
            disabled={!canGoForward}
            onClick={() => window.knowledgeBrowser?.browser.goForward()}
          >
            <ArrowRight size={19} strokeWidth={1.9} />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label={isLoading ? "Stop" : "Refresh"}
            title={isLoading ? "Stop" : "Refresh"}
            onClick={() => (isLoading ? window.knowledgeBrowser?.browser.stop() : window.knowledgeBrowser?.browser.reload())}
          >
            {isLoading ? <StopCircle size={18} strokeWidth={1.9} /> : <RefreshCw size={18} strokeWidth={1.9} />}
          </button>
        </nav>

        <form className="address-form" onSubmit={submitAddress}>
          <input
            ref={addressInputRef}
            className="address-form__input"
            value={addressInput}
            spellCheck={false}
            onChange={(event) => setAddressInput(event.target.value)}
          />
        </form>

        <div className="browser-toolbar__cluster browser-toolbar__cluster--right">
          <button
            ref={collectButtonRef}
            className="text-button text-button--collect"
            type="button"
            data-state={collectState}
            data-capture-active={collectSnapshotEffect?.active ? "true" : "false"}
            disabled={collectState === "collecting"}
            aria-label={collectState === "collecting" ? "Collecting article" : collectState === "collected" ? "Open collected article" : "Collect article"}
            title={collectState === "collecting" ? "Collecting and indexing" : collectState === "collected" ? "Open in Collection" : "Collect and index article"}
            onClick={handleCollectButtonClick}
          >
            {collectState === "collecting" ? (
              <span className="collecting-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            ) : <Library size={17} strokeWidth={1.9} />}
            {collectState === "collecting" ? "Collecting" : collectState === "collected" ? "Collected" : "Collect"}
            {collectState === "collected" ? (
              <span className="collected-arrow" aria-hidden="true">
                <ChevronRight size={14} strokeWidth={2} />
              </span>
            ) : null}
          </button>
          {currentDocumentType === "web" ? (
            <button
              className="text-button text-button--watch"
              type="button"
              data-state={watchState}
              disabled={watchState === "checking"}
              aria-label={watchState === "watched" ? "Watching this source" : "Watch this source"}
              title={watchState === "watched" ? "Watching" : "Watch for updates"}
              onClick={() => void handleWatchButtonClick()}
            >
              {watchState === "watched" ? <Check size={17} strokeWidth={2} /> : <BellPlus size={17} strokeWidth={1.9} />}
              {watchState === "checking" ? "Checking" : watchState === "watched" ? "Watching" : "Watch"}
            </button>
          ) : null}
          <button
            className="text-button"
            type="button"
            aria-label={aiPanelOpen ? "Close Tools panel" : "Open Tools panel"}
            title={aiPanelOpen ? "Close Tools panel" : "Open Tools panel"}
            onClick={() => setAiPanelOpen((open) => !open)}
          >
            {aiPanelOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
            Tools
          </button>
        </div>
      </header>

      {collectSnapshotEffect ? createPortal(
        <div
          className={collectSnapshotEffect.active ? "collect-snapshot-effect collect-snapshot-effect--active" : "collect-snapshot-effect"}
          aria-hidden="true"
        >
          <div className="collect-snapshot-effect__flash" />
          <div
            className="collect-snapshot-effect__image"
            style={{
              left: collectSnapshotEffect.bounds.x,
              top: collectSnapshotEffect.bounds.y,
              width: collectSnapshotEffect.bounds.width,
              height: collectSnapshotEffect.bounds.height,
              "--collect-end-x": `${collectSnapshotEffect.endX}px`,
              "--collect-end-y": `${collectSnapshotEffect.endY}px`,
              "--collect-mid-x": `${collectSnapshotEffect.midX}px`,
              "--collect-mid-y": `${collectSnapshotEffect.midY}px`,
              "--collect-end-scale": collectSnapshotEffect.endScale
            } as CSSProperties}
          >
            <img src={collectSnapshotEffect.dataUrl} alt="" draggable={false} />
          </div>
        </div>,
        document.body
      ) : null}

      {watchBackgroundSnapshot && !watchPreview && !watchAgentConsent ? createPortal(
        <WatchDialogBackground snapshot={watchBackgroundSnapshot} staging />,
        document.body
      ) : null}

      <div className="browser-notice" role="status" aria-live="polite">
        {notice}
      </div>

      <DialogPresence value={watchAgentConsent ? {
        kind: "agent-consent" as const,
        consent: watchAgentConsent,
        backgroundSnapshot: watchBackgroundSnapshot,
        busy: watchAgentConsentBusy,
        error: watchAgentConsentError
      } : watchPreview ? {
        kind: "preview" as const,
        preview: watchPreview,
        backgroundSnapshot: watchBackgroundSnapshot,
        intervalHours: watchIntervalHours,
        busy: watchPreviewBusy,
        error: watchPreviewError
      } : null}>
        {(dialog) => dialog.kind === "agent-consent" ? (
          <WatchAgentConsentDialog
            consent={dialog.consent}
            backgroundSnapshot={dialog.backgroundSnapshot}
            busy={dialog.busy}
            error={dialog.error}
            onCancel={() => {
              if (watchAgentConsentBusy) return;
              setWatchAgentConsent(null);
              scheduleWatchBackgroundRelease();
              setWatchAgentConsentError("");
              setWatchState("idle");
            }}
            onConfirm={() => void confirmAgentMonitor()}
          />
        ) : (
          <WatchPreviewDialog
            preview={dialog.preview}
            backgroundSnapshot={dialog.backgroundSnapshot}
            intervalHours={dialog.intervalHours}
            busy={dialog.busy}
            error={dialog.error}
            onIntervalChange={setWatchIntervalHours}
            onCancel={() => {
              if (watchPreviewBusy) return;
              setWatchPreview(null);
              scheduleWatchBackgroundRelease();
              setWatchPreviewError("");
              setWatchState("idle");
            }}
            onConfirm={() => void confirmWatch()}
          />
        )}
      </DialogPresence>

      <div className="browser-workspace" data-panel-open={aiPanelOpen}>
        <aside className="ai-panel" aria-label="Tools" aria-hidden={!aiPanelOpen}>
          <div className={panelTab === "translation"
            ? "ai-panel__body ai-panel__body--translation"
            : panelTab === "assistant"
              ? "ai-panel__body ai-panel__body--assistant"
              : "ai-panel__body"}>
            <div className="panel-tabs">
              <div className="panel-tabs__list" role="tablist" aria-label="Reading tools">
                <button className={panelTab === "assistant" ? "panel-tab panel-tab--active" : "panel-tab"} type="button" onClick={() => selectPanelTab("assistant")}>
                  Assistant
                </button>
                {currentDocumentType === "pdf" ? (
                  <button className={panelTab === "translation" ? "panel-tab panel-tab--active" : "panel-tab"} type="button" onClick={() => setPanelTab("translation")}>
                    Translation
                  </button>
                ) : null}
                <button className={panelTab === "excerpts" ? "panel-tab panel-tab--active" : "panel-tab"} type="button" onClick={() => selectPanelTab("excerpts")}>
                  Excerpts
                </button>
              </div>
              {panelTab === "assistant" ? (
                <button
                  className="assistant-new-conversation"
                  type="button"
                  aria-label="New conversation"
                  title="New conversation"
                  disabled={assistantRun?.status === "running" || (!activeThread && !assistantRun && !assistantInput && assistantAnnotations.length === 0)}
                  onClick={startNewAssistantConversation}
                >
                  <Plus size={14} strokeWidth={2} />
                  New chat
                </button>
              ) : null}
            </div>

            {panelTab === "assistant" ? (
              <section className="assistant-workspace" aria-label="Reading assistant">
                <div ref={assistantConversationRef} className="assistant-conversation" aria-live="polite">
                  {!activeThread && !assistantRun ? (
                    <div className="assistant-empty">
                      <span className="assistant-empty__mark" aria-hidden="true">⛰️</span>
                      <strong>Ask about this page</strong>
                      <p>Select text to attach an annotation, or ask about anything in the article.</p>
                    </div>
                  ) : null}

                  {activeThread?.messages.map((message) => message.role === "user" ? (
                    <article className="assistant-turn assistant-turn--user" key={message.id}>
                      {message.annotations?.length ? (
                        <details className="assistant-turn__annotations">
                          <summary><MessageSquareText size={14} />{message.annotations.length} annotation{message.annotations.length === 1 ? "" : "s"}</summary>
                          {message.annotations.map((annotation) => (
                            <div key={annotation.id}>
                              <p>{annotation.text}</p>
                              {annotation.comment ? <small>{annotation.comment}</small> : null}
                            </div>
                          ))}
                        </details>
                      ) : null}
                      <p>{message.content}</p>
                    </article>
                  ) : (
                    <article className="assistant-turn assistant-turn--assistant" key={message.id}>
                      <AssistantActivityView reasoning={message.activity?.reasoning} tools={message.activity?.tools} />
                      <Streamdown
                        className="assistant-markdown"
                        controls={false}
                        mode="static"
                        plugins={assistantStreamdownPlugins}
                      >
                        {message.content}
                      </Streamdown>
                      {message.entityProposal ? (
                        <AssistantEntityProposalCard
                          proposal={message.entityProposal}
                          busy={assistantProposalBusyId === message.entityProposal.id}
                          error={assistantProposalErrors[message.entityProposal.id] || ""}
                          onDecision={(decision) => void resolveAssistantEntityProposal(message, decision)}
                        />
                      ) : null}
                    </article>
                  ))}

                  {assistantRun ? (
                    <>
                      <article className="assistant-turn assistant-turn--user">
                        {assistantRun.annotations.length ? (
                          <details className="assistant-turn__annotations">
                            <summary><MessageSquareText size={14} />{assistantRun.annotations.length} annotation{assistantRun.annotations.length === 1 ? "" : "s"}</summary>
                            {assistantRun.annotations.map((annotation) => (
                              <div key={annotation.id}>
                                <p>{annotation.text}</p>
                                {annotation.comment ? <small>{annotation.comment}</small> : null}
                              </div>
                            ))}
                          </details>
                        ) : null}
                        <p>{assistantRun.question}</p>
                      </article>
                      <article className="assistant-turn assistant-turn--assistant">
                        <AssistantActivityView
                          reasoning={assistantRun.reasoning}
                          tools={assistantRun.tools}
                          running={assistantRun.status === "running" && !visibleAssistantRunContent}
                        />
                        {visibleAssistantRunContent ? (
                          <Streamdown
                            animated={{
                              animation: "slideUp",
                              duration: 220,
                              easing: "cubic-bezier(0.16, 1, 0.3, 1)",
                              sep: "word",
                              stagger: 5
                            }}
                            caret="circle"
                            className="assistant-markdown assistant-markdown--streaming"
                            controls={false}
                            isAnimating={assistantRun.status === "running"}
                            mode={assistantRun.status === "running" ? "streaming" : "static"}
                            plugins={assistantStreamdownPlugins}
                          >
                            {visibleAssistantRunContent}
                          </Streamdown>
                        ) : null}
                        {assistantRun.error ? <p className="assistant-run-error">{assistantRun.error}</p> : null}
                      </article>
                    </>
                  ) : null}
                </div>

                <form className="assistant-composer" onSubmit={sendAssistantMessage}>
                  {assistantAnnotations.length > 0 ? (
                    <div className="assistant-composer__annotations">
                      <button className="assistant-annotation-count" type="button" onClick={() => setAnnotationsExpanded((expanded) => !expanded)}>
                        <MessageSquareText size={16} strokeWidth={1.8} />
                        <span>{assistantAnnotations.length} annotation{assistantAnnotations.length === 1 ? "" : "s"}</span>
                        <ChevronDown size={14} className={annotationsExpanded ? "assistant-annotation-chevron assistant-annotation-chevron--open" : "assistant-annotation-chevron"} />
                      </button>
                      {annotationsExpanded ? (
                        <div className="assistant-annotation-list">
                          {assistantAnnotations.map((annotation) => (
                            <article key={annotation.id}>
                              <button type="button" aria-label="Remove annotation" title="Remove annotation" onClick={() => removeAssistantAnnotation(annotation.id)}>
                                <X size={14} />
                              </button>
                              <p>{annotation.text}</p>
                              {annotation.comment ? <small>{annotation.comment}</small> : null}
                            </article>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="assistant-composer__input">
                    <textarea
                      ref={assistantInputRef}
                      value={assistantInput}
                      rows={1}
                      placeholder="Ask about this article"
                      onChange={(event) => setAssistantInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />
                    <button
                      type="submit"
                      aria-label="Send"
                      title="Send"
                      disabled={assistantRun?.status === "running" || (!assistantInput.trim() && assistantAnnotations.length === 0)}
                    >
                      <ArrowUp size={18} strokeWidth={2.2} />
                    </button>
                  </div>
                </form>
              </section>
            ) : null}

            {panelTab === "translation" ? (
              <section className="tools-translation" data-state={translationPanel.status} aria-label="Translation">
                <div className="tools-translation__source">
                  <p>{translationPanel.source || "在 PDF 中划选文字，然后点击翻译。"}</p>
                </div>
                <div className="tools-translation__result" aria-live="polite">
                  {translationPanel.status === "loading" ? (
                    <div className="tools-translation__loading" aria-label="Translating">
                      <i />
                      <i />
                      <i />
                    </div>
                  ) : null}
                  {translationPanel.result ? <p>{translationPanel.result}</p> : null}
                </div>
              </section>
            ) : null}

            {panelTab === "excerpts" ? (
              <section className="selection-feed" aria-label="Current article excerpts">
                {currentExcerpts.length > 0 ? currentExcerpts.map((item) => (
                  <article
                    className={focusedExcerptId === item.id ? "selection-card selection-card--excerpt selection-card--focused" : "selection-card selection-card--excerpt"}
                    data-excerpt-id={item.id}
                    data-highlight-color={item.highlightColor || "yellow"}
                    key={item.id}
                  >
                    <Quote className="selection-card__quote-icon" size={15} strokeWidth={2} aria-hidden="true" />
                    <p className="selection-card__text">{item.selectedText}</p>
                    {item.note ? <p className="selection-card__input selection-card__input--note">{item.note}</p> : null}
                    <div className="selection-card__footer">
                      <HighlightColorSwatches value={item.highlightColor || "yellow"} onChange={(color) => void updateExcerptColor(item.id, color)} />
                      <div className="selection-card__source">{formatTimestamp(item.createdAt)}</div>
                    </div>
                  </article>
                )) : (
                  <div className="panel-empty">No excerpts yet. Select a sentence and save your thoughts.</div>
                )}
              </section>
            ) : null}

            {panelTab === "excerpts" ? (
              <div className="translation-status" role="status" aria-live="polite">
                {translationStatus}
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  );
}

export default App;
