const { app, BrowserWindow, WebContentsView, ipcMain, safeStorage, shell } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const TOOLBAR_HEIGHT = 64;
const DEFAULT_SIDEBAR_WIDTH = 184;
const AI_PANEL_WIDTH = 320;
const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";

let mainWindow = null;
let browserView = null;
let browserVisible = false;
let aiPanelOpen = false;
let sidebarWidth = DEFAULT_SIDEBAR_WIDTH;
let toolbarHeight = TOOLBAR_HEIGHT;
let settingsCache = null;

function normalizeBoundsDimension(value) {
  return Math.max(0, Math.floor(value));
}

function getSettingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

async function readSettings() {
  if (settingsCache) {
    return settingsCache;
  }

  try {
    const raw = await fs.readFile(getSettingsPath(), "utf8");
    settingsCache = JSON.parse(raw);
  } catch {
    settingsCache = {};
  }

  return settingsCache;
}

async function writeSettings(settings) {
  settingsCache = settings;
  await fs.mkdir(path.dirname(getSettingsPath()), { recursive: true });
  await fs.writeFile(getSettingsPath(), JSON.stringify(settings, null, 2), "utf8");
}

function encryptSecret(secret) {
  if (safeStorage.isEncryptionAvailable()) {
    return {
      type: "safeStorage",
      value: safeStorage.encryptString(secret).toString("base64")
    };
  }

  return {
    type: "plain",
    value: secret
  };
}

function decryptSecret(record) {
  if (!record?.value) {
    return "";
  }

  if (record.type === "safeStorage") {
    return safeStorage.decryptString(Buffer.from(record.value, "base64"));
  }

  return record.value;
}

async function getOpenAIKey() {
  const settings = await readSettings();
  return decryptSecret(settings.openaiKey);
}

function normalizeOpenAIBase(value) {
  const text = String(value || "").trim();

  if (!text) {
    return DEFAULT_OPENAI_BASE;
  }

  return text.replace(/\/(?:responses|chat\/completions)\/?$/, "").replace(/\/+$/, "");
}

async function getOpenAIBase() {
  const settings = await readSettings();
  return normalizeOpenAIBase(settings.openaiBase);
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

function collectVisibleTranslatableBlocks() {
  const translatedClass = "__kb_translation";
  const selectors = [
    "article h1",
    "article h2",
    "article h3",
    "article h4",
    "article p",
    "article li",
    "article blockquote",
    "article figcaption",
    "main h1",
    "main h2",
    "main h3",
    "main h4",
    "main p",
    "main li",
    "main blockquote",
    "main figcaption",
    "h1",
    "h2",
    "h3",
    "p"
  ];

  const rejectSelector = [
    "nav",
    "header",
    "footer",
    "aside",
    "script",
    "style",
    "pre",
    "code",
    "button",
    "input",
    "textarea",
    "select",
    "[contenteditable='true']",
    `.${translatedClass}`
  ].join(",");

  let nextId = Number(document.documentElement.dataset.kbTranslateNextId || "1");
  const seen = new Set();
  const blocks = [];

  function normalizeText(text) {
    return text.replace(/\s+/g, " ").trim();
  }

  function isVisible(element) {
    const style = window.getComputedStyle(element);

    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) === 0
    ) {
      return false;
    }

    const rect = element.getBoundingClientRect();
    const visibleWidth = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
    const visibleHeight = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);

    return visibleWidth > 24 && visibleHeight > 8;
  }

  function isNestedInSelectedBlock(element, selectedElements) {
    return selectedElements.some((selected) => selected !== element && selected.contains(element));
  }

  const visibleCandidates = Array.from(document.querySelectorAll(selectors.join(","))).filter((element) => {
    if (!(element instanceof HTMLElement)) {
      return false;
    }

    if (element.closest(rejectSelector)) {
      return false;
    }

    if (!isVisible(element)) {
      return false;
    }

    const text = normalizeText(element.innerText || element.textContent || "");

    if (text.length < 2 || text.length > 1600) {
      return false;
    }

    if (!/[A-Za-z\u00C0-\u024F\u3040-\u30FF\u3400-\u9FFF]/.test(text)) {
      return false;
    }

    return true;
  });

  for (const element of visibleCandidates) {
    if (blocks.length >= 24) {
      break;
    }

    if (isNestedInSelectedBlock(element, visibleCandidates)) {
      continue;
    }

    const text = normalizeText(element.innerText || element.textContent || "");
    const fingerprint = `${element.tagName}:${text}`;

    if (seen.has(fingerprint)) {
      continue;
    }

    seen.add(fingerprint);

    if (!element.dataset.kbTranslateId) {
      element.dataset.kbTranslateId = `kb_${nextId++}`;
    }

    if (document.querySelector(`.${translatedClass}[data-kb-source-id="${element.dataset.kbTranslateId}"]`)) {
      continue;
    }

    blocks.push({
      id: element.dataset.kbTranslateId,
      tag: element.tagName.toLowerCase(),
      text
    });
  }

  document.documentElement.dataset.kbTranslateNextId = String(nextId);
  return blocks;
}

