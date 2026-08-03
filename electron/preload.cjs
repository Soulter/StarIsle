const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("knowledgeBrowser", {
  platform: process.platform,
  settings: {
    hasOpenAIKey: () => ipcRenderer.invoke("settings:has-openai-key"),
    getOpenAIConfig: () => ipcRenderer.invoke("settings:get-openai-config"),
    listOpenAIModels: () => ipcRenderer.invoke("settings:list-openai-models"),
    saveOpenAIKey: (apiKey) => ipcRenderer.invoke("settings:save-openai-key", apiKey),
    saveOpenAIBase: (apiBase) => ipcRenderer.invoke("settings:save-openai-base", apiBase),
    saveOpenAIModel: (model) => ipcRenderer.invoke("settings:save-openai-model", model),
    clearOpenAIKey: () => ipcRenderer.invoke("settings:clear-openai-key"),
    getTavilyConfig: () => ipcRenderer.invoke("settings:get-tavily-config"),
    saveTavilyKey: (apiKey) => ipcRenderer.invoke("settings:save-tavily-key", apiKey),
    clearTavilyKey: () => ipcRenderer.invoke("settings:clear-tavily-key")
  },
  library: {
    openFolder: () => ipcRenderer.invoke("library:open-folder")
  },
  entities: {
    updateMarkdown: (entityId, markdown) => ipcRenderer.invoke("entities:update-markdown", entityId, markdown),
    updateTitle: (entityId, title) => ipcRenderer.invoke("entities:update-title", entityId, title)
  },
  trajectories: {
    list: (limit) => ipcRenderer.invoke("trajectories:list", limit),
    get: (trajectoryId) => ipcRenderer.invoke("trajectories:get", trajectoryId)
  },
  watch: {
    getByUrl: (url) => ipcRenderer.invoke("watch:get-by-url", url),
    watchCurrentPage: (options) => ipcRenderer.invoke("watch:current-page", options),
    getRecommendations: () => ipcRenderer.invoke("watch:recommendations"),
    prepareRecommendation: (sourceId) => ipcRenderer.invoke("watch:prepare-recommendation", sourceId),
    confirm: (payload) => ipcRenderer.invoke("watch:confirm", payload),
    list: () => ipcRenderer.invoke("watch:list"),
    refresh: () => ipcRenderer.invoke("watch:refresh"),
    markRead: (itemId) => ipcRenderer.invoke("watch:mark-read", itemId),
    update: (payload) => ipcRenderer.invoke("watch:update", payload),
    remove: (watchId) => ipcRenderer.invoke("watch:remove", watchId),
    onChanged: (listener) => {
      const wrapped = (_event, payload) => listener(payload);
      ipcRenderer.on("watch:changed", wrapped);
      return () => ipcRenderer.removeListener("watch:changed", wrapped);
    }
  },
  browser: {
    open: (url) => ipcRenderer.invoke("browser:open", url),
    hide: () => ipcRenderer.invoke("browser:hide"),
    captureBackground: () => ipcRenderer.invoke("browser:capture-background"),
    captureSnapshot: (target) => ipcRenderer.invoke("browser:capture-snapshot", target),
    playCollectFlash: () => ipcRenderer.invoke("browser:play-collect-flash"),
    setPanelOpen: (open) => ipcRenderer.invoke("browser:set-panel-open", open),
    setObscured: (obscured) => ipcRenderer.invoke("browser:set-obscured", obscured),
    setLayout: (layout) => ipcRenderer.invoke("browser:set-layout", layout),
    setBounds: (bounds) => ipcRenderer.invoke("browser:set-bounds", bounds),
    animateBounds: (bounds, duration) => ipcRenderer.invoke("browser:animate-bounds", bounds, duration),
    getBounds: () => ipcRenderer.invoke("browser:get-bounds"),
    setBoundsFrame: (bounds) => ipcRenderer.send("browser:set-bounds-frame", bounds),
    goBack: () => ipcRenderer.invoke("browser:go-back"),
    goForward: () => ipcRenderer.invoke("browser:go-forward"),
    reload: () => ipcRenderer.invoke("browser:reload"),
    stop: () => ipcRenderer.invoke("browser:stop"),
    onPreviewClose: (listener) => {
      const wrapped = () => listener();
      ipcRenderer.on("browser:preview-close", wrapped);

      return () => ipcRenderer.removeListener("browser:preview-close", wrapped);
    },
    onPreviewExpand: (listener) => {
      const wrapped = () => listener();
      ipcRenderer.on("browser:preview-expand", wrapped);

      return () => ipcRenderer.removeListener("browser:preview-expand", wrapped);
    },
    onState: (listener) => {
      const wrapped = (_event, state) => listener(state);
      ipcRenderer.on("browser:state", wrapped);

      return () => ipcRenderer.removeListener("browser:state", wrapped);
    }
  },
  translation: {
    getSettings: () => ipcRenderer.invoke("translation:get-settings"),
    saveSettings: (settings) => ipcRenderer.invoke("translation:save-settings", settings),
    translateVisible: (options) => ipcRenderer.invoke("translation:translate-visible", options),
    clear: () => ipcRenderer.invoke("translation:clear"),
    deactivatePanel: () => ipcRenderer.invoke("translation:deactivate-panel"),
    onPanelEvent: (listener) => {
      const wrapped = (_event, payload) => listener(payload);
      ipcRenderer.on("translation:panel-event", wrapped);

      return () => ipcRenderer.removeListener("translation:panel-event", wrapped);
    }
  },
  wallpaper: {
    getSettings: () => ipcRenderer.invoke("wallpaper:get-settings"),
    saveSettings: (settings) => ipcRenderer.invoke("wallpaper:save-settings", settings),
    chooseLocalImage: () => ipcRenderer.invoke("wallpaper:choose-local-image"),
    getBingDailyImage: () => ipcRenderer.invoke("wallpaper:get-bing-daily-image")
  },
  selection: {
    onAction: (listener) => {
      const wrapped = (_event, payload) => listener(payload);
      ipcRenderer.on("selection:action", wrapped);

      return () => ipcRenderer.removeListener("selection:action", wrapped);
    }
  },
  assistant: {
    send: (payload) => ipcRenderer.invoke("assistant:send", payload),
    resolveEntityProposal: (payload) => ipcRenderer.invoke("assistant:resolve-entity-proposal", payload),
    onEvent: (listener) => {
      const wrapped = (_event, payload) => listener(payload);
      ipcRenderer.on("assistant:event", wrapped);

      return () => ipcRenderer.removeListener("assistant:event", wrapped);
    }
  },
  wordbook: {
    onSaved: (listener) => {
      const wrapped = (_event, payload) => listener(payload);
      ipcRenderer.on("wordbook:saved", wrapped);

      return () => ipcRenderer.removeListener("wordbook:saved", wrapped);
    }
  },
  artifacts: {
    getSnapshot: (payload) => ipcRenderer.invoke("artifacts:snapshot", payload),
    getArticleDetail: (articleId) => ipcRenderer.invoke("artifacts:article-detail", articleId),
    getArticleSourceText: (articleId) => ipcRenderer.invoke("artifacts:article-source-text", articleId),
    searchArticles: (query) => ipcRenderer.invoke("artifacts:search-articles", query),
    generateArticleIndex: (articleId) => ipcRenderer.invoke("artifacts:generate-article-index", articleId),
    collectAndIndexCurrent: (payload) => ipcRenderer.invoke("artifacts:collect-and-index-current", payload),
    getCoverCandidates: (articleId) => ipcRenderer.invoke("artifacts:cover-candidates", articleId),
    setCover: (payload) => ipcRenderer.invoke("artifacts:set-cover", payload),
    updateIndex: (articleId, patch) => ipcRenderer.invoke("artifacts:update-index", articleId, patch),
    deleteArticle: (articleId) => ipcRenderer.invoke("artifacts:delete-article", articleId),
    updateExcerptColor: (excerptId, highlightColor) => ipcRenderer.invoke("artifacts:update-excerpt-color", excerptId, highlightColor),
    deleteExcerpt: (excerptId) => ipcRenderer.invoke("artifacts:delete-excerpt", excerptId),
    deleteWord: (wordId) => ipcRenderer.invoke("artifacts:delete-word", wordId),
    onExcerptFocus: (listener) => {
      const wrapped = (_event, excerptId) => listener(excerptId);
      ipcRenderer.on("excerpt:focus", wrapped);

      return () => ipcRenderer.removeListener("excerpt:focus", wrapped);
    },
    onChanged: (listener) => {
      const wrapped = (_event, payload) => listener(payload);
      ipcRenderer.on("artifacts:changed", wrapped);

      return () => ipcRenderer.removeListener("artifacts:changed", wrapped);
    }
  }
});
