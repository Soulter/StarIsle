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
    createdAt: number;
  };

  type WordbookEntry = {
    id: string;
    word: string;
    normalized: string;
    sentence: string;
    source: {
      url: string;
      title: string;
    };
    selector: {
      exact: string;
      prefix: string;
      suffix: string;
    };
    createdAt: number;
    duplicate?: boolean;
  };

  interface Window {
    knowledgeBrowser?: {
      platform: NodeJS.Platform;
      settings: {
        hasOpenAIKey: () => Promise<boolean>;
        getOpenAIConfig: () => Promise<{ hasKey: boolean; apiBase: string }>;
        saveOpenAIKey: (apiKey: string) => Promise<{ hasKey: boolean; encrypted: boolean }>;
        saveOpenAIBase: (apiBase: string) => Promise<{ apiBase: string }>;
        clearOpenAIKey: () => Promise<{ hasKey: boolean }>;
      };
      browser: {
        open: (url: string) => Promise<void>;
        hide: () => Promise<void>;
        setPanelOpen: (open: boolean) => Promise<void>;
        setLayout: (layout: { sidebarWidth: number; toolbarHeight: number }) => Promise<void>;
        goBack: () => Promise<void>;
        goForward: () => Promise<void>;
        reload: () => Promise<void>;
        stop: () => Promise<void>;
        onState: (listener: (state: BrowserState) => void) => () => void;
      };
      translation: {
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
      selection: {
        onAction: (listener: (payload: SelectionAction) => void) => () => void;
      };
      wordbook: {
        onSaved: (listener: (payload: WordbookEntry) => void) => () => void;
      };
    };
  }
}

export {};
