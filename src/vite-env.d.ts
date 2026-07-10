/// <reference types="vite/client" />

declare global {
  type BrowserState = {
    url: string;
    canGoBack: boolean;
    canGoForward: boolean;
    isLoading: boolean;
  };

  type SelectionAction = {
    action: "excerpt" | "ask";
    text: string;
    input: string;
    url: string;
    title: string;
    excerpt?: ExcerptItem;
    thread?: AIThread;
    pending?: boolean;
    error?: boolean;
    createdAt: number;
  };

  type Article = {
    id: string;
    url: string;
    normalizedUrl: string;
    title: string;
    siteName: string;
    favicon?: string;
    faviconFileName?: string;
    faviconPath?: string;
    faviconLocalUrl?: string;
    faviconMime?: string;
    faviconCapturedAt?: number;
    imageUrl?: string;
    imageFileName?: string;
    imagePath?: string;
    imageLocalUrl?: string;
    imageMime?: string;
    imageCapturedAt?: number;
    imageIsManual?: boolean;
    createdAt: number;
    lastOpenedAt: number;
    collectionIds: string[];
    counts?: {
      words: number;
      excerpts: number;
      aiThreads: number;
    };
  };

  type TextQuoteSelector = {
    exact: string;
    prefix: string;
    suffix: string;
  };

  type WordbookEntry = WordItem;

  type WordItem = {
    id: string;
    articleId: string;
    word: string;
    phonetic?: string;
    translation?: string;
    definition?: string;
    sourceSentence?: string;
    sourceUrl: string;
    sourceTitle?: string;
    selector?: TextQuoteSelector;
    article?: Article | null;
    createdAt: number;
    duplicate?: boolean;
  };

  type ExcerptItem = {
    id: string;
    articleId: string;
    selectedText: string;
    note?: string;
    sourceUrl: string;
    sourceTitle?: string;
    contextBefore?: string;
    contextAfter?: string;
    textQuoteSelector?: TextQuoteSelector;
    article?: Article | null;
    createdAt: number;
  };

  type AIMessage = {
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: number;
  };

  type AIThread = {
    id: string;
    articleId: string;
    selectedText?: string;
    sourceUrl: string;
    sourceTitle?: string;
    title?: string;
    messages: AIMessage[];
    saved?: boolean;
    article?: Article | null;
    createdAt: number;
    updatedAt: number;
  };

  type ArticleEntity = {
    id: string;
    name: string;
    type:
      | "concept"
      | "method"
      | "system"
      | "paper"
      | "person"
      | "organization"
      | "dataset"
      | "model"
      | "tool"
      | "other";
    description?: string;
  };

  type ArticleSourceText = {
    id: string;
    articleId: string;
    url: string;
    title?: string;
    siteName?: string;
    readableText: string;
    textLength: number;
    textHash: string;
    extractionMethod: "readability" | "dom" | "manual" | "unknown";
    extractionQuality: "high" | "medium" | "low";
    extractionNote?: string;
    createdAt: number;
    updatedAt: number;
  };

  type ArticleIndex = {
    id: string;
    articleId: string;
    status: "pending" | "ready" | "failed";
    articleKind: "research" | "general";
    sourceTextId?: string;
    entities: ArticleEntity[];
    markdown: string;
    contentNodes?: ArticleContentNode[];
    qaMarkdown: string;
    error?: string;
    createdAt: number;
    updatedAt: number;
  };

  type ArticleContentNode = Record<string, unknown>;

  type ArticleDetail = {
    article: Article;
    isIndexing: boolean;
    sourceText: ArticleSourceText | null;
    index: ArticleIndex | null;
    artifacts: {
      words: WordItem[];
      excerpts: ExcerptItem[];
      aiThreads: AIThread[];
    };
  };

  type ArticleCoverCandidate = {
    id: string;
    url: string;
    localUrl: string;
    fileName: string;
    mime: string;
    width: number;
    height: number;
    alt: string;
  };

  type ArtifactsSnapshot = {
    articles: Article[];
    words: WordItem[];
    excerpts: ExcerptItem[];
    aiThreads: AIThread[];
    currentArticle: Article | null;
    currentArticleIndex: ArticleIndex | null;
    currentArticleArtifacts: {
      words: WordItem[];
      excerpts: ExcerptItem[];
      aiThreads: AIThread[];
    };
  };

  type WallpaperSettings = {
    enabled: boolean;
    source: "bing-daily" | "local";
    localFileName?: string;
    localOriginalName?: string;
    localUrl?: string;
  };

  type TranslationSettings = {
    enabled: boolean;
    targetLanguage: string;
  };

  interface Window {
    knowledgeBrowser?: {
      platform: NodeJS.Platform;
      settings: {
        hasOpenAIKey: () => Promise<boolean>;
        getOpenAIConfig: () => Promise<{ hasKey: boolean; apiBase: string; model: string }>;
        saveOpenAIKey: (apiKey: string) => Promise<{ hasKey: boolean; encrypted: boolean }>;
        saveOpenAIBase: (apiBase: string) => Promise<{ apiBase: string }>;
        saveOpenAIModel?: (model: string) => Promise<{ model: string }>;
        clearOpenAIKey: () => Promise<{ hasKey: boolean }>;
      };
      browser: {
        open: (url: string) => Promise<void>;
        hide: () => Promise<void>;
        setPanelOpen: (open: boolean) => Promise<void>;
        setLayout: (layout: { sidebarWidth: number; toolbarHeight: number }) => Promise<void>;
        setBounds: (bounds: { x: number; y: number; width: number; height: number } | null) => Promise<void>;
        goBack: () => Promise<void>;
        goForward: () => Promise<void>;
        reload: () => Promise<void>;
        stop: () => Promise<void>;
        onPreviewClose: (listener: () => void) => () => void;
        onState: (listener: (state: BrowserState) => void) => () => void;
      };
      translation: {
        getSettings?: () => Promise<TranslationSettings>;
        saveSettings?: (settings: Partial<TranslationSettings>) => Promise<TranslationSettings>;
        translateVisible: (options: {
          targetLanguage: string;
          model: string;
        }) => Promise<{
          collected: number;
          translated?: number;
          applied: number;
        }>;
        clear: () => Promise<boolean>;
      };
      wallpaper: {
        getSettings?: () => Promise<WallpaperSettings>;
        saveSettings?: (settings: Partial<WallpaperSettings>) => Promise<WallpaperSettings>;
        chooseLocalImage?: () => Promise<{
          cancelled: boolean;
          settings: WallpaperSettings;
        }>;
        getBingDailyImage: () => Promise<{
          url: string;
          title: string;
          copyright: string;
          copyrightLink: string;
        }>;
      };
      selection: {
        onAction: (listener: (payload: SelectionAction) => void) => () => void;
      };
      wordbook: {
        onSaved: (listener: (payload: WordbookEntry) => void) => () => void;
      };
      artifacts: {
        getSnapshot: (payload?: {
          url?: string;
          title?: string;
          siteName?: string;
          favicon?: string;
          imageUrl?: string;
          articleId?: string;
        }) => Promise<ArtifactsSnapshot>;
        getArticleDetail?: (articleId: string) => Promise<ArticleDetail | null>;
        getArticleSourceText?: (articleId: string) => Promise<ArticleSourceText | null>;
        generateArticleIndex?: (articleId: string) => Promise<ArticleDetail | null>;
        collectAndIndexCurrent?: (payload: { url: string }) => Promise<ArticleDetail | null>;
        getCoverCandidates?: (articleId: string) => Promise<ArticleCoverCandidate[]>;
        setCover?: (payload: {
          articleId: string;
          imageUrl: string;
          fileName: string;
          mime: string;
        }) => Promise<Article>;
        updateIndex?: (articleId: string, patch: {
          contentNodes?: ArticleContentNode[];
          entities?: ArticleEntity[];
        }) => Promise<ArticleDetail | null>;
        deleteArticle?: (articleId: string) => Promise<{ deleted: boolean; articleId: string }>;
        onChanged: (listener: (payload: { articleId?: string }) => void) => () => void;
      };
    };
  }
}

export {};
