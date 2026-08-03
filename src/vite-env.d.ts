/// <reference types="vite/client" />

declare global {
  type HighlightColor = "yellow" | "green" | "blue" | "pink" | "purple";

  type BrowserState = {
    url: string;
    title: string;
    canGoBack: boolean;
    canGoForward: boolean;
    isLoading: boolean;
    documentType?: "web" | "pdf";
  };

  type TranslationPanelEvent = {
    type: "open" | "source" | "loading" | "result" | "error";
    source?: string;
    content?: string;
  };

  type SelectionAction = {
    action: "excerpt" | "ask";
    text: string;
    markdown?: string;
    input: string;
    url: string;
    title: string;
    selector: TextQuoteSelector;
    highlightColor?: HighlightColor;
    excerpt?: ExcerptItem;
    thread?: AIThread;
    pending?: boolean;
    draft?: boolean;
    error?: boolean;
    createdAt: number;
  };

  type AssistantAnnotation = {
    id: string;
    text: string;
    markdown?: string;
    comment?: string;
    url: string;
    title: string;
    selector: TextQuoteSelector;
    createdAt: number;
  };

  type AssistantToolActivity = {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
    status: "running" | "completed" | "error";
    result?: string;
  };

  type AssistantActivity = {
    reasoning?: string;
    tools?: AssistantToolActivity[];
  };

  type AssistantAgentEvent = {
    runId: string;
    type: "start" | "reasoning-delta" | "tool-start" | "tool-result" | "content-delta" | "content-reset" | "done" | "error";
    delta?: string;
    tool?: AssistantToolActivity;
    thread?: AIThread;
    error?: string;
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
    imageCacheVersion?: number;
    imageWidth?: number;
    imageHeight?: number;
    imageCapturedAt?: number;
    imageIsManual?: boolean;
    documentType?: "web" | "pdf";
    createdAt: number;
    lastOpenedAt: number;
    collectionIds: string[];
    isCollected: boolean;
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
    page?: number;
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
    selectedMarkdown?: string;
    note?: string;
    sourceUrl: string;
    sourceTitle?: string;
    contextBefore?: string;
    contextAfter?: string;
    textQuoteSelector?: TextQuoteSelector;
    highlightColor?: HighlightColor;
    article?: Article | null;
    createdAt: number;
  };

  type AIMessage = {
    id: string;
    role: "user" | "assistant";
    content: string;
    annotations?: AssistantAnnotation[];
    activity?: AssistantActivity;
    entityProposal?: AssistantEntityProposal;
    createdAt: number;
  };

  type AssistantEntityProposal = {
    id: string;
    term: string;
    type: ArticleEntity["type"];
    aliases: string[];
    markdownBody: string;
    role: string;
    status: "pending" | "accepted" | "declined";
    entityId?: string;
    entityTitle?: string;
    resolvedAt?: number;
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
    entityMarkdown?: string;
    aliases?: string[];
    entityCreatedAt?: string;
    entityUpdatedAt?: string;
    source?: "indexing" | "assistant";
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
    extractionMethod: "readability" | "dom" | "pdf" | "manual" | "unknown";
    extractionQuality: "high" | "medium" | "low";
    extractionNote?: string;
    createdAt: number;
    updatedAt: number;
  };

  type ArticleIndex = {
    id: string;
    articleId: string;
    status: "pending" | "ready" | "failed";
    articleKind: "paper" | "research" | "general";
    sourceTextId?: string;
    entities: ArticleEntity[];
    markdown: string;
    qaMarkdown: string;
    error?: string;
    createdAt: number;
    updatedAt: number;
  };

  type KnowledgeGraphNode = {
    id: string;
    kind: "article" | "entity";
    label: string;
    articleId?: string;
    entityId?: string;
    url?: string;
    siteName?: string;
    entityType?: ArticleEntity["type"];
    description?: string;
    markdown?: string;
    aliases?: string[];
    entityCreatedAt?: string;
    entityUpdatedAt?: string;
    articleIds?: string[];
    articleCount?: number;
  };

  type KnowledgeGraphEdge = {
    id: string;
    source: string;
    target: string;
    kind?: "entity-relation";
    relationType?: string;
    label?: string;
    strength?: number;
  };

  type KnowledgeGraph = {
    nodes: KnowledgeGraphNode[];
    edges: KnowledgeGraphEdge[];
  };

  type WatchSubscription = {
    id: string;
    url: string;
    title: string;
    siteName: string;
    siteKey?: string;
    sourceKey?: string;
    recommendationId?: string;
    favicon?: string;
    mode: "rss" | "agent";
    scriptOrigin?: "curated" | "generated";
    feedUrl?: string;
    intervalHours: 1 | 3 | 6;
    enabled: boolean;
    lastCheckedAt?: string;
    nextCheckAt?: string;
    lastError?: string;
    itemCount?: number;
    createdAt: string;
    updatedAt: string;
  };

  type ExploreItem = {
    id: string;
    watchId: string;
    url: string;
    title: string;
    summary?: string;
    publishedAt?: string;
    publishedText?: string;
    discoveredAt: string;
    sourceTitle: string;
    sourceUrl: string;
    siteName: string;
    favicon?: string;
    imageUrl?: string;
    imageFileName?: string;
    imageLocalUrl?: string;
    imageCacheVersion?: number;
    read: boolean;
  };

  type ExploreSnapshot = {
    watches: WatchSubscription[];
    items: ExploreItem[];
  };

  type WatchPreview = {
    token: string;
    baseUrl: string;
    sourceTitle: string;
    siteName: string;
    favicon?: string;
    method: "rss" | "agent";
    monitorKind?: "built-in" | "ai";
    feedUrl?: string;
    items: Array<{
      title: string;
      url: string;
      summary?: string;
      publishedText?: string;
    }>;
  };

  type WatchAgentConsent = {
    baseUrl: string;
    sourceTitle: string;
    siteName: string;
    favicon?: string;
  };

  type WatchRecommendationSource = {
    id: string;
    title: string;
    url: string;
    iconUrl: string;
    description: string;
    method: "rss" | "page";
    watched: boolean;
  };

  type WatchRecommendationList = {
    id: string;
    title: string;
    description: string;
    sources: WatchRecommendationSource[];
  };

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
    referencedBy: Article[];
  };

  type ArticleSearchResult = {
    articleId: string;
    score: number;
    match: "title" | "metadata" | "note" | "qa" | "source";
    snippet: string;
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
    knowledgeGraph: KnowledgeGraph;
    currentArticle: Article | null;
    currentArticleIndex: ArticleIndex | null;
    currentArticleIsIndexing: boolean;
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

  type TrajectorySummary = {
    id: string;
    schemaVersion: string;
    articleId: string;
    title: string;
    status: string;
    startedAt: string;
    finishedAt: string;
    model: string;
    stepCount: number;
    toolCallCount: number;
    promptTokens: number;
    completionTokens: number;
  };

  type AtifToolCall = {
    tool_call_id: string;
    function_name: string;
    arguments: Record<string, unknown>;
  };

  type AtifStep = {
    step_id: number;
    timestamp?: string;
    source: "system" | "user" | "agent";
    model_name?: string;
    message: string;
    reasoning_content?: string;
    tool_calls?: AtifToolCall[];
    observation?: {
      results: Array<{
        source_call_id?: string;
        content?: string;
        extra?: Record<string, unknown>;
      }>;
    };
    metrics?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      cached_tokens?: number;
      cost_usd?: number;
      extra?: Record<string, unknown>;
    };
    extra?: Record<string, unknown>;
  };

  type AgentTrajectory = {
    schema_version: string;
    session_id?: string;
    trajectory_id: string;
    agent: {
      name: string;
      version: string;
      model_name?: string;
      extra?: Record<string, unknown>;
    };
    steps: AtifStep[];
    final_metrics?: {
      total_prompt_tokens?: number;
      total_completion_tokens?: number;
      total_cached_tokens?: number;
      total_cost_usd?: number;
      total_steps?: number;
      extra?: Record<string, unknown>;
    };
    extra?: Record<string, unknown>;
  };

  interface Window {
    knowledgeBrowser?: {
      platform: NodeJS.Platform;
      settings: {
        hasOpenAIKey: () => Promise<boolean>;
        getOpenAIConfig: () => Promise<{ hasKey: boolean; apiBase: string; model: string }>;
        listOpenAIModels?: () => Promise<{ models: string[] }>;
        saveOpenAIKey: (apiKey: string) => Promise<{ hasKey: boolean; encrypted: boolean }>;
        saveOpenAIBase: (apiBase: string) => Promise<{ apiBase: string }>;
        saveOpenAIModel?: (model: string) => Promise<{ model: string }>;
        clearOpenAIKey: () => Promise<{ hasKey: boolean }>;
        getTavilyConfig: () => Promise<{ hasKey: boolean }>;
        saveTavilyKey: (apiKey: string) => Promise<{ hasKey: boolean; encrypted: boolean }>;
        clearTavilyKey: () => Promise<{ hasKey: boolean }>;
      };
      library: {
        openFolder: () => Promise<{ path: string }>;
      };
      entities: {
        updateMarkdown: (entityId: string, markdown: string) => Promise<{
          id: string;
          description: string;
          markdown: string;
        }>;
        updateTitle: (entityId: string, title: string) => Promise<{
          id: string;
          title: string;
        }>;
      };
      trajectories: {
        list: (limit?: number) => Promise<TrajectorySummary[]>;
        get: (trajectoryId: string) => Promise<AgentTrajectory | null>;
      };
      watch: {
        getByUrl: (url: string) => Promise<WatchSubscription | null>;
        watchCurrentPage: (options?: { allowAgent?: boolean }) => Promise<
          { status: "watched"; watch: WatchSubscription }
          | { status: "preview"; preview: WatchPreview }
          | { status: "agent-consent"; consent: WatchAgentConsent }
        >;
        getRecommendations: () => Promise<WatchRecommendationList[]>;
        prepareRecommendation: (sourceId: string) => Promise<
          { status: "watched"; watch: WatchSubscription }
          | { status: "preview"; preview: WatchPreview }
        >;
        confirm: (payload: { token: string; intervalHours: 1 | 3 | 6 }) => Promise<{ status: "watched"; watch: WatchSubscription }>;
        list: () => Promise<ExploreSnapshot>;
        refresh: () => Promise<ExploreSnapshot>;
        markRead: (itemId: string) => Promise<ExploreItem | null>;
        update: (payload: { watchId: string; intervalHours: 1 | 3 | 6 }) => Promise<WatchSubscription>;
        remove: (watchId: string) => Promise<{ removed: boolean }>;
        onChanged: (listener: (payload: { watchId?: string; itemCount?: number; coversUpdated?: number; error?: string; removed?: boolean; updated?: boolean }) => void) => () => void;
      };
      browser: {
        open: (url: string) => Promise<void>;
        hide: () => Promise<void>;
        captureBackground: () => Promise<{
          dataUrl: string;
          bounds: { x: number; y: number; width: number; height: number };
        } | null>;
        captureSnapshot: (target: { left: number; top: number; width: number; height: number }) => Promise<{
          dataUrl: string;
          bounds: { x: number; y: number; width: number; height: number };
          endX: number;
          endY: number;
          midX: number;
          midY: number;
          endScale: number;
        } | null>;
        playCollectFlash: () => Promise<void>;
        setPanelOpen: (open: boolean) => Promise<void>;
        setObscured: (obscured: boolean) => Promise<void>;
        setLayout: (layout: { sidebarWidth: number; toolbarHeight: number }) => Promise<void>;
        setBounds: (bounds: { x: number; y: number; width: number; height: number } | null) => Promise<void>;
        animateBounds: (bounds: { x: number; y: number; width: number; height: number }, duration?: number) => Promise<void>;
        getBounds?: () => Promise<{ x: number; y: number; width: number; height: number } | null>;
        setBoundsFrame?: (bounds: { x: number; y: number; width: number; height: number }) => void;
        goBack: () => Promise<void>;
        goForward: () => Promise<void>;
        reload: () => Promise<void>;
        stop: () => Promise<void>;
        onPreviewClose: (listener: () => void) => () => void;
        onPreviewExpand?: (listener: () => void) => () => void;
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
          cached?: number;
          applied: number;
        }>;
        clear: () => Promise<boolean>;
        deactivatePanel?: () => Promise<boolean>;
        onPanelEvent?: (listener: (event: TranslationPanelEvent) => void) => () => void;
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
      assistant: {
        send: (payload: {
          runId: string;
          threadId?: string;
          url: string;
          title: string;
          question: string;
          annotations: AssistantAnnotation[];
        }) => Promise<{ runId: string }>;
        resolveEntityProposal: (payload: {
          threadId: string;
          messageId: string;
          decision: "accept" | "decline";
        }) => Promise<{
          thread: AIThread;
          entity: ArticleEntity | null;
          reused: boolean;
        }>;
        onEvent: (listener: (event: AssistantAgentEvent) => void) => () => void;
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
        searchArticles?: (query: string) => Promise<ArticleSearchResult[]>;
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
          markdown?: string;
          entities?: ArticleEntity[];
        }) => Promise<ArticleDetail | null>;
        deleteArticle?: (articleId: string) => Promise<{ deleted: boolean; articleId: string }>;
        updateExcerptColor?: (excerptId: string, highlightColor: HighlightColor) => Promise<ExcerptItem>;
        deleteExcerpt?: (excerptId: string) => Promise<{ deleted: boolean; excerptId: string; articleId: string }>;
        deleteWord?: (wordId: string) => Promise<{ deleted: boolean; wordId: string; articleId: string }>;
        onExcerptFocus?: (listener: (excerptId: string) => void) => () => void;
        onChanged: (listener: (payload: { articleId?: string; entityId?: string; excerptId?: string; wordId?: string; deleted?: boolean }) => void) => () => void;
      };
    };
  }
}

export {};
