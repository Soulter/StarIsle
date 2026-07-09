import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Compass,
  Globe2,
  Home,
  KeyRound,
  Library,
  Languages,
  PanelRightClose,
  PanelRightOpen,
  Quote,
  RefreshCw,
  Search,
  ShieldPlus,
  StopCircle,
  Trash2
} from "lucide-react";
import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { normalizeInputToUrl } from "./lib/url";

type ReadRoute = { name: "home" } | { name: "browser"; url: string };
type AppRoute = ReadRoute | { name: "collection" } | { name: "explore" };
type CollectionTab = "articles" | "excerpts" | "words" | "aiChats";
type PanelTab = "assistant" | "excerpts" | "history";
type WallpaperMode = "plain" | "bing-daily" | "custom" | "gradient";

type RecentItem = {
  url: string;
  host: string;
};

const wallpaperMode: WallpaperMode = "plain";
const defaultOpenAIBase = "https://api.openai.com/v1";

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
    <main className={`app app--${wallpaperMode}`}>
      <AppSidebar
        activeRoute={route.name === "collection" ? "collection" : route.name === "explore" ? "explore" : "read"}
        onGoRead={() => setRoute(lastReadRoute)}
        onGoCollection={() => setRoute({ name: "collection" })}
        onGoExplore={() => setRoute({ name: "explore" })}
      />

      {route.name === "home" ? (
        <HomePage
          notice={notice}
          recentItems={recentItems}
          onOpenUrl={openUrl}
        />
      ) : route.name === "browser" ? (
        <BrowserPage
          initialUrl={route.url}
          onHome={goHome}
          onOpenUrl={openUrl}
          onCurrentUrlChange={(url) => setLastReadRoute({ name: "browser", url })}
          onShowNotice={setNotice}
          notice={notice}
        />
      ) : route.name === "collection" ? (
        <CollectionPage onOpenUrl={openUrl} />
      ) : (
        <ExplorePage />
      )}
    </main>
  );
}

type AppSidebarProps = {
  activeRoute: "read" | "collection" | "explore";
  onGoRead: () => void;
  onGoCollection: () => void;
  onGoExplore: () => void;
};

function AppSidebar({ activeRoute, onGoRead, onGoCollection, onGoExplore }: AppSidebarProps) {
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
    </aside>
  );
}

type HomePageProps = {
  notice: string;
  recentItems: RecentItem[];
  onOpenUrl: (input: string) => void;
};

