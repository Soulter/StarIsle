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
      preload: path.join(__dirname, "browser-preload.cjs"),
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
  browserView.webContents.on("dom-ready", installSelectionToolbarInBrowser);

  mainWindow.contentView.addChildView(browserView);
  updateBrowserBounds();

  return browserView;
}

async function installSelectionToolbarInBrowser() {
  if (!browserView || browserView.webContents.isDestroyed()) {
    return;
  }

  try {
    await browserView.webContents.executeJavaScript(
      `(${installSelectionToolbar.toString()})()`,
      true
    );
  } catch {
    // Some pages block script execution during early navigations; the next DOM-ready will retry.
  }
}

function installSelectionToolbar() {
  if (window.__kbSelectionToolbarInstalled) {
    return true;
  }

  window.__kbSelectionToolbarInstalled = true;

  const rootId = "__kb_selection_popover";
  const styleId = "__kb_selection_style";
  const minTextLength = 2;
  const maxTextLength = 8000;
  let root = null;
  let input = null;
  let status = null;
  let selectionText = "";
  let selectionTimer = 0;
  let hideTimer = 0;
  let restTimer = 0;

  function normalizeText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function ensureStyle() {
    if (document.getElementById(styleId)) {
      return;
    }

    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      #${rootId} {
        all: initial;
        position: fixed;
        top: 0;
        left: 0;
        z-index: 2147483647;
        display: none;
        width: min(438px, calc(100vw - 28px));
        color: #171717;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        letter-spacing: 0;
        opacity: 1;
        transform: translate3d(0, 0, 0);
        transition: opacity 220ms ease;
      }

      #${rootId}[data-visible="true"] {
        display: block;
      }

      #${rootId}[data-resting="true"] {
        opacity: 0.42;
      }

      #${rootId}[data-resting="true"]:hover,
      #${rootId}[data-resting="true"]:focus-within {
        opacity: 1;
      }

      #${rootId} .kb-selection-card {
        box-sizing: border-box;
        display: grid;
        grid-template-columns: minmax(160px, 1fr) auto;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 8px;
        border: 1px solid rgba(17, 17, 17, 0.07);
        border-radius: 18px;
        background: rgba(255, 255, 255, 0.97);
        box-shadow:
          0 18px 48px rgba(17, 24, 39, 0.16),
          0 3px 12px rgba(17, 24, 39, 0.08);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
      }

      #${rootId} input {
        all: unset;
        box-sizing: border-box;
        width: 100%;
        min-width: 0;
        height: 38px;
        padding: 0 12px;
        border-radius: 12px;
        background: #f5f5f3;
        color: #171717;
        font: 500 14px/38px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      }

      #${rootId} input::placeholder {
        color: #8b8d91;
      }

      #${rootId} .kb-selection-actions {
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 6px;
      }

      #${rootId} button {
        all: unset;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 38px;
        padding: 0 12px;
        border-radius: 12px;
        cursor: pointer;
        font: 700 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        white-space: nowrap;
        transition:
          background 130ms ease,
          color 130ms ease,
          transform 130ms ease;
      }

      #${rootId} button:hover {
        transform: translateY(-1px);
      }

      #${rootId} .kb-selection-excerpt {
        background: #f0f0ee;
        color: #1f2023;
      }

      #${rootId} .kb-selection-ask {
        background: #161719;
        color: #ffffff;
      }

      #${rootId} .kb-selection-status {
        box-sizing: border-box;
        display: none;
        grid-column: 1 / -1;
        min-height: 18px;
        padding: 0 8px 2px;
        color: #6d737a;
        font: 600 12px/18px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      }

      #${rootId}[data-state="sent"] .kb-selection-status {
        display: block;
      }

      @media (max-width: 520px) {
        #${rootId} .kb-selection-card {
          grid-template-columns: minmax(0, 1fr);
        }

        #${rootId} .kb-selection-actions button {
          flex: 1 1 0;
        }
      }
    `;
    document.documentElement.appendChild(style);
  }

  function ensureRoot() {
    if (root && document.documentElement.contains(root)) {
      return root;
    }

    ensureStyle();

    root = document.createElement("div");
    root.id = rootId;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Selection actions");
    root.innerHTML = `
      <div class="kb-selection-card">
        <input class="kb-selection-input" type="text" placeholder="写摘录笔记，或输入问题" />
        <div class="kb-selection-actions">
          <button class="kb-selection-excerpt" type="button">✍️ 摘录</button>
          <button class="kb-selection-ask" type="button">✨ 询问</button>
        </div>
        <div class="kb-selection-status" aria-live="polite"></div>
      </div>
    `;

    input = root.querySelector(".kb-selection-input");
    status = root.querySelector(".kb-selection-status");

    root.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    });
    root.addEventListener("mouseenter", wakePopover);
    root.addEventListener("mouseleave", scheduleRest);
    root.addEventListener("focusin", wakePopover);
    root.addEventListener("focusout", scheduleRest);

    root.querySelector(".kb-selection-excerpt").addEventListener("click", () => submitAction("excerpt"));
    root.querySelector(".kb-selection-ask").addEventListener("click", () => submitAction("ask"));

    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        hidePopover();
      }

      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        submitAction("ask");
      }
    });

    document.documentElement.appendChild(root);
    return root;
  }

  function getSelectionRect(selection) {
    if (!selection || selection.rangeCount === 0) {
      return null;
    }

    const range = selection.getRangeAt(0);

    function cloneRect(rect, fallbackRect = null) {
      return {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        fallbackRect
      };
    }

    function isUsableRect(rect) {
      const visibleWidth = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
      const visibleHeight = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
      return visibleWidth > 4 && visibleHeight > 4;
    }

    const rects = Array.from(range.getClientRects()).filter(isUsableRect);
    const firstSelectionRect = rects[0] || range.getBoundingClientRect();
    const fallbackRect = cloneRect(firstSelectionRect);
    const startNode = range.startContainer;
    const startElement = startNode?.nodeType === Node.TEXT_NODE ? startNode.parentElement : startNode;
    const blockElement = startElement instanceof HTMLElement
      ? startElement.closest("p, li, blockquote, figcaption, h1, h2, h3, h4, h5, h6, section, article")
      : null;

    if (blockElement instanceof HTMLElement) {
      const blockRect = blockElement.getBoundingClientRect();

      if (
        isUsableRect(blockRect) &&
        Math.abs(blockRect.top - firstSelectionRect.top) < window.innerHeight
      ) {
        return cloneRect(blockRect, fallbackRect);
      }
    }

    if (rects.length > 0) {
      return fallbackRect;
    }

    return firstSelectionRect.width > 0 && firstSelectionRect.height > 0 ? fallbackRect : null;
  }

  function positionPopover(rect) {
    const popover = ensureRoot();
    const width = popover.offsetWidth || 438;
    const height = popover.offsetHeight || 58;

    if (rect.fallbackRect && rect.top - height - 12 < 12) {
      rect = rect.fallbackRect;
    }

    const left = clamp((rect.left + rect.right) / 2 - width / 2, 14, window.innerWidth - width - 14);
    const topAbove = rect.top - height - 12;
    const topBelow = rect.bottom + 12;
    const top = topAbove >= 12 ? topAbove : clamp(topBelow, 12, window.innerHeight - height - 12);

    popover.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }

  function hidePopover() {
    if (!root) {
      return;
    }

    window.clearTimeout(restTimer);
    root.dataset.visible = "false";
    root.dataset.state = "idle";
    root.dataset.resting = "false";
  }

  function wakePopover() {
    window.clearTimeout(restTimer);

    if (root) {
      root.dataset.resting = "false";
    }
  }

  function scheduleRest() {
    window.clearTimeout(restTimer);
    restTimer = window.setTimeout(() => {
      if (!root || root.dataset.visible !== "true" || root.matches(":hover") || root.contains(document.activeElement)) {
        return;
      }

      root.dataset.resting = "true";
    }, 1800);
  }

  function showPopover() {
    const activeElement = document.activeElement;

    if (root && root.contains(activeElement)) {
      return;
    }

    const selection = window.getSelection();
    const text = normalizeText(selection?.toString());

    if (!selection || text.length < minTextLength || selection.rangeCount === 0) {
      hidePopover();
      return;
    }

    const anchorNode = selection.anchorNode;
    const anchorElement = anchorNode?.nodeType === Node.TEXT_NODE ? anchorNode.parentElement : anchorNode;

    if (
      anchorElement instanceof HTMLElement &&
      anchorElement.closest(`input, textarea, select, button, [contenteditable="true"], #${rootId}`)
    ) {
      hidePopover();
      return;
    }

    const rect = getSelectionRect(selection);

    if (!rect) {
      hidePopover();
      return;
    }

    selectionText = text.slice(0, maxTextLength);
    const popover = ensureRoot();
    popover.dataset.visible = "true";
    popover.dataset.state = "ready";
    popover.dataset.resting = "false";
    status.textContent = "";
    input.value = "";

    window.requestAnimationFrame(() => positionPopover(rect));
    scheduleRest();
  }

  function submitAction(action) {
    if (!selectionText) {
      hidePopover();
      return;
    }

    const payload = {
      action,
      text: selectionText,
      input: normalizeText(input?.value || "").slice(0, 1000),
      url: window.location.href,
      title: document.title,
      createdAt: Date.now()
    };

    if (window.__knowledgeSelection?.sendAction) {
      window.__knowledgeSelection.sendAction(payload);
    }

    if (status) {
      status.textContent = action === "excerpt" ? "已摘录" : "已发送";
    }

    if (root) {
      root.dataset.state = "sent";
      root.dataset.resting = "false";
    }

    window.clearTimeout(restTimer);
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hidePopover, 900);
  }

  function scheduleShow(delay = 70) {
    window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(showPopover, delay);
  }

  document.addEventListener("selectionchange", () => scheduleShow(120));
  document.addEventListener("mouseup", () => scheduleShow(40), true);
  document.addEventListener("keyup", (event) => {
    if (event.key === "Escape") {
      hidePopover();
      return;
    }

    scheduleShow(40);
  }, true);
  document.addEventListener("mousedown", (event) => {
    if (root && !root.contains(event.target)) {
      hidePopover();
    }
  }, true);
  window.addEventListener("scroll", hidePopover, true);
  window.addEventListener("resize", hidePopover);

  return true;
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

function truncatePayloadText(value, maxLength) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function sanitizeSelectionAction(payload) {
  const action = payload?.action === "ask" || payload?.action === "excerpt" ? payload.action : "";
  const text = truncatePayloadText(payload?.text, 8000);

  if (!action || !text) {
    return null;
  }

  const createdAt = Number(payload?.createdAt);

  return {
    action,
    text,
    input: truncatePayloadText(payload?.input, 1000),
    url: truncatePayloadText(payload?.url, 2000),
    title: truncatePayloadText(payload?.title, 240),
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now()
  };
}

ipcMain.on("selection:action", (event, payload) => {
  if (!browserView || event.sender !== browserView.webContents) {
    return;
  }

  const action = sanitizeSelectionAction(payload);

  if (!action || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  mainWindow.webContents.send("selection:action", action);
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
