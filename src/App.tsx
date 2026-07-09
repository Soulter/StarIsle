import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Compass,
  Home,
  KeyRound,
  Library,
  Languages,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Search,
  ShieldPlus,
  StopCircle,
  Trash2
} from "lucide-react";
import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { normalizeInputToUrl } from "./lib/url";

type AppRoute = { name: "home" } | { name: "browser"; url: string };
type WallpaperMode = "plain" | "bing-daily" | "custom" | "gradient";

type RecentItem = {
  url: string;
  host: string;
};

const wallpaperMode: WallpaperMode = "plain";
const defaultOpenAIBase = "https://api.openai.com/v1";

function App() {
  const [route, setRoute] = useState<AppRoute>({ name: "home" });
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
    if (route.name === "home") {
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
    setRoute({ name: "browser", url: nextUrl });
  }

  return (
    <main className={`app app--${wallpaperMode}`}>
      <AppSidebar onShowNotice={setNotice} />

      {route.name === "home" ? (
        <HomePage
          notice={notice}
          recentItems={recentItems}
          onOpenUrl={openUrl}
        />
      ) : (
        <BrowserPage
          initialUrl={route.url}
          onHome={() => setRoute({ name: "home" })}
          onOpenUrl={openUrl}
          onShowNotice={setNotice}
          notice={notice}
        />
      )}
    </main>
  );
}

type AppSidebarProps = {
  onShowNotice: (message: string) => void;
};

function AppSidebar({ onShowNotice }: AppSidebarProps) {
  function showSoon(message: string) {
    onShowNotice(message);
    window.setTimeout(() => onShowNotice(""), 2200);
  }

  return (
    <aside className="app-sidebar" aria-label="Primary">
      <button className="sidebar-item sidebar-item--active" type="button" aria-current="page">
        <BookOpen size={16} strokeWidth={1.9} />
        Read
      </button>
      <button className="sidebar-item" type="button" onClick={() => showSoon("Collection coming soon.")}>
        <Library size={16} strokeWidth={1.9} />
        Collection
      </button>
      <button className="sidebar-item" type="button" onClick={() => showSoon("Explore coming soon.")}>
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

type BrowserPageProps = {
  initialUrl: string;
  notice: string;
  onHome: () => void;
  onOpenUrl: (input: string) => void;
  onShowNotice: (message: string) => void;
};

function BrowserPage({ initialUrl, notice, onHome, onOpenUrl, onShowNotice }: BrowserPageProps) {
  const addressInputRef = useRef<HTMLInputElement>(null);
  const [currentUrl, setCurrentUrl] = useState(initialUrl);
  const [addressInput, setAddressInput] = useState(initialUrl);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [hasOpenAIKey, setHasOpenAIKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiBase, setApiBase] = useState(defaultOpenAIBase);
  const [targetLanguage, setTargetLanguage] = useState("Simplified Chinese");
  const [translationModel, setTranslationModel] = useState("gpt-5.4-mini");
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationAutoEnabled, setTranslationAutoEnabled] = useState(false);
  const [translationStatus, setTranslationStatus] = useState("");
  const [selectionActions, setSelectionActions] = useState<SelectionAction[]>([]);
  const [wordbookEntries, setWordbookEntries] = useState<WordbookEntry[]>([]);
  const translationBusyRef = useRef(false);

  const host = useMemo(() => {
    try {
      return new URL(currentUrl).host;
    } catch {
      return "Reading";
    }
  }, [currentUrl]);

  useEffect(() => {
    setCurrentUrl(initialUrl);
    setAddressInput(initialUrl);
    setIsLoading(true);
    window.knowledgeBrowser?.browser.open(initialUrl).catch(() => {
      onShowNotice("Could not open this page.");
      window.setTimeout(() => onShowNotice(""), 2200);
    });
  }, [initialUrl]);

  useEffect(() => {
    return window.knowledgeBrowser?.browser.onState((state) => {
      if (state.url) {
        setCurrentUrl(state.url);
        setAddressInput(state.url);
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
    return window.knowledgeBrowser?.selection?.onAction((payload) => {
      setSelectionActions((items) => [payload, ...items].slice(0, 6));
      setAiPanelOpen(true);
      setTranslationStatus(payload.action === "excerpt" ? "Excerpt saved." : "Question captured.");
      onShowNotice(payload.action === "excerpt" ? "Excerpt saved." : "Question captured.");
      window.setTimeout(() => onShowNotice(""), 1600);
    });
  }, [onShowNotice]);

  useEffect(() => {
    return window.knowledgeBrowser?.wordbook?.onSaved((payload) => {
      setWordbookEntries((items) => [payload, ...items.filter((item) => item.id !== payload.id)].slice(0, 6));
      setAiPanelOpen(true);
      setTranslationStatus(payload.duplicate ? "Word already saved." : "Word saved.");
      onShowNotice(payload.duplicate ? "Word already saved." : "Word saved.");
      window.setTimeout(() => onShowNotice(""), 1600);
    });
  }, [onShowNotice]);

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

            <div className="translation-status" role="status" aria-live="polite">
              {translationStatus}
            </div>

            {selectionActions.length > 0 ? (
              <section className="selection-feed" aria-label="Recent selection actions">
                <div className="selection-feed__title">Selections</div>
                {selectionActions.map((item) => (
                  <article className="selection-card" key={`${item.createdAt}-${item.action}`}>
                    <div className="selection-card__meta">
                      <span className="selection-card__kind">
                        {item.action === "excerpt" ? "✍️ 摘录" : "✨ 询问"}
                      </span>
                      <span className="selection-card__source">
                        {item.title || item.url}
                      </span>
                    </div>
                    {item.input ? (
                      <p className="selection-card__input">{item.input}</p>
                    ) : null}
                    <p className="selection-card__text">{item.text}</p>
                  </article>
                ))}
              </section>
            ) : null}

            {wordbookEntries.length > 0 ? (
              <section className="selection-feed" aria-label="Recent saved words">
                <div className="selection-feed__title">Wordbook</div>
                {wordbookEntries.map((item) => (
                  <article className="selection-card" key={item.id}>
                    <div className="selection-card__meta">
                      <span className="selection-card__kind">＋ {item.word}</span>
                      <span className="selection-card__source">
                        {item.source.title || item.source.url}
                      </span>
                    </div>
                    <p className="selection-card__text">{item.sentence}</p>
                  </article>
                ))}
              </section>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  );
}

export default App;
