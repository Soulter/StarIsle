/// <reference types="vite/client" />

declare global {
  type BrowserState = {
    url: string;
    canGoBack: boolean;
    canGoForward: boolean;
    isLoading: boolean;
  };

  interface Window {
    knowledgeBrowser?: {
      platform: NodeJS.Platform;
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
    };
  }
}

export {};
