import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Compass,
  Globe2,
  Home,
  ImageOff,
  Library,
  PanelRightClose,
  PanelRightOpen,
  Quote,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  ShieldPlus,
  StopCircle,
  Upload,
  Wallpaper
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, KeyboardEvent } from "react";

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
  inputRef: React.RefObject<HTMLInputElement | null>;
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

function CollectionPage({ onOpenUrl }: CollectionPageProps) {
  const [activeTab, setActiveTab] = useState<CollectionTab>("articles");
  const [snapshot, setSnapshot] = useState<ArtifactsSnapshot | null>(null);

  async function refreshCollection() {
    const nextSnapshot = await window.knowledgeBrowser?.artifacts?.getSnapshot();

    if (nextSnapshot) {
      setSnapshot(nextSnapshot);
    }
  }

  useEffect(() => {
    void refreshCollection();
  }, []);

  useEffect(() => {
    return window.knowledgeBrowser?.artifacts?.onChanged(() => {
      void refreshCollection();
    });
  }, []);

  const articles = snapshot?.articles ?? [];
  const excerpts = snapshot?.excerpts ?? [];
  const words = snapshot?.words ?? [];
  const aiThreads = snapshot?.aiThreads ?? [];

  return (
    <section className="collection-page" aria-label="Collection">
      <div className="collection-shell">
        <header className="collection-header">
          <h1>Collection</h1>
          <div className="collection-tabs" role="tablist" aria-label="Collection sections">
            <button className={activeTab === "articles" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => setActiveTab("articles")}>
              Articles
            </button>
            <button className={activeTab === "excerpts" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => setActiveTab("excerpts")}>
              Excerpts
            </button>
            <button className={activeTab === "words" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => setActiveTab("words")}>
              Words
            </button>
            <button className={activeTab === "aiChats" ? "collection-tab collection-tab--active" : "collection-tab"} type="button" onClick={() => setActiveTab("aiChats")}>
              AI Chats
            </button>
          </div>
        </header>

        <div className="collection-list">
          {activeTab === "articles" ? (
            articles.length > 0 ? articles.map((article) => (
              <button className="artifact-row artifact-row--article artifact-row--button" key={article.id} type="button" onClick={() => onOpenUrl(article.url)}>
                <div className="artifact-thumb" data-has-image={article.imageLocalUrl ? "true" : "false"} aria-hidden="true">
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
      </div>
    </section>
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
  const [artifactsSnapshot, setArtifactsSnapshot] = useState<ArtifactsSnapshot | null>(null);
  const [activeThread, setActiveThread] = useState<AIThread | null>(null);
  const translationBusyRef = useRef(false);

  const host = useMemo(() => {
    try {
      return new URL(currentUrl).host;
    } catch {
      return "Reading";
    }
  }, [currentUrl]);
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
    setIsLoading(true);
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
  }, [currentUrl]);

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
          <span className="address-form__host">{host}</span>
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