function HomePage({ notice, recentItems, onOpenUrl }: HomePageProps) {
  const [inputValue, setInputValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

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

  return (
    <section className="home-page" aria-label="New tab">
      <div className="home-page__center">
        <h1 className="welcome">What are we reading?</h1>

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
  onHome: () => void;
  onOpenUrl: (input: string) => void;
  onCurrentUrlChange: (url: string) => void;
  onShowNotice: (message: string) => void;
};

function BrowserPage({ initialUrl, notice, onHome, onOpenUrl, onCurrentUrlChange, onShowNotice }: BrowserPageProps) {
  const addressInputRef = useRef<HTMLInputElement>(null);
  const [currentUrl, setCurrentUrl] = useState(initialUrl);
  const [addressInput, setAddressInput] = useState(initialUrl);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>("assistant");
  const [hasOpenAIKey, setHasOpenAIKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiBase, setApiBase] = useState(defaultOpenAIBase);
  const [targetLanguage, setTargetLanguage] = useState("Simplified Chinese");
  const [translationModel, setTranslationModel] = useState("gpt-5.4-mini");
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationAutoEnabled, setTranslationAutoEnabled] = useState(false);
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
      setHasOpenAIKey(result.hasKey);
      setApiBase(result.apiBase || defaultOpenAIBase);
    });
  }, []);

  useEffect(() => {
    if (!translationAutoEnabled) {
      return;
    }

    const interval = window.setInterval(() => {
      void translateVisibleArea({ silent: true });
    }, 1400);

    return () => window.clearInterval(interval);
  }, [translationAutoEnabled, targetLanguage, translationModel]);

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

  async function saveOpenAIKey() {
    if (!apiKeyInput.trim()) {
      setTranslationStatus("Enter an OpenAI API key.");
      return;
    }

    try {
      await window.knowledgeBrowser?.settings.saveOpenAIKey(apiKeyInput);
      setHasOpenAIKey(true);
      setApiKeyInput("");
      setTranslationStatus("OpenAI key saved.");
    } catch {
      setTranslationStatus("Could not save OpenAI key.");
    }
  }

  async function clearOpenAIKey() {
    setTranslationAutoEnabled(false);
    await window.knowledgeBrowser?.settings.clearOpenAIKey();
    setHasOpenAIKey(false);
    setApiKeyInput("");
    setTranslationStatus("OpenAI key cleared.");
  }

  async function saveOpenAIBase() {
    try {
      const result = await window.knowledgeBrowser?.settings.saveOpenAIBase(apiBase);
      setApiBase(result?.apiBase || defaultOpenAIBase);
      setTranslationStatus("API base saved.");
    } catch {
      setTranslationStatus("Could not save API base.");
    }
  }

  async function translateVisibleArea(options: { silent?: boolean } = {}) {
    if (translationBusyRef.current) {
      return;
    }

    translationBusyRef.current = true;
    setTranslationBusy(true);

    if (!options.silent) {
      setTranslationStatus("Translating visible area...");
    }

    try {
      const result = await window.knowledgeBrowser?.translation.translateVisible({
        targetLanguage,
        model: translationModel
      });

      if (!result || result.collected === 0) {
        if (!options.silent) {
          setTranslationStatus("No visible text found.");
        }
      } else {
        setTranslationStatus(`Translated ${result.applied} visible blocks.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setTranslationAutoEnabled(false);
      setTranslationStatus(message.includes("OPENAI_KEY_MISSING") ? "Save an OpenAI API key first." : "Translation failed.");
    } finally {
      translationBusyRef.current = false;
      setTranslationBusy(false);
    }
  }

  async function toggleTranslationMode() {
    if (translationAutoEnabled) {
      setTranslationAutoEnabled(false);
      setTranslationStatus("Translate mode paused.");
      return;
    }

    setTranslationAutoEnabled(true);
    await translateVisibleArea();
  }

  async function clearTranslations() {
    setTranslationAutoEnabled(false);
    await window.knowledgeBrowser?.translation.clear();
    setTranslationStatus("Translations cleared.");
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
              <>
                {activeThread ? (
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
                )}

                <section className="panel-section">
                  <div className="selection-feed__title">Translation</div>
                  <div className="translate-field">
                    <label htmlFor="openai-key">OpenAI key</label>
                    <div className="translate-row">
                      <input
                        id="openai-key"
                        className="panel-input"
                        type="password"
                        value={apiKeyInput}
                        placeholder={hasOpenAIKey ? "Saved" : "sk-..."}
                        onChange={(event) => setApiKeyInput(event.target.value)}
                      />
                      <button className="panel-icon-button" type="button" aria-label="Save key" title="Save key" onClick={saveOpenAIKey}>
                        <KeyRound size={16} strokeWidth={1.9} />
                      </button>
                    </div>
                    {hasOpenAIKey ? (
                      <button className="panel-link-button" type="button" onClick={clearOpenAIKey}>
                        Clear key
                      </button>
                    ) : null}
                  </div>

                  <div className="translate-field">
                    <label htmlFor="target-language">Target</label>
                    <input
                      id="target-language"
                      className="panel-input"
                      value={targetLanguage}
                      onChange={(event) => setTargetLanguage(event.target.value)}
                    />
                  </div>

                  <div className="translate-field">
                    <label htmlFor="openai-base">API base</label>
                    <div className="translate-row">
                      <input
                        id="openai-base"
                        className="panel-input"
                        value={apiBase}
                        placeholder={defaultOpenAIBase}
                        spellCheck={false}
                        onChange={(event) => setApiBase(event.target.value)}
                      />
                      <button className="panel-icon-button" type="button" aria-label="Save API base" title="Save API base" onClick={saveOpenAIBase}>
                        <KeyRound size={16} strokeWidth={1.9} />
                      </button>
                    </div>
                  </div>

                  <div className="translate-field">
                    <label htmlFor="translation-model">Model</label>
                    <input
                      id="translation-model"
                      className="panel-input"
                      value={translationModel}
                      onChange={(event) => setTranslationModel(event.target.value)}
                    />
                  </div>

                  <button
                    className={translationAutoEnabled ? "panel-command panel-command--active" : "panel-command"}
                    type="button"
                    disabled={translationBusy}
                    onClick={toggleTranslationMode}
                  >
                    <Languages size={16} strokeWidth={1.9} />
                    {translationAutoEnabled ? "Pause translate" : "Translate"}
                  </button>

                  <button className="panel-command panel-command--secondary" type="button" onClick={clearTranslations}>
                    <Trash2 size={16} strokeWidth={1.9} />
                    Clear translations
                  </button>
                </section>
              </>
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
