const { app, BrowserWindow, WebContentsView, ipcMain, shell } = require("electron");
const path = require("node:path");

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const TOOLBAR_HEIGHT = 64;
const DEFAULT_SIDEBAR_WIDTH = 184;
const AI_PANEL_WIDTH = 320;

let mainWindow = null;
let browserView = null;
let browserVisible = false;
let aiPanelOpen = false;
let sidebarWidth = DEFAULT_SIDEBAR_WIDTH;
let toolbarHeight = TOOLBAR_HEIGHT;

function normalizeBoundsDimension(value) {
  return Math.max(0, Math.floor(value));
}

function updateBrowserBounds() {
  if (!mainWindow || !browserView) {
    return;
  }

  const [width, height] = mainWindow.getContentSize();
  const panelWidth = aiPanelOpen ? AI_PANEL_WIDTH : 0;

  browserView.setBounds({
    x: sidebarWidth,
    y: toolbarHeight,
    width: normalizeBoundsDimension(width - sidebarWidth - panelWidth),
    height: normalizeBoundsDimension(height - toolbarHeight)
  });
}

function sendBrowserState() {
  if (!mainWindow || mainWindow.isDestroyed() || !browserView) {
    return;
  }

  const contents = browserView.webContents;

  mainWindow.webContents.send("browser:state", {
    url: contents.getURL(),
    canGoBack: contents.canGoBack(),
    canGoForward: contents.canGoForward(),
    isLoading: contents.isLoading()
  });
}

function createBrowserView() {
  if (!mainWindow) {
    return null;
  }

  if (browserView) {
    return browserView;
  }

  browserView = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: "persist:knowledge-browser"
    }
  });

  browserView.setVisible(false);
  browserView.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
    }

    return { action: "deny" };
  });

  browserView.webContents.on("did-start-loading", sendBrowserState);
  browserView.webContents.on("did-stop-loading", sendBrowserState);
  browserView.webContents.on("did-navigate", sendBrowserState);
  browserView.webContents.on("did-navigate-in-page", sendBrowserState);

  mainWindow.contentView.addChildView(browserView);
  updateBrowserBounds();

  return browserView;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: "Knowledge Browser",
    backgroundColor: "#ffffff",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
    }

    return { action: "deny" };
  });

  mainWindow.on("resize", updateBrowserBounds);
  mainWindow.on("closed", () => {
    mainWindow = null;
    browserView = null;
    browserVisible = false;
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

ipcMain.handle("browser:open", async (_event, url) => {
  const view = createBrowserView();

  if (!view) {
    return;
  }

  browserVisible = true;
  view.setVisible(true);
  updateBrowserBounds();

  if (view.webContents.getURL() !== url) {
    await view.webContents.loadURL(url);
  }

  sendBrowserState();
});

ipcMain.handle("browser:hide", () => {
  browserVisible = false;

  if (browserView) {
    browserView.setVisible(false);
  }
});

ipcMain.handle("browser:set-panel-open", (_event, open) => {
  aiPanelOpen = Boolean(open);
  updateBrowserBounds();
});

ipcMain.handle("browser:set-layout", (_event, layout) => {
  if (typeof layout?.sidebarWidth === "number") {
    sidebarWidth = normalizeBoundsDimension(layout.sidebarWidth);
  }

  if (typeof layout?.toolbarHeight === "number") {
    toolbarHeight = normalizeBoundsDimension(layout.toolbarHeight);
  }

  updateBrowserBounds();
});

ipcMain.handle("browser:go-back", () => {
  if (browserVisible && browserView?.webContents.canGoBack()) {
    browserView.webContents.goBack();
  }
});

ipcMain.handle("browser:go-forward", () => {
  if (browserVisible && browserView?.webContents.canGoForward()) {
    browserView.webContents.goForward();
  }
});

ipcMain.handle("browser:reload", () => {
  if (browserVisible && browserView) {
    browserView.webContents.reload();
  }
});

ipcMain.handle("browser:stop", () => {
  if (browserVisible && browserView) {
    browserView.webContents.stop();
  }
});

app.whenReady().then(() => {
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
