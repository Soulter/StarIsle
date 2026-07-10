import {
  BlockNoteSchema,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  defaultStyleSpecs
} from "@blocknote/core";
import { BlockNoteView } from "@blocknote/mantine";
import { createReactBlockSpec, createReactInlineContentSpec, useCreateBlockNote } from "@blocknote/react";
import {
  AlarmClock,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Compass,
  FileText,
  Globe2,
  Home,
  ImageOff,
  Images,
  Library,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  ShieldPlus,
  Sparkles,
  StopCircle,
  Trash2,
  Upload,
  Wallpaper,
  X
} from "lucide-react";
import katex from "katex";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent as ReactClipboardEvent, FormEvent, KeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";

import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import "katex/dist/katex.min.css";
import { normalizeInputToUrl } from "./lib/url";

type ReadRoute = { name: "home" } | { name: "browser"; url: string };
type AppRoute = ReadRoute | { name: "collection" } | { name: "explore" } | { name: "settings" };
type CollectionTab = "articles" | "excerpts" | "words" | "aiChats";
type PanelTab = "assistant" | "excerpts" | "history";
type WallpaperMode = "plain" | "bing-daily" | "custom" | "gradient";
type WallpaperSource = "bing-daily" | "local";

type RecentItem = {
  url: string;
  host: string;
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

const wallpaperMode: WallpaperMode = "bing-daily";
const defaultOpenAIBase = "https://api.openai.com/v1";
const defaultOpenAIModel = "gpt-5.4-mini";
const defaultTargetLanguage = "Simplified Chinese";
const openAIModelKey = "starisle:openai-model";
const translationSettingsKey = "starisle:translation-settings";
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

function createTemporaryThread(payload: SelectionAction, answer: string): AIThread {
  const question = payload.input || "解释这段内容";

  return {
    id: `pending-${payload.createdAt}`,
    articleId: "",
    selectedText: payload.text,
    sourceUrl: payload.url,
    sourceTitle: payload.title,
    title: question,
    messages: [
      {
        id: `pending-user-${payload.createdAt}`,
        role: "user",
        content: question,
        createdAt: payload.createdAt
      },
      {
        id: `pending-assistant-${payload.createdAt}`,
        role: "assistant",
        content: answer,
        createdAt: Date.now()
      }
    ],
    saved: false,
    createdAt: payload.createdAt,
    updatedAt: Date.now()
  };
}

function App() {
  const [route, setRoute] = useState<AppRoute>({ name: "home" });
  const [lastReadRoute, setLastReadRoute] = useState<ReadRoute>({ name: "home" });
  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const [notice, setNotice] = useState("");
  const [wallpaperSettings, setWallpaperSettings] = useState(getInitialHomeWallpaperSettings);
  const [translationSettings, setTranslationSettings] = useState(getInitialTranslationSettings);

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
    if (route.name !== "browser") {
      window.knowledgeBrowser?.browser.hide();
    }
  }, [route.name]);

  function openUrl(rawInput: string) {
    const nextUrl = normalizeInputToUrl(rawInput);

    if (!nextUrl) {
      setNotice("AI features coming soon. Paste a URL to open it now.");
      window.setTimeout(() => setNotice(""), 2600);
      return;
    }

    const host = new URL(nextUrl).host;
    setRecentItems((items) => {
      const withoutDuplicate = items.filter((item) => item.url !== nextUrl);
      return [{ url: nextUrl, host }, ...withoutDuplicate].slice(0, 3);
    });
    setNotice("");
    setLastReadRoute({ name: "browser", url: nextUrl });
    setRoute({ name: "browser", url: nextUrl });
  }

  function goHome() {
    setLastReadRoute({ name: "home" });
    setRoute({ name: "home" });
  }

  return (
    <main className={`app app--${wallpaperMode} app--${route.name}`}>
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
          translationSettings={translationSettings}
          onHome={goHome}
          onOpenUrl={openUrl}
          onCurrentUrlChange={(url) => setLastReadRoute({ name: "browser", url })}
          onShowNotice={setNotice}
          notice={notice}
        />
      ) : route.name === "collection" ? (
        <CollectionPage onOpenUrl={openUrl} />
      ) : route.name === "explore" ? (
        <ExplorePage />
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

function HomePage({ notice, recentItems, wallpaperSettings, onOpenUrl, onWallpaperSettingsChange }: HomePageProps) {
  const [inputValue, setInputValue] = useState("");
  const [wallpaper, setWallpaper] = useState<HomeWallpaper | null>(null);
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
        {!wallpaperUrl ? <h1 className="welcome">What are we reading?</h1> : null}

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
          <div className="recent-strip" aria-label="Recent">
            {recentItems.map((item) => (
              <button
                className="recent-link"
                key={item.url}
                type="button"
                onClick={() => onOpenUrl(item.url)}
                title={item.url}
              >
                {item.host}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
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
};

type ArticleIndexEditPatch = {
  contentNodes?: ArticleContentNode[];
  entities?: ArticleEntity[];
};

function CollectionPage({ onOpenUrl }: CollectionPageProps) {
  const [activeTab, setActiveTab] = useState<CollectionTab>("articles");
  const [snapshot, setSnapshot] = useState<ArtifactsSnapshot | null>(null);
  const [selectedArticleId, setSelectedArticleId] = useState("");
  const [articleDetail, setArticleDetail] = useState<ArticleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [indexGeneratingArticleId, setIndexGeneratingArticleId] = useState("");
  const [detailError, setDetailError] = useState("");
  const [sourcePreviewOpen, setSourcePreviewOpen] = useState(false);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState("");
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
  const coverRequestIdRef = useRef(0);
  const browserPaneRef = useRef<HTMLDivElement>(null);
  const previewWasOpenRef = useRef(false);
  const previewCloseTimerRef = useRef<number | null>(null);

  function syncCollectionBrowserBounds() {
    const pane = browserPaneRef.current;

    if (!pane) {
      return;
    }

    const bounds = pane.getBoundingClientRect();

    void window.knowledgeBrowser?.browser.setBounds({
      x: Math.round(bounds.left + 1),
      y: Math.round(bounds.top),
      width: Math.max(0, Math.round(bounds.width - 1)),
      height: Math.max(0, Math.round(bounds.height))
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

  function openArticleDetail(article: Article) {
    setActiveTab("articles");
    setSelectedArticleId(article.id);
    void loadArticleDetail(article.id);
  }

  function openArticleSourcePreview(url: string) {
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

  function closeArticleDetail() {
    closeArticleSourcePreview();
    setSelectedArticleId("");
    setArticleDetail(null);
    setDetailError("");
  }

  function selectCollectionTab(tab: CollectionTab) {
    setActiveTab(tab);

    if (tab !== "articles") {
      closeArticleSourcePreview();
      setSelectedArticleId("");
      setArticleDetail(null);
      setDetailError("");
    }
  }

  async function generateArticleOverview() {
    const articleId = selectedArticleId;

    if (!articleId) {
      return;
    }

    setIndexGeneratingArticleId(articleId);
    setDetailError("");

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.generateArticleIndex?.(articleId);
      setArticleDetail((current) => current?.article.id === articleId ? detail || null : current);
      void refreshCollection();
    } catch {
      setDetailError("Could not generate article overview.");
    } finally {
      setIndexGeneratingArticleId((current) => current === articleId ? "" : current);
    }
  }

  async function saveArticleIndexEdits(patch: ArticleIndexEditPatch) {
    const articleId = selectedArticleId;

    if (!articleId) {
      return;
    }

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.updateIndex?.(articleId, patch);

      if (!detail) {
        throw new Error("INDEX_UPDATE_UNAVAILABLE");
      }

      setArticleDetail((current) => current?.article.id === articleId ? detail : current);
      setDetailError("");
    } catch {
      setDetailError("Could not save article changes.");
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
      }

      setDeleteDialogArticle(null);
      await refreshCollection();
    } catch {
      setDeleteError("Could not delete this article.");
    } finally {
      setArticleDeleting(false);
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
      syncCollectionBrowserBounds();
      void window.knowledgeBrowser?.browser.open(sourcePreviewUrl);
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
    return () => {
      if (previewCloseTimerRef.current !== null) {
        window.clearTimeout(previewCloseTimerRef.current);
      }

      void window.knowledgeBrowser?.browser.hide();
      void window.knowledgeBrowser?.browser.setBounds(null);
    };
  }, []);

  useEffect(() => {
    return window.knowledgeBrowser?.browser.onPreviewClose(closeArticleSourcePreview);
  }, []);

  useEffect(() => {
    return window.knowledgeBrowser?.artifacts?.onChanged((payload) => {
      void refreshCollection();

      if (payload.articleId && payload.articleId === selectedArticleId) {
        void loadArticleDetail(selectedArticleId);
      }
    });
  }, [selectedArticleId]);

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

  const articles = snapshot?.articles ?? [];
  const excerpts = snapshot?.excerpts ?? [];
  const words = snapshot?.words ?? [];
  const aiThreads = snapshot?.aiThreads ?? [];

  return (
    <section className="collection-page" aria-label="Collection" data-source-preview={sourcePreviewOpen ? "true" : "false"}>
      <div className="collection-shell">
        <header className="collection-header">
          <h1>Collection</h1>
          <div className="collection-tabs" role="tablist" aria-label="Collection sections">
            <button className={activeTab === "articles" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("articles")}>
              Articles
            </button>
            <button className={activeTab === "excerpts" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("excerpts")}>
              Excerpts
            </button>
            <button className={activeTab === "words" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("words")}>
              Words
            </button>
            <button className={activeTab === "aiChats" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => selectCollectionTab("aiChats")}>
              AI Chats
            </button>
          </div>
        </header>

        <div
          className="collection-content"
          data-detail-open={Boolean(selectedArticleId) && activeTab === "articles"}
          data-source-preview={sourcePreviewOpen ? "true" : "false"}
        >
          <div className="collection-list">
          <div className="collection-list__content">
          {activeTab === "articles" ? (
            articles.length > 0 ? articles.map((article) => (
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
                  </div>
                </div>
                <div className="artifact-row__side">
                  <span>{article.counts?.excerpts ?? 0} excerpts · {article.counts?.words ?? 0} words · {article.counts?.aiThreads ?? 0} AI chats</span>
                  <span>Last opened {formatTimestamp(article.lastOpenedAt)}</span>
                </div>
              </button>
            )) : (
              <EmptyCollectionState title="No articles yet." body="Open a page from Read to start collecting." />
            )
          ) : null}

          {activeTab === "excerpts" ? (
            excerpts.length > 0 ? excerpts.map((item) => (
              <button className="artifact-row artifact-row--excerpt artifact-row--button" key={item.id} type="button" onClick={() => onOpenUrl(item.sourceUrl)}>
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
              <EmptyCollectionState title="No excerpts yet." body="Select text while reading and save your thoughts." />
            )
          ) : null}

          {activeTab === "words" ? (
            words.length > 0 ? words.map((item) => (
              <button className="artifact-row artifact-row--button" key={item.id} type="button" onClick={() => onOpenUrl(item.sourceUrl)}>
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
              <EmptyCollectionState title="No words yet." body="Select a word while reading and add it to your wordbook." />
            )
          ) : null}

          {activeTab === "aiChats" ? (
            aiThreads.length > 0 ? aiThreads.map((item) => (
              <button className="artifact-row artifact-row--button" key={item.id} type="button" onClick={() => onOpenUrl(item.sourceUrl)}>
                <div className="artifact-row__main">
                  <div className="artifact-title">Question: {item.title || item.messages.find((message) => message.role === "user")?.content}</div>
                  <div className="artifact-quote">Based on: {clipText(item.selectedText || "", 260)}</div>
                  <div className="artifact-meta">Source: {item.article?.title || item.sourceTitle || item.sourceUrl}</div>
                </div>
                <div className="artifact-row__side">
                  <span>{formatTimestamp(item.updatedAt)}</span>
                </div>
              </button>
            )) : (
              <EmptyCollectionState title="No AI chats yet." body="Select text while reading and ask AI." />
            )
          ) : null}
          </div>
          {sourcePreviewOpen ? (
            <button
              className="collection-list-expander"
              type="button"
              aria-label="Show article list"
              title="Show article list"
              onClick={closeArticleSourcePreview}
            >
              <PanelLeftOpen size={18} strokeWidth={1.8} />
            </button>
          ) : null}
          </div>

          <ArticleDetailPanel
            detail={articleDetail}
            loading={detailLoading}
            generating={indexGeneratingArticleId === selectedArticleId}
            error={detailError}
            open={Boolean(selectedArticleId) && activeTab === "articles"}
            onClose={closeArticleDetail}
            onGenerate={generateArticleOverview}
            onUpdateIndex={saveArticleIndexEdits}
            onOpenSourcePreview={openArticleSourcePreview}
          />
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

      {coverDialogArticle ? (
        <ArticleCoverDialog
          article={coverDialogArticle}
          candidates={coverCandidates}
          selectedId={selectedCoverId}
          loading={coverLoading}
          saving={coverSaving}
          error={coverError}
          onSelect={setSelectedCoverId}
          onClose={closeCoverDialog}
          onApply={() => void applySelectedCover()}
        />
      ) : null}

      {deleteDialogArticle ? (
        <ArticleDeleteDialog
          article={deleteDialogArticle}
          deleting={articleDeleting}
          error={deleteError}
          onClose={closeDeleteDialog}
          onConfirm={() => void confirmDeleteArticle()}
        />
      ) : null}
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
  return (
    <div
      className="cover-dialog-backdrop"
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
  return createPortal(
    <div
      className="article-delete-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          onClose();
        }
      }}
    >
      <section className="article-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="article-delete-dialog-title" aria-describedby="article-delete-dialog-description">
        <header>
          <div className="article-delete-dialog__icon" aria-hidden="true">
            <Trash2 size={17} strokeWidth={1.9} />
          </div>
          <div>
            <h2 id="article-delete-dialog-title">Delete article?</h2>
            <p>{article.title || article.url}</p>
          </div>
        </header>
        <p id="article-delete-dialog-description" className="article-delete-dialog__message">
          This permanently deletes the source text, index, entities, excerpts, saved words, and AI chats linked to this article.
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

type ArticleDetailPanelProps = {
  detail: ArticleDetail | null;
  loading: boolean;
  generating: boolean;
  error: string;
  open: boolean;
  onClose: () => void;
  onGenerate: () => void;
  onUpdateIndex: (patch: ArticleIndexEditPatch) => Promise<void>;
  onOpenSourcePreview: (url: string) => void;
};

function ArticleDetailPanel({ detail, loading, generating, error, open, onClose, onGenerate, onUpdateIndex, onOpenSourcePreview }: ArticleDetailPanelProps) {
  const article = detail?.article;
  const index = detail?.index;
  const sourceText = detail?.sourceText;
  const isReady = index?.status === "ready";
  const isPending = (generating || detail?.isIndexing === true) && !isReady;
  const hasStalePendingIndex = !isPending && index?.status === "pending";
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [rawSourceText, setRawSourceText] = useState<ArticleSourceText | null>(null);
  const [sourceDialogLoading, setSourceDialogLoading] = useState(false);
  const [sourceDialogError, setSourceDialogError] = useState("");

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
              <span>{article?.siteName || (article ? getHostLabel(article.url) : "Article")}</span>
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
            {isReady && index ? (
              <EntityChips entities={index.entities} onChange={(entities) => onUpdateIndex({ entities })} />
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

            {!isReady && !isPending ? (
              <div className="article-detail__empty article-detail__empty--overview">
                <strong>No article overview yet.</strong>
                <span>Generate an overview to turn this article into a reusable knowledge object.</span>
              </div>
            ) : null}

            {index?.status === "failed" && index.error ? (
              <div className="article-detail__status article-detail__status--error">
                <strong>Generation failed.</strong>
                <span>{index.error.includes("OPENAI_KEY_MISSING") ? "Save an OpenAI API key in Settings first." : index.error}</span>
              </div>
            ) : null}

            {isReady ? (
              <div className="article-detail__content">
                <section className="article-detail-section article-detail-section--document">
                  <ArticleBlockEditor
                    key={`${article.id}-document`}
                    markdown={normalizeArticleDocumentMarkdown(index.markdown || "")}
                    nodes={index.contentNodes}
                    onCommit={(contentNodes) => onUpdateIndex({ contentNodes })}
                  />
                </section>

                <CollapsibleDetail title="Questions & Answers">
                  <MarkdownView markdown={index.qaMarkdown} />
                </CollapsibleDetail>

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
        ) : (
          <div className="article-detail__empty">Select an article.</div>
        )}
      </div>
      {sourceDialogOpen && article ? (
        <ArticleSourceTextDialog
          article={article}
          sourceText={rawSourceText}
          loading={sourceDialogLoading}
          error={sourceDialogError}
          onClose={() => setSourceDialogOpen(false)}
        />
      ) : null}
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
  return createPortal(
    <div
      className="source-text-dialog-backdrop"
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
  return String(markdown || "")
    .replace(/^##\s*(?:一段话总结|Summary)\s*\n+/i, "")
    .trim();
}

function splitTextWithInlineMath(node: Record<string, unknown>) {
  const text = typeof node.text === "string" ? node.text : "";
  const result: Record<string, unknown>[] = [];
  const pattern = /(^|[^\\])\$([^$\n]+?)\$/g;
  let cursor = 0;
  let match: RegExpExecArray | null = null;

  while ((match = pattern.exec(text))) {
    const prefixLength = match[1].length;
    const mathStart = match.index + prefixLength;
    const textBefore = text.slice(cursor, mathStart);

    if (textBefore) {
      result.push({ ...node, text: textBefore });
    }

    result.push({
      type: "inlineMath",
      props: { latex: match[2].trim() }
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

function addMathNodesToBlock(block: Record<string, any>, displayMath: Map<string, string>): Record<string, any> {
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
      content: content.flatMap((item: Record<string, unknown>) => item?.type === "text" ? splitTextWithInlineMath(item) : [item])
    } : {}),
    children: Array.isArray(block.children)
      ? block.children.map((child: Record<string, any>) => addMathNodesToBlock(child, displayMath))
      : []
  };
}

function parseArticleMarkdownToBlocks(
  editor: { tryParseMarkdownToBlocks: (markdown: string) => Record<string, any>[] },
  markdown: string
) {
  const displayMath = new Map<string, string>();
  const preparedMarkdown = String(markdown || "").replace(/\$\$([\s\S]+?)\$\$/g, (_match, latex: string) => {
    const placeholder = `STARISLE_DISPLAY_MATH_${displayMath.size}`;
    displayMath.set(placeholder, latex.trim());
    return `\n\n${placeholder}\n\n`;
  });

  return editor
    .tryParseMarkdownToBlocks(preparedMarkdown)
    .map((block) => addMathNodesToBlock(block, displayMath));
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
    render: ({ inlineContent }) => (
      <span
        className="article-math article-math--inline"
        dangerouslySetInnerHTML={{ __html: renderArticleMath(inlineContent.props.latex, false) }}
      />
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
    render: ({ block }) => (
      <div
        className="article-math article-math--block"
        dangerouslySetInnerHTML={{ __html: renderArticleMath(block.props.latex, true) }}
      />
    )
  }
);

const articleEditorSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    mathBlock: MathBlock()
  },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    inlineMath: InlineMathContent
  },
  styleSpecs: defaultStyleSpecs
});

type ArticleBlockEditorProps = {
  markdown: string;
  nodes?: ArticleContentNode[];
  onCommit: (nodes: ArticleContentNode[]) => void | Promise<void>;
};

function ArticleBlockEditor({ markdown, nodes, onCommit }: ArticleBlockEditorProps) {
  const editor = useCreateBlockNote({ schema: articleEditorSchema });
  const hydratedRef = useRef(false);
  const lastSavedNodesRef = useRef("");
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    hydratedRef.current = false;
    const storedNodes = Array.isArray(nodes) && nodes.length > 0 ? nodes : null;
    const blocks = storedNodes || parseArticleMarkdownToBlocks(editor, markdown);

    if (blocks.length > 0) {
      editor.replaceBlocks(editor.document, blocks as typeof editor.document);
    }
    lastSavedNodesRef.current = storedNodes ? JSON.stringify(storedNodes) : "";
    const hydrationTimer = window.setTimeout(() => {
      hydratedRef.current = true;

      if (!storedNodes) {
        commitNow();
      }
    });

    return () => {
      window.clearTimeout(hydrationTimer);

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }

      commitNow();
    };
  }, [editor]);

  function commitNow() {
    if (!hydratedRef.current) {
      return;
    }

    const contentNodes = JSON.parse(JSON.stringify(editor.document)) as ArticleContentNode[];
    const serializedNodes = JSON.stringify(contentNodes);

    if (serializedNodes === lastSavedNodesRef.current) {
      return;
    }

    lastSavedNodesRef.current = serializedNodes;
    void onCommit(contentNodes);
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

  return (
    <BlockNoteView
      className="notion-markdown-editor"
      editor={editor}
      theme="light"
      onChange={scheduleSave}
      onBlur={commitNow}
    />
  );
}

function EntityChips({ entities, onChange }: { entities: ArticleEntity[]; onChange: (entities: ArticleEntity[]) => void | Promise<void> }) {
  const [draftEntities, setDraftEntities] = useState(entities);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftEntities(entities);
  }, [entities]);

  function commitEntities(nextEntities: ArticleEntity[]) {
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
    setDraftEntities(nextEntities);

    window.setTimeout(() => {
      containerRef.current?.querySelector<HTMLElement>(`[data-entity-editor="${id}"]`)?.focus();
    });
  }

  return (
    <div ref={containerRef} className="entity-chips">
      {draftEntities.map((entity) => (
        <span className="entity-chip" key={entity.id || entity.name} title={entity.description || entity.type}>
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
      <button className="entity-chip entity-chip--add" type="button" disabled={draftEntities.length >= 24} onClick={addEntity}>
        <Plus size={12} strokeWidth={2.2} />
        Add
      </button>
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
        <article className="detail-artifact" key={item.id}>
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

function EmptyCollectionState({ title, body }: { title: string; body: string }) {
  return (
    <div className="collection-empty">
      <div>{title}</div>
      <p>{body}</p>
    </div>
  );
}

function ExplorePage() {
  return (
    <section className="explore-page" aria-label="Explore">
      <div className="explore-shell">
        <header className="collection-header">
          <h1>Explore</h1>
        </header>
        <EmptyCollectionState title="Explore is empty for now." body="Discovery workflows can live here later." />
      </div>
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
  const [openAIModel, setOpenAIModel] = useState(() => window.localStorage.getItem(openAIModelKey) || defaultOpenAIModel);
  const [settingsStatus, setSettingsStatus] = useState("");
  const [translationStatus, setTranslationStatus] = useState("");
  const [wallpaperStatus, setWallpaperStatus] = useState("");

  useEffect(() => {
    window.knowledgeBrowser?.settings.getOpenAIConfig().then((result) => {
      setHasOpenAIKey(result.hasKey);
      setApiBase(result.apiBase || defaultOpenAIBase);
      setOpenAIModel(result.model || window.localStorage.getItem(openAIModelKey) || defaultOpenAIModel);
      window.localStorage.setItem(openAIModelKey, result.model || defaultOpenAIModel);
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

  async function saveOpenAIKey() {
    if (!apiKeyInput.trim()) {
      return;
    }

    try {
      await window.knowledgeBrowser?.settings.saveOpenAIKey(apiKeyInput);
      setHasOpenAIKey(true);
      setApiKeyInput("");
      setSettingsStatus("OpenAI key saved.");
    } catch {
      setSettingsStatus("Could not save OpenAI key.");
    }
  }

  async function clearOpenAIKey() {
    await window.knowledgeBrowser?.settings.clearOpenAIKey();
    setHasOpenAIKey(false);
    setApiKeyInput("");
    setSettingsStatus("OpenAI key cleared.");
  }

  async function saveOpenAIBase() {
    const nextBase = apiBase.trim() || defaultOpenAIBase;

    try {
      const result = await window.knowledgeBrowser?.settings.saveOpenAIBase(nextBase);
      setApiBase(result?.apiBase || nextBase);
      setSettingsStatus("API base saved.");
    } catch {
      setSettingsStatus("Could not save API base.");
    }
  }

  async function saveOpenAIModel() {
    const nextModel = openAIModel.trim() || defaultOpenAIModel;

    try {
      const result = await window.knowledgeBrowser?.settings.saveOpenAIModel?.(nextModel);
      const savedModel = result?.model || nextModel;

      setOpenAIModel(savedModel);
      window.localStorage.setItem(openAIModelKey, savedModel);
      setSettingsStatus("Model saved.");
    } catch {
      setSettingsStatus("Could not save model.");
    }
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
              <input
                id="settings-openai-model"
                className="panel-input"
                value={openAIModel}
                placeholder={defaultOpenAIModel}
                spellCheck={false}
                onChange={(event) => setOpenAIModel(event.target.value)}
                onBlur={saveOpenAIModel}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
              />
            </div>

            <div className="settings-status" role="status" aria-live="polite">
              {settingsStatus}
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
    </section>
  );
}

function getHostLabel(value: string) {
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}

type BrowserPageProps = {
  initialUrl: string;
  notice: string;
  translationSettings: TranslationSettings;
  onHome: () => void;
  onOpenUrl: (input: string) => void;
  onCurrentUrlChange: (url: string) => void;
  onShowNotice: (message: string) => void;
};

function BrowserPage({ initialUrl, notice, translationSettings, onHome, onOpenUrl, onCurrentUrlChange, onShowNotice }: BrowserPageProps) {
  const addressInputRef = useRef<HTMLInputElement>(null);
  const [currentUrl, setCurrentUrl] = useState(initialUrl);
  const [addressInput, setAddressInput] = useState(initialUrl);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>("assistant");
  const [translationModel, setTranslationModel] = useState(() => window.localStorage.getItem(openAIModelKey) || defaultOpenAIModel);
  const [translationAutoEnabled, setTranslationAutoEnabled] = useState(translationSettings.enabled);
  const [translationStatus, setTranslationStatus] = useState("");
  const [collectState, setCollectState] = useState<"idle" | "collecting" | "collected" | "error">("idle");
  const [artifactsSnapshot, setArtifactsSnapshot] = useState<ArtifactsSnapshot | null>(null);
  const [activeThread, setActiveThread] = useState<AIThread | null>(null);
  const translationBusyRef = useRef(false);

  const currentExcerpts = artifactsSnapshot?.currentArticleArtifacts.excerpts ?? [];
  const currentThreads = artifactsSnapshot?.currentArticleArtifacts.aiThreads ?? [];

  async function refreshArtifacts(url = currentUrl, title = "") {
    const snapshot = await window.knowledgeBrowser?.artifacts?.getSnapshot({
      url,
      title
    });

    if (snapshot) {
      setArtifactsSnapshot(snapshot);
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
        setCurrentUrl(state.url);
        setAddressInput(state.url);
        setArtifactsSnapshot(null);
        onCurrentUrlChange(state.url);
        void refreshArtifacts(state.url);
      }

      setCanGoBack(state.canGoBack);
      setCanGoForward(state.canGoForward);
      setIsLoading(state.isLoading);
    });
  }, []);

  useEffect(() => {
    window.knowledgeBrowser?.browser.setPanelOpen(aiPanelOpen);
  }, [aiPanelOpen]);

  useEffect(() => {
    setActiveThread(null);
    setCollectState("idle");
  }, [currentUrl]);

  useEffect(() => {
    if (artifactsSnapshot?.currentArticleIndex?.status === "ready") {
      setCollectState("collected");
    }
  }, [artifactsSnapshot?.currentArticleIndex?.status]);

  useEffect(() => {
    return window.knowledgeBrowser?.selection?.onAction((payload) => {
      setAiPanelOpen(true);
      setPanelTab(payload.action === "excerpt" ? "excerpts" : "assistant");

      if (payload.pending && payload.action === "ask") {
        setActiveThread(createTemporaryThread(payload, "正在生成回答..."));
        setTranslationStatus("AI 正在回答...");
        return;
      }

      if (payload.error && payload.action === "ask") {
        setActiveThread(createTemporaryThread(payload, "保存失败，请重试"));
      }

      if (payload.thread) {
        setActiveThread(payload.thread);
      }

      setTranslationStatus(payload.error ? "保存失败，请重试" : payload.action === "excerpt" ? "已保存摘录" : "AI 询问已保存");
      onShowNotice(payload.error ? "保存失败，请重试" : payload.action === "excerpt" ? "已保存摘录" : "AI 询问已保存");
      window.setTimeout(() => onShowNotice(""), 1600);
      void refreshArtifacts(payload.url, payload.title);
    });
  }, [onShowNotice]);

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
    window.knowledgeBrowser?.settings.getOpenAIConfig().then((result) => {
      const model = result.model || window.localStorage.getItem(openAIModelKey) || defaultOpenAIModel;

      setTranslationModel(model);
      window.localStorage.setItem(openAIModelKey, model);
    });
  }, []);

  useEffect(() => {
    setTranslationAutoEnabled(translationSettings.enabled);

    if (!translationSettings.enabled) {
      void window.knowledgeBrowser?.translation.clear();
    }
  }, [translationSettings.enabled]);

  useEffect(() => {
    if (translationAutoEnabled && !isLoading) {
      void translateVisibleArea({ silent: true });
    }
  }, [translationAutoEnabled, isLoading, currentUrl, translationSettings.targetLanguage, translationModel]);

  useEffect(() => {
    if (!translationAutoEnabled) {
      return;
    }

    const interval = window.setInterval(() => {
      void translateVisibleArea({ silent: true });
    }, 1100);

    return () => window.clearInterval(interval);
  }, [translationAutoEnabled, translationSettings.targetLanguage, translationModel]);

  useEffect(() => {
    return () => {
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

  async function collectCurrentArticle() {
    if (collectState === "collecting") {
      return;
    }

    setCollectState("collecting");
    onShowNotice("Collecting and indexing article...");

    try {
      const detail = await window.knowledgeBrowser?.artifacts?.collectAndIndexCurrent?.({ url: currentUrl });

      if (!detail) {
        throw new Error("COLLECT_UNAVAILABLE");
      }

      void refreshArtifacts(currentUrl, detail.article.title);

      if (detail.index?.status === "ready") {
        setCollectState("collected");
        onShowNotice("Article collected and indexed.");
      } else {
        setCollectState("error");
        onShowNotice(detail.index?.error?.includes("OPENAI_KEY_MISSING")
          ? "Article collected. Add an OpenAI key in Settings to finish indexing."
          : "Article collected, but indexing did not finish.");
      }
    } catch {
      setCollectState("error");
      onShowNotice("Could not collect this article.");
    }

    window.setTimeout(() => onShowNotice(""), 2600);
  }

  async function translateVisibleArea(options: { silent?: boolean } = {}) {
    if (translationBusyRef.current) {
      return;
    }

    translationBusyRef.current = true;

    if (!options.silent) {
      setTranslationStatus("Translating visible area...");
    }

    try {
      const result = await window.knowledgeBrowser?.translation.translateVisible({
        targetLanguage: translationSettings.targetLanguage,
        model: translationModel
      });

      if (!result || result.collected === 0) {
        if (!options.silent) {
          setTranslationStatus("No visible text found.");
        }
      } else if (!options.silent) {
        setTranslationStatus(`Translated ${result.applied} visible blocks.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setTranslationAutoEnabled(false);
      if (!options.silent) {
        setTranslationStatus(message.includes("OPENAI_KEY_MISSING") ? "Save an OpenAI API key first." : "Translation failed.");
      }
    } finally {
      translationBusyRef.current = false;
    }
  }

  function restoreThread(thread: AIThread) {
    setActiveThread(thread);
    setPanelTab("assistant");
  }

  return (
    <section className="browser-page" aria-label="Browser">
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
            className="text-button text-button--collect"
            type="button"
            data-state={collectState}
            disabled={collectState === "collecting" || collectState === "collected"}
            aria-label={collectState === "collecting" ? "Collecting article" : collectState === "collected" ? "Article collected" : "Collect article"}
            title={collectState === "collecting" ? "Collecting and indexing" : collectState === "collected" ? "Article already collected" : "Collect and index article"}
            onClick={collectCurrentArticle}
          >
            {collectState === "collecting" ? <Sparkles size={17} strokeWidth={1.9} /> : <Library size={17} strokeWidth={1.9} />}
            {collectState === "collecting" ? "Collecting" : collectState === "collected" ? "Collected" : "Collect"}
          </button>
          <button
            className="text-button"
            type="button"
            aria-label="Watch"
            title="Watch"
            onClick={() => {
              onShowNotice("Watch List coming soon.");
              window.setTimeout(() => onShowNotice(""), 2200);
            }}
          >
            <ShieldPlus size={17} strokeWidth={1.9} />
            Watch
          </button>
          <button
            className="text-button"
            type="button"
            aria-label={aiPanelOpen ? "Close AI panel" : "Open AI panel"}
            title={aiPanelOpen ? "Close AI panel" : "Open AI panel"}
            onClick={() => setAiPanelOpen((open) => !open)}
          >
            {aiPanelOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
            AI
          </button>
        </div>
      </header>

      <div className="browser-notice" role="status" aria-live="polite">
        {notice}
      </div>

      <div className="browser-workspace" data-panel-open={aiPanelOpen}>
        <aside className="ai-panel" aria-hidden={!aiPanelOpen}>
          <div className="ai-panel__header">
            <Bot size={18} strokeWidth={1.9} />
            <span>AI Reading Assistant</span>
          </div>
          <div className="ai-panel__body">
            <div className="panel-tabs" role="tablist" aria-label="Reading assistant">
              <button className={panelTab === "assistant" ? "panel-tab panel-tab--active" : "panel-tab"} type="button" onClick={() => setPanelTab("assistant")}>
                Assistant
              </button>
              <button className={panelTab === "excerpts" ? "panel-tab panel-tab--active" : "panel-tab"} type="button" onClick={() => setPanelTab("excerpts")}>
                Excerpts
              </button>
              <button className={panelTab === "history" ? "panel-tab panel-tab--active" : "panel-tab"} type="button" onClick={() => setPanelTab("history")}>
                History
              </button>
            </div>

            {panelTab === "assistant" ? (
              activeThread ? (
                <section className="assistant-thread">
                  <div className="assistant-label">Selected text</div>
                  <p className="assistant-quote">{clipText(activeThread.selectedText || "", 360)}</p>
                  <div className="assistant-label">Question</div>
                  <p className="assistant-question">{activeThread.messages.find((message) => message.role === "user")?.content}</p>
                  <div className="assistant-label">Answer</div>
                  <p className="assistant-answer">{activeThread.messages.find((message) => message.role === "assistant")?.content}</p>
                </section>
              ) : (
                <div className="panel-empty">Select text and ask AI.</div>
              )
            ) : null}

            {panelTab === "excerpts" ? (
              <section className="selection-feed" aria-label="Current article excerpts">
                {currentExcerpts.length > 0 ? currentExcerpts.map((item) => (
                  <article className="selection-card selection-card--excerpt" key={item.id}>
                    <Quote className="selection-card__quote-icon" size={15} strokeWidth={2} aria-hidden="true" />
                    <p className="selection-card__text">{item.selectedText}</p>
                    {item.note ? <p className="selection-card__input selection-card__input--note">{item.note}</p> : null}
                    <div className="selection-card__source">{formatTimestamp(item.createdAt)}</div>
                  </article>
                )) : (
                  <div className="panel-empty">No excerpts yet. Select a sentence and save your thoughts.</div>
                )}
              </section>
            ) : null}

            {panelTab === "history" ? (
              <section className="selection-feed" aria-label="Current article AI chats">
                {currentThreads.length > 0 ? currentThreads.map((item) => (
                  <button className="selection-card selection-card--button" key={item.id} type="button" onClick={() => restoreThread(item)}>
                    <p className="selection-card__input">{item.title || "解释这段内容"}</p>
                    <p className="selection-card__text">Based on: {clipText(item.selectedText || "", 160)}</p>
                    <div className="selection-card__source">{formatTimestamp(item.updatedAt)}</div>
                  </button>
                )) : (
                  <div className="panel-empty">No AI chats yet. Select text and ask AI.</div>
                )}
              </section>
            ) : null}

            <div className="translation-status" role="status" aria-live="polite">
              {translationStatus}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}

export default App;