function applyVisibleTranslations(payload) {
  const translatedClass = "__kb_translation";
  let style = document.getElementById("__kb_translation_style");

  if (!style) {
    style = document.createElement("style");
    style.id = "__kb_translation_style";
    style.textContent = `
      .${translatedClass} {
        margin: 0.35em 0 0.9em;
        color: #61666d;
        font-size: 0.94em;
        line-height: 1.7;
      }
      .${translatedClass}[data-kb-tag^="h"] {
        margin-top: 0.15em;
        font-weight: 500;
      }
    `;
    document.head.appendChild(style);
  }

  let applied = 0;

  for (const item of payload.translations || []) {
    const source = document.querySelector(`[data-kb-translate-id="${CSS.escape(item.id)}"]`);

    if (!source || !item.translation) {
      continue;
    }

    let target = document.querySelector(`.${translatedClass}[data-kb-source-id="${CSS.escape(item.id)}"]`);

    if (!target) {
      target = document.createElement("div");
      target.className = translatedClass;
      target.dataset.kbSourceId = item.id;
      target.dataset.kbTag = source.tagName.toLowerCase();
      source.insertAdjacentElement("afterend", target);
    }

    target.textContent = item.translation;
    applied += 1;
  }

  return applied;
}

function clearVisibleTranslations() {
  document.querySelectorAll(".__kb_translation").forEach((element) => element.remove());
  return true;
}

function collectChatCompletionText(response) {
  const content = response?.choices?.[0]?.message?.content;

  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part.text === "string" ? part.text : ""))
      .filter(Boolean)
      .join("\n");
  }

  return "";
}

async function translateBlocksWithOpenAI({ blocks, targetLanguage, model }) {
  const apiKey = await getOpenAIKey();
  const apiBase = await getOpenAIBase();

  if (!apiKey) {
    throw new Error("OPENAI_KEY_MISSING");
  }

  const translatorSystemPrompt = [
    "You are a precise literary and technical translator for immersive web reading.",
    "Translate each block into the requested target language with natural phrasing and high fidelity.",
    "Keep specialized terminology in the source language when it is an established technical term, product name, model name, paper title, API name, library/framework name, acronym, variable, command, citation label, or code-like phrase.",
    "Do not force-translate terms whose original wording is more standard for technical readers.",
    "Preserve meaning, tone, inline citations, numbers, punctuation intent, markdown-like symbols, and paragraph boundaries.",
    "Return only JSON that matches the schema."
  ].join(" ");

  const response = await fetch(`${apiBase}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: translatorSystemPrompt
        },
        {
          role: "user",
          content: JSON.stringify({
            target_language: targetLanguage,
            blocks
          })
        }
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "visible_area_translations",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              translations: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    id: { type: "string" },
                    translation: { type: "string" }
                  },
                  required: ["id", "translation"]
                }
              }
            },
            required: ["translations"]
          }
        }
      }
    })
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OPENAI_REQUEST_FAILED:${response.status}:${detail.slice(0, 500)}`);
  }

  const data = await response.json();
  const outputText = collectChatCompletionText(data);

  if (!outputText) {
    throw new Error("OPENAI_EMPTY_RESPONSE");
  }

  return JSON.parse(outputText);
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

ipcMain.handle("settings:has-openai-key", async () => {
  return Boolean(await getOpenAIKey());
});

ipcMain.handle("settings:get-openai-config", async () => {
  return {
    hasKey: Boolean(await getOpenAIKey()),
    apiBase: await getOpenAIBase()
  };
});

ipcMain.handle("settings:save-openai-key", async (_event, apiKey) => {
  const trimmed = String(apiKey || "").trim();

  if (!trimmed) {
    throw new Error("OPENAI_KEY_EMPTY");
  }

  const settings = await readSettings();
  settings.openaiKey = encryptSecret(trimmed);
  await writeSettings(settings);

  return {
    hasKey: true,
    encrypted: settings.openaiKey.type === "safeStorage"
  };
});

ipcMain.handle("settings:clear-openai-key", async () => {
  const settings = await readSettings();
  delete settings.openaiKey;
  await writeSettings(settings);

  return { hasKey: false };
});

ipcMain.handle("settings:save-openai-base", async (_event, apiBase) => {
  const settings = await readSettings();
  settings.openaiBase = normalizeOpenAIBase(apiBase);
  await writeSettings(settings);

  return {
    apiBase: settings.openaiBase
  };
});

ipcMain.handle("translation:translate-visible", async (_event, options = {}) => {
  if (!browserVisible || !browserView) {
    throw new Error("BROWSER_NOT_OPEN");
  }

  const blocks = await browserView.webContents.executeJavaScript(
    `(${collectVisibleTranslatableBlocks.toString()})()`,
    true
  );

  if (!blocks.length) {
    return {
      collected: 0,
      applied: 0
    };
  }

  const translated = await translateBlocksWithOpenAI({
    blocks,
    targetLanguage: options.targetLanguage || "Simplified Chinese",
    model: options.model || "gpt-5.4-mini"
  });

  const translations = (translated.translations || []).filter((item) =>
    blocks.some((block) => block.id === item.id)
  );

  const applied = await browserView.webContents.executeJavaScript(
    `(${applyVisibleTranslations.toString()})(${JSON.stringify({ translations })})`,
    true
  );

  return {
    collected: blocks.length,
    translated: translations.length,
    applied
  };
});

ipcMain.handle("translation:clear", async () => {
  if (!browserVisible || !browserView) {
    return false;
  }

  return browserView.webContents.executeJavaScript(
    `(${clearVisibleTranslations.toString()})()`,
    true
  );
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
