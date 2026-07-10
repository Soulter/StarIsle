const { app, BrowserWindow, WebContentsView, ipcMain, safeStorage, shell, protocol, net, dialog } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const TOOLBAR_HEIGHT = 64;
const DEFAULT_SIDEBAR_WIDTH = 184;
const AI_PANEL_WIDTH = 320;
const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";
const DEFAULT_AI_MODEL = "gpt-5.4-mini";
const ARTICLE_IMAGE_PROTOCOL = "kb-image";
const MAX_ARTICLE_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_ARTICLE_FAVICON_BYTES = 512 * 1024;
const MAX_ARTICLE_AI_TEXT_LENGTH = 52000;
const MAX_ARTICLE_COVER_CANDIDATES = 72;
const ARTICLE_COVER_DOWNLOAD_CONCURRENCY = 12;
const WALLPAPER_IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif", "svg"]);

protocol.registerSchemesAsPrivileged([
  {
    scheme: ARTICLE_IMAGE_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

let mainWindow = null;
let browserView = null;
let browserVisible = false;
let aiPanelOpen = false;
let sidebarWidth = DEFAULT_SIDEBAR_WIDTH;
let toolbarHeight = TOOLBAR_HEIGHT;
let browserBoundsOverride = null;
let settingsCache = null;
let dictionaryCache = null;
let artifactsCache = null;
const articleImageDownloads = new Set();
const articleFaviconDownloads = new Set();
const articleIndexTasks = new Map();

function normalizeBoundsDimension(value) {
  return Math.max(0, Math.floor(value));
}

function getSettingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function getWordbookPath() {
  return path.join(app.getPath("userData"), "wordbook.json");
}

function getArtifactsPath() {
  return path.join(app.getPath("userData"), "reading-artifacts.json");
}

function getArticleImagesDir() {
  return path.join(app.getPath("userData"), "article-images");
}

function getArticleFaviconsDir() {
  return path.join(app.getPath("userData"), "article-favicons");
}

function getWallpaperImagesDir() {
  return path.join(app.getPath("userData"), "wallpapers");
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

function normalizeOpenAIModel(value) {
  const text = String(value || "").trim();
  return text || DEFAULT_AI_MODEL;
}

function normalizeTranslationSettings(value = {}) {
  const targetLanguage = String(value.targetLanguage || "").trim() || "Simplified Chinese";

  return {
    enabled: value.enabled !== false,
    targetLanguage
  };
}

async function getOpenAIBase() {
  const settings = await readSettings();
  return normalizeOpenAIBase(settings.openaiBase);
}

async function getOpenAIModel() {
  const settings = await readSettings();
  return normalizeOpenAIModel(settings.openaiModel);
}

async function getTranslationSettings() {
  const settings = await readSettings();
  return normalizeTranslationSettings(settings.translation);
}

function createWallpaperLocalUrl(fileName) {
  return fileName ? `${ARTICLE_IMAGE_PROTOCOL}://wallpaper/${encodeURIComponent(fileName)}` : "";
}

function normalizeWallpaperSettings(value = {}) {
  const source = value.source === "local" ? "local" : "bing-daily";
  const localFileName = value.localFileName && value.localFileName === path.basename(value.localFileName)
    ? value.localFileName
    : "";

  return {
    enabled: value.enabled !== false,
    source,
    localFileName,
    localOriginalName: String(value.localOriginalName || ""),
    localUrl: createWallpaperLocalUrl(localFileName)
  };
}

async function getWallpaperSettings() {
  const settings = await readSettings();
  return normalizeWallpaperSettings(settings.wallpaper);
}

function getBingMarket() {
  const locale = app.getLocale() || "en-US";

  return /^[a-z]{2}-[A-Z]{2}$/.test(locale) ? locale : "en-US";
}

async function getBingDailyImage() {
  const endpoint = new URL("https://www.bing.com/HPImageArchive.aspx");
  endpoint.searchParams.set("format", "js");
  endpoint.searchParams.set("idx", "0");
  endpoint.searchParams.set("n", "1");
  endpoint.searchParams.set("mkt", getBingMarket());

  const response = await fetch(endpoint.toString(), {
    headers: {
      Accept: "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(`BING_IMAGE_FAILED:${response.status}`);
  }

  const data = await response.json();
  const image = Array.isArray(data.images) ? data.images[0] : null;

  if (!image?.url) {
    throw new Error("BING_IMAGE_MISSING");
  }

  return {
    url: new URL(image.url, "https://www.bing.com").toString(),
    title: image.title || "",
    copyright: image.copyright || "",
    copyrightLink: image.copyrightlink ? new URL(image.copyrightlink, "https://www.bing.com").toString() : ""
  };
}

async function chooseLocalWallpaperImage() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose wallpaper",
    properties: ["openFile"],
    filters: [
      {
        name: "Images",
        extensions: Array.from(WALLPAPER_IMAGE_EXTENSIONS)
      }
    ]
  });

  if (result.canceled || !result.filePaths[0]) {
    return {
      cancelled: true,
      settings: await getWallpaperSettings()
    };
  }

  const sourcePath = result.filePaths[0];
  const extension = path.extname(sourcePath).replace(".", "").toLowerCase();

  if (!WALLPAPER_IMAGE_EXTENSIONS.has(extension)) {
    throw new Error("WALLPAPER_IMAGE_UNSUPPORTED");
  }

  const normalizedExtension = extension === "jpeg" ? "jpg" : extension;
  const fileName = `home-${Date.now()}-${hashText(sourcePath)}.${normalizedExtension}`;
  const destinationPath = path.join(getWallpaperImagesDir(), fileName);

  await fs.mkdir(getWallpaperImagesDir(), { recursive: true });
  await fs.copyFile(sourcePath, destinationPath);

  const settings = await readSettings();
  settings.wallpaper = {
    enabled: true,
    source: "local",
    localFileName: fileName,
    localOriginalName: path.basename(sourcePath)
  };
  await writeSettings(settings);

  return {
    cancelled: false,
    settings: normalizeWallpaperSettings(settings.wallpaper)
  };
}

function getDictionaryPaths() {
  const appDataPath = path.join(app.getPath("userData"), "ecdict.csv");
  const bundledDataRoot = app.isPackaged
    ? path.join(process.resourcesPath, "data")
    : path.join(__dirname, "..", "data");

  return [
    appDataPath,
    path.join(bundledDataRoot, "ecdict.csv"),
    path.join(bundledDataRoot, "ecdict.mini.csv")
  ];
}

async function readWordbook() {
  try {
    const raw = await fs.readFile(getWordbookPath(), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.entries) ? parsed : { version: 1, entries: [] };
  } catch {
    return { version: 1, entries: [] };
  }
}

async function writeWordbook(wordbook) {
  await fs.mkdir(path.dirname(getWordbookPath()), { recursive: true });
  await fs.writeFile(getWordbookPath(), JSON.stringify(wordbook, null, 2), "utf8");
}

function createEmptyArtifactsStore() {
  return {
    version: 1,
    articles: [],
    words: [],
    excerpts: [],
    aiThreads: [],
    articleSourceTexts: [],
    articleIndexes: []
  };
}

async function readArtifactsStore() {
  if (artifactsCache) {
    return artifactsCache;
  }

  try {
    const raw = await fs.readFile(getArtifactsPath(), "utf8");
    const parsed = JSON.parse(raw);
    artifactsCache = {
      ...createEmptyArtifactsStore(),
      ...parsed,
      articles: Array.isArray(parsed.articles) ? parsed.articles : [],
      words: Array.isArray(parsed.words) ? parsed.words : [],
      excerpts: Array.isArray(parsed.excerpts) ? parsed.excerpts : [],
      aiThreads: Array.isArray(parsed.aiThreads) ? parsed.aiThreads : [],
      articleSourceTexts: Array.isArray(parsed.articleSourceTexts) ? parsed.articleSourceTexts : [],
      articleIndexes: Array.isArray(parsed.articleIndexes) ? parsed.articleIndexes : []
    };
  } catch {
    artifactsCache = createEmptyArtifactsStore();
  }

  return artifactsCache;
}

async function writeArtifactsStore(store) {
  artifactsCache = store;
  await fs.mkdir(path.dirname(getArtifactsPath()), { recursive: true });
  await fs.writeFile(getArtifactsPath(), JSON.stringify(store, null, 2), "utf8");
}

function createId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeArticleUrl(value) {
  try {
    const url = new URL(String(value || ""));
    url.hash = "";

    for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"]) {
      url.searchParams.delete(key);
    }

    return url.toString();
  } catch {
    return String(value || "").trim();
  }
}

function getSiteName(value) {
  try {
    return new URL(value).host;
  } catch {
    return "";
  }
}

function createArticleImageLocalUrl(article) {
  const fileName = article?.imageFileName || (article?.imagePath ? path.basename(article.imagePath) : "");

  return fileName ? `${ARTICLE_IMAGE_PROTOCOL}://article/${encodeURIComponent(fileName)}` : "";
}

function createArticleFaviconLocalUrl(article) {
  const fileName = article?.faviconFileName || (article?.faviconPath ? path.basename(article.faviconPath) : "");

  return fileName ? `${ARTICLE_IMAGE_PROTOCOL}://favicon/${encodeURIComponent(fileName)}` : "";
}

function toRendererArticle(store, article) {
  if (!article) {
    return null;
  }

  return {
    ...article,
    imageLocalUrl: createArticleImageLocalUrl(article),
    faviconLocalUrl: createArticleFaviconLocalUrl(article),
    counts: getArticleCounts(store, article.id)
  };
}

function articleHasArtifacts(store, articleId) {
  return store.words.some((item) => item.articleId === articleId) ||
    store.excerpts.some((item) => item.articleId === articleId) ||
    store.aiThreads.some((item) => item.articleId === articleId) ||
    store.articleIndexes.some((item) => item.articleId === articleId);
}

function isHttpUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function hashText(value) {
  return crypto.createHash("sha1").update(String(value || "")).digest("hex").slice(0, 16);
}

function hashSourceText(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function extensionFromImageType(contentType, imageUrl) {
  const type = String(contentType || "").split(";")[0].trim().toLowerCase();
  const typeExtensions = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/svg+xml": "svg",
    "image/x-icon": "ico",
    "image/vnd.microsoft.icon": "ico"
  };

  if (typeExtensions[type]) {
    return typeExtensions[type];
  }

  try {
    const ext = path.extname(new URL(imageUrl).pathname).replace(".", "").toLowerCase();

    if (["jpg", "jpeg", "png", "webp", "gif", "avif", "svg", "ico"].includes(ext)) {
      return ext === "jpeg" ? "jpg" : ext;
    }
  } catch {
    return "";
  }

  return "";
}

async function articleImageFileExists(article) {
  const fileName = article?.imageFileName || (article?.imagePath ? path.basename(article.imagePath) : "");

  if (!fileName) {
    return false;
  }

  return pathExists(path.join(getArticleImagesDir(), fileName));
}

async function articleFaviconFileExists(article) {
  const fileName = article?.faviconFileName || (article?.faviconPath ? path.basename(article.faviconPath) : "");

  if (!fileName) {
    return false;
  }

  return pathExists(path.join(getArticleFaviconsDir(), fileName));
}

async function fetchImageWithBrowserSession(imageUrl, sourceUrl, signal) {
  const headers = {
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
  };
  const options = {
    headers,
    referrer: sourceUrl || undefined,
    signal
  };

  if (browserView?.webContents?.session?.fetch) {
    return browserView.webContents.session.fetch(imageUrl, options);
  }

  return fetch(imageUrl, {
    headers: {
      ...headers,
      Referer: sourceUrl || ""
    },
    signal
  });
}

async function downloadArticleFavicon(article, faviconUrl) {
  if (!article?.id || !isHttpUrl(faviconUrl)) {
    return;
  }

  if (article.favicon === faviconUrl && await articleFaviconFileExists(article)) {
    return;
  }

  if (articleFaviconDownloads.has(article.id)) {
    return;
  }

  articleFaviconDownloads.add(article.id);

  try {
    const response = await fetchImageWithBrowserSession(faviconUrl, article.url);

    if (!response.ok) {
      return;
    }

    const contentLength = Number(response.headers.get("content-length"));

    if (Number.isFinite(contentLength) && contentLength > MAX_ARTICLE_FAVICON_BYTES) {
      return;
    }

    const contentType = response.headers.get("content-type") || "";
    const extension = extensionFromImageType(contentType, faviconUrl);

    if (!extension) {
      return;
    }

    const arrayBuffer = await response.arrayBuffer();

    if (arrayBuffer.byteLength > MAX_ARTICLE_FAVICON_BYTES) {
      return;
    }

    const faviconFileName = `${article.id}-${hashText(faviconUrl)}.${extension}`;
    const faviconPath = path.join(getArticleFaviconsDir(), faviconFileName);
    await fs.mkdir(getArticleFaviconsDir(), { recursive: true });
    await fs.writeFile(faviconPath, Buffer.from(arrayBuffer));

    const store = await readArtifactsStore();
    const current = findArticle(store, article.id);

    if (!current || current.favicon !== faviconUrl) {
      return;
    }

    current.faviconFileName = faviconFileName;
    current.faviconPath = faviconPath;
    current.faviconMime = contentType.split(";")[0].trim().toLowerCase();
    current.faviconCapturedAt = Date.now();
    await writeArtifactsStore(store);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("artifacts:changed", {
        articleId: current.id
      });
    }
  } catch {
    // Favicon capture is opportunistic.
  } finally {
    articleFaviconDownloads.delete(article.id);
  }
}

async function downloadArticleImage(article, imageUrl) {
  if (!article?.id || !isHttpUrl(imageUrl)) {
    return;
  }

  if (article.imageUrl === imageUrl && await articleImageFileExists(article)) {
    return;
  }

  if (articleImageDownloads.has(article.id)) {
    return;
  }

  articleImageDownloads.add(article.id);

  try {
    const response = await fetchImageWithBrowserSession(imageUrl, article.url);

    if (!response.ok) {
      return;
    }

    const contentLength = Number(response.headers.get("content-length"));

    if (Number.isFinite(contentLength) && contentLength > MAX_ARTICLE_IMAGE_BYTES) {
      return;
    }

    const contentType = response.headers.get("content-type") || "";
    const extension = extensionFromImageType(contentType, imageUrl);

    if (!extension) {
      return;
    }

    const arrayBuffer = await response.arrayBuffer();

    if (arrayBuffer.byteLength > MAX_ARTICLE_IMAGE_BYTES) {
      return;
    }

    const imageFileName = `${article.id}-${hashText(imageUrl)}.${extension}`;
    const imagePath = path.join(getArticleImagesDir(), imageFileName);
    await fs.mkdir(getArticleImagesDir(), { recursive: true });
    await fs.writeFile(imagePath, Buffer.from(arrayBuffer));

    const store = await readArtifactsStore();
    const current = findArticle(store, article.id);

    if (!current || current.imageUrl !== imageUrl) {
      return;
    }

    current.imageFileName = imageFileName;
    current.imagePath = imagePath;
    current.imageMime = contentType.split(";")[0].trim().toLowerCase();
    current.imageCapturedAt = Date.now();
    await writeArtifactsStore(store);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("artifacts:changed", {
        articleId: current.id
      });
    }
  } catch {
    // Image capture is opportunistic; reading artifacts should never fail because a thumbnail did.
  } finally {
    articleImageDownloads.delete(article.id);
  }
}

async function queueMissingArticleMediaDownloads(store) {
  const articles = store.articles
    .filter((article) => articleHasArtifacts(store, article.id))
    .slice(0, 40);

  for (const article of articles) {
    if (article.favicon && !(await articleFaviconFileExists(article))) {
      void downloadArticleFavicon(article, article.favicon);
    }

    if (article.imageUrl && !(await articleImageFileExists(article))) {
      void downloadArticleImage(article, article.imageUrl);
    }
  }
}

function collectBrowserArticleMetadata() {
  function normalizeText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function resolveUrl(value) {
    try {
      const url = new URL(String(value || "").trim(), document.baseURI);

      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.href;
      }
    } catch {
      return "";
    }

    return "";
  }

  function metaContent(selectors) {
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      const content = element?.getAttribute("content") || element?.getAttribute("href");

      if (content) {
        return normalizeText(content);
      }
    }

    return "";
  }

  function pickFavicon() {
    const links = Array.from(document.querySelectorAll("link[rel][href]"))
      .filter((link) => {
        const rel = String(link.getAttribute("rel") || "").toLowerCase();
        return rel.includes("icon") || rel.includes("apple-touch-icon");
      })
      .map((link, index) => {
        const sizes = String(link.getAttribute("sizes") || "");
        const numericSize = Math.max(...sizes.split(/\s+/).map((item) => Number(item.split("x")[0])).filter(Number.isFinite), 0);
        const rel = String(link.getAttribute("rel") || "").toLowerCase();

        return {
          href: resolveUrl(link.getAttribute("href")),
          score: numericSize + (rel.includes("apple") ? 16 : 0) + index / 1000
        };
      })
      .filter((item) => item.href)
      .sort((a, b) => b.score - a.score);

    return links[0]?.href || resolveUrl("/favicon.ico");
  }

  function pickImageFromMeta() {
    return resolveUrl(metaContent([
      'meta[property="og:image:secure_url"]',
      'meta[property="og:image"]',
      'meta[name="og:image"]',
      'meta[name="twitter:image"]',
      'meta[property="twitter:image"]',
      'link[rel="image_src"]'
    ]));
  }

  function pickImageFromDom() {
    const scopedImages = Array.from(document.querySelectorAll("article img, main img, [role='main'] img, img"));
    const candidates = [];

    scopedImages.forEach((image, index) => {
      if (!(image instanceof HTMLImageElement)) {
        return;
      }

      const source = resolveUrl(image.currentSrc || image.src || image.getAttribute("src"));

      if (!source || /\.(svg)(?:[?#].*)?$/i.test(source)) {
        return;
      }

      const rect = image.getBoundingClientRect();
      const naturalWidth = image.naturalWidth || image.width || rect.width;
      const naturalHeight = image.naturalHeight || image.height || rect.height;

      if (naturalWidth < 220 || naturalHeight < 120) {
        return;
      }

      const inReadableRoot = image.closest("article, main, [role='main']");
      const area = naturalWidth * naturalHeight;
      const verticalPenalty = Math.max(0, rect.top) / 80;

      candidates.push({
        source,
        score: (inReadableRoot ? 120000 : 0) + area - verticalPenalty - index
      });
    });

    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]?.source || "";
  }

  return {
    url: window.location.href,
    title: normalizeText(document.title),
    siteName: normalizeText(metaContent([
      'meta[property="og:site_name"]',
      'meta[name="application-name"]'
    ])),
    favicon: pickFavicon(),
    imageUrl: pickImageFromMeta() || pickImageFromDom()
  };
}

function collectBrowserImageCandidates() {
  const candidates = new Map();

  function resolveUrl(value) {
    try {
      const url = new URL(String(value || "").trim(), document.baseURI);

      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.href;
      }
    } catch {
      return "";
    }

    return "";
  }

  function addCandidate(value, metadata = {}) {
    const url = resolveUrl(value);

    if (!url) {
      return;
    }

    const width = Number(metadata.width) || 0;
    const height = Number(metadata.height) || 0;
    const score = Number(metadata.score) || 0;
    const existing = candidates.get(url);

    if (!existing || score > existing.score) {
      candidates.set(url, {
        url,
        width: Math.max(width, existing?.width || 0),
        height: Math.max(height, existing?.height || 0),
        alt: String(metadata.alt || existing?.alt || "").trim(),
        score
      });
    }
  }

  function largestSrcsetUrl(value) {
    return String(value || "")
      .split(",")
      .map((item) => {
        const parts = item.trim().split(/\s+/);
        const descriptor = parts[1] || "1x";
        return {
          url: parts[0] || "",
          score: Number.parseFloat(descriptor) || 1
        };
      })
      .sort((a, b) => b.score - a.score)[0]?.url || "";
  }

  const metaSelectors = [
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="og:image"]',
    'meta[name="twitter:image"]',
    'meta[property="twitter:image"]',
    'link[rel="image_src"]'
  ];

  metaSelectors.forEach((selector, index) => {
    const element = document.querySelector(selector);
    addCandidate(element?.getAttribute("content") || element?.getAttribute("href"), {
      score: 2000000 - index
    });
  });

  Array.from(document.querySelectorAll("img")).forEach((image, index) => {
    if (!(image instanceof HTMLImageElement)) {
      return;
    }

    const rect = image.getBoundingClientRect();
    const width = image.naturalWidth || image.width || rect.width || 0;
    const height = image.naturalHeight || image.height || rect.height || 0;
    const readableBonus = image.closest("article, main, [role='main']") ? 1000000 : 0;
    const score = readableBonus + width * height - index;
    const metadata = { width, height, alt: image.alt, score };

    addCandidate(image.currentSrc, metadata);
    addCandidate(image.getAttribute("src"), metadata);
    addCandidate(largestSrcsetUrl(image.getAttribute("srcset")), metadata);

    for (const attribute of ["data-src", "data-original", "data-lazy-src", "data-url"]) {
      addCandidate(image.getAttribute(attribute), metadata);
    }

    addCandidate(largestSrcsetUrl(image.getAttribute("data-srcset")), metadata);
  });

  Array.from(document.querySelectorAll("picture source, source[srcset]")).forEach((source, index) => {
    const image = source.parentElement?.querySelector("img");
    addCandidate(largestSrcsetUrl(source.getAttribute("srcset")), {
      width: image?.naturalWidth || image?.width || 0,
      height: image?.naturalHeight || image?.height || 0,
      alt: image?.alt || "",
      score: 500000 - index
    });
  });

  Array.from(document.querySelectorAll("video[poster]")).forEach((video, index) => {
    addCandidate(video.getAttribute("poster"), { score: 400000 - index });
  });

  Array.from(document.querySelectorAll("[style*='background'], [style*='url(']")).forEach((element, index) => {
    const style = element.getAttribute("style") || "";
    const urlPattern = /url\((['"]?)(.*?)\1\)/gi;
    let match;

    while ((match = urlPattern.exec(style)) !== null) {
      addCandidate(match[2], { score: 100000 - index });
    }
  });

  return Array.from(candidates.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 120);
}

function getHtmlAttribute(tag, name) {
  const match = String(tag || "").match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return decodeHtmlEntities(match?.[1] || match?.[2] || match?.[3] || "");
}

function getLargestSrcsetUrl(value) {
  return String(value || "")
    .split(",")
    .map((item) => {
      const parts = item.trim().split(/\s+/);
      return {
        url: parts[0] || "",
        score: Number.parseFloat(parts[1] || "1") || 1
      };
    })
    .sort((a, b) => b.score - a.score)[0]?.url || "";
}

function extractArticleImageCandidatesFromHtml(html, articleUrl) {
  const candidates = new Map();

  function addCandidate(value, metadata = {}) {
    try {
      const url = new URL(decodeHtmlEntities(value), articleUrl);

      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return;
      }

      const score = Number(metadata.score) || 0;
      const existing = candidates.get(url.href);

      if (!existing || score > existing.score) {
        candidates.set(url.href, {
          url: url.href,
          width: Number(metadata.width) || existing?.width || 0,
          height: Number(metadata.height) || existing?.height || 0,
          alt: String(metadata.alt || existing?.alt || "").trim(),
          score
        });
      }
    } catch {
      // Ignore malformed candidate URLs.
    }
  }

  const metaTags = String(html || "").match(/<(?:meta|link)\b[^>]*>/gi) || [];
  metaTags.forEach((tag, index) => {
    const key = `${getHtmlAttribute(tag, "property")} ${getHtmlAttribute(tag, "name")} ${getHtmlAttribute(tag, "rel")}`.toLowerCase();

    if (key.includes("og:image") || key.includes("twitter:image") || key.includes("image_src")) {
      addCandidate(getHtmlAttribute(tag, "content") || getHtmlAttribute(tag, "href"), {
        score: 2000000 - index
      });
    }
  });

  const imageTags = String(html || "").match(/<(?:img|source|video)\b[^>]*>/gi) || [];
  imageTags.forEach((tag, index) => {
    const width = Number.parseFloat(getHtmlAttribute(tag, "width")) || 0;
    const height = Number.parseFloat(getHtmlAttribute(tag, "height")) || 0;
    const metadata = {
      width,
      height,
      alt: getHtmlAttribute(tag, "alt"),
      score: width * height - index
    };

    for (const attribute of ["src", "data-src", "data-original", "data-lazy-src", "data-url"]) {
      addCandidate(getHtmlAttribute(tag, attribute), metadata);
    }

    addCandidate(getHtmlAttribute(tag, "poster"), metadata);
    addCandidate(getLargestSrcsetUrl(getHtmlAttribute(tag, "srcset")), metadata);
    addCandidate(getLargestSrcsetUrl(getHtmlAttribute(tag, "data-srcset")), metadata);
  });

  return Array.from(candidates.values()).sort((a, b) => b.score - a.score).slice(0, 120);
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results.filter(Boolean);
}

async function cacheArticleCoverCandidate(article, candidate) {
  if (!article?.id || !isHttpUrl(candidate?.url)) {
    return null;
  }

  const candidateHash = hashText(candidate.url);
  const existingNames = ["jpg", "png", "webp", "gif", "avif", "svg", "ico"]
    .map((extension) => `cover-option-${article.id}-${candidateHash}.${extension}`);

  for (const fileName of existingNames) {
    if (await pathExists(path.join(getArticleImagesDir(), fileName))) {
      return {
        id: candidateHash,
        url: candidate.url,
        localUrl: `${ARTICLE_IMAGE_PROTOCOL}://article/${encodeURIComponent(fileName)}`,
        fileName,
        mime: "",
        width: Number(candidate.width) || 0,
        height: Number(candidate.height) || 0,
        alt: candidate.alt || ""
      };
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetchImageWithBrowserSession(candidate.url, article.url, controller.signal);

    if (!response.ok) {
      return null;
    }

    const contentLength = Number(response.headers.get("content-length"));

    if (Number.isFinite(contentLength) && contentLength > MAX_ARTICLE_IMAGE_BYTES) {
      return null;
    }

    const contentType = response.headers.get("content-type") || "";

    if (contentType && !/^image\//i.test(contentType) && !/^application\/octet-stream/i.test(contentType)) {
      return null;
    }

    const extension = extensionFromImageType(contentType, candidate.url);

    if (!extension) {
      return null;
    }

    const arrayBuffer = await response.arrayBuffer();

    if (arrayBuffer.byteLength > MAX_ARTICLE_IMAGE_BYTES) {
      return null;
    }

    const fileName = `cover-option-${article.id}-${candidateHash}.${extension}`;
    const imagePath = path.join(getArticleImagesDir(), fileName);
    await fs.mkdir(getArticleImagesDir(), { recursive: true });
    await fs.writeFile(imagePath, Buffer.from(arrayBuffer));

    return {
      id: candidateHash,
      url: candidate.url,
      localUrl: `${ARTICLE_IMAGE_PROTOCOL}://article/${encodeURIComponent(fileName)}`,
      fileName,
      mime: contentType.split(";")[0].trim().toLowerCase(),
      width: Number(candidate.width) || 0,
      height: Number(candidate.height) || 0,
      alt: candidate.alt || ""
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function getArticleCoverCandidates(articleId) {
  const store = await readArtifactsStore();
  const article = findArticle(store, articleId);

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  let rawCandidates = [];

  if (isCurrentBrowserUrl(article.url) && browserView && !browserView.webContents.isDestroyed()) {
    try {
      rawCandidates = await browserView.webContents.executeJavaScript(
        `(${collectBrowserImageCandidates.toString()})()`,
        true
      );
    } catch {
      const html = await fetchArticleHtml(article.url);
      rawCandidates = extractArticleImageCandidatesFromHtml(html, article.url);
    }
  } else {
    const html = await fetchArticleHtml(article.url);
    rawCandidates = extractArticleImageCandidatesFromHtml(html, article.url);
  }

  const orderedCandidates = [];
  const seen = new Set();

  for (const candidate of [
    ...(article.imageUrl ? [{ url: article.imageUrl, score: Number.MAX_SAFE_INTEGER }] : []),
    ...rawCandidates
  ]) {
    if (!candidate?.url || seen.has(candidate.url)) {
      continue;
    }

    seen.add(candidate.url);
    orderedCandidates.push(candidate);

    if (orderedCandidates.length >= MAX_ARTICLE_COVER_CANDIDATES) {
      break;
    }
  }

  return mapWithConcurrency(
    orderedCandidates,
    ARTICLE_COVER_DOWNLOAD_CONCURRENCY,
    (candidate) => cacheArticleCoverCandidate(article, candidate)
  );
}

async function setArticleCover(payload = {}) {
  const articleId = truncatePayloadText(payload.articleId, 160);
  const imageUrl = truncatePayloadText(payload.imageUrl, 2000);
  const fileName = truncatePayloadText(payload.fileName, 320);
  const mime = truncatePayloadText(payload.mime, 120);

  if (!articleId || !isHttpUrl(imageUrl) || !fileName || fileName !== path.basename(fileName)) {
    throw new Error("ARTICLE_COVER_INVALID");
  }

  if (!fileName.startsWith(`cover-option-${articleId}-`)) {
    throw new Error("ARTICLE_COVER_INVALID");
  }

  const imagePath = path.resolve(path.join(getArticleImagesDir(), fileName));
  const imagesDir = path.resolve(getArticleImagesDir());

  if (!imagePath.startsWith(`${imagesDir}${path.sep}`) || !(await pathExists(imagePath))) {
    throw new Error("ARTICLE_COVER_FILE_MISSING");
  }

  const store = await readArtifactsStore();
  const article = findArticle(store, articleId);

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  article.imageUrl = imageUrl;
  article.imageFileName = fileName;
  article.imagePath = imagePath;
  article.imageMime = mime;
  article.imageCapturedAt = Date.now();
  article.imageIsManual = true;
  await writeArtifactsStore(store);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("artifacts:changed", { articleId });
  }

  return toRendererArticle(store, article);
}

async function collectArticleMetadataForBrowser(extraMetadata = {}) {
  if (!browserView || browserView.webContents.isDestroyed()) {
    return extraMetadata;
  }

  try {
    const metadata = await browserView.webContents.executeJavaScript(
      `(${collectBrowserArticleMetadata.toString()})()`,
      true
    );
    const definedExtraMetadata = Object.fromEntries(
      Object.entries(extraMetadata).filter(([, value]) => value !== undefined && value !== "")
    );

    return {
      ...metadata,
      ...definedExtraMetadata
    };
  } catch {
    return extraMetadata;
  }
}

async function ensureArticle(url, metadata = {}) {
  const normalizedUrl = normalizeArticleUrl(url);

  if (!normalizedUrl || !/^https?:\/\//.test(normalizedUrl)) {
    return null;
  }

  const store = await readArtifactsStore();
  const now = Date.now();
  let article = store.articles.find((item) => item.normalizedUrl === normalizedUrl);

  if (article) {
    const nextImageUrl = article.imageIsManual ? article.imageUrl || "" : metadata.imageUrl || article.imageUrl || "";
    const nextFavicon = metadata.favicon || article.favicon || "";

    article.url = url || article.url;
    article.title = metadata.title || article.title || getSiteName(url);
    article.siteName = metadata.siteName || article.siteName || getSiteName(url);
    if (metadata.favicon && metadata.favicon !== article.favicon) {
      article.faviconFileName = "";
      article.faviconPath = "";
      article.faviconMime = "";
      article.faviconCapturedAt = 0;
    }
    article.favicon = nextFavicon;
    if (!article.imageIsManual && metadata.imageUrl && metadata.imageUrl !== article.imageUrl) {
      article.imageFileName = "";
      article.imagePath = "";
      article.imageMime = "";
      article.imageCapturedAt = 0;
    }
    article.imageUrl = nextImageUrl;
    article.lastOpenedAt = now;
  } else {
    article = {
      id: createId("article"),
      url,
      normalizedUrl,
      title: metadata.title || getSiteName(url) || url,
      siteName: metadata.siteName || getSiteName(url),
      favicon: metadata.favicon || "",
      faviconFileName: "",
      faviconPath: "",
      faviconMime: "",
      faviconCapturedAt: 0,
      imageUrl: metadata.imageUrl || "",
      imageFileName: "",
      imagePath: "",
      imageMime: "",
      imageCapturedAt: 0,
      imageIsManual: false,
      createdAt: now,
      lastOpenedAt: now,
      collectionIds: []
    };
    store.articles.unshift(article);
  }

  await writeArtifactsStore(store);
  return article;
}

function findArticleByUrl(store, url) {
  const normalizedUrl = normalizeArticleUrl(url);

  if (!normalizedUrl) {
    return null;
  }

  return store.articles.find((item) => item.normalizedUrl === normalizedUrl) || null;
}

function isCurrentBrowserUrl(url) {
  if (!browserView || browserView.webContents.isDestroyed()) {
    return false;
  }

  return normalizeArticleUrl(browserView.webContents.getURL()) === normalizeArticleUrl(url);
}

async function createOrUpdateArticleForArtifact(url, metadata = {}) {
  const pageMetadata = isCurrentBrowserUrl(url)
    ? await collectArticleMetadataForBrowser(metadata)
    : metadata;
  const article = await ensureArticle(url, {
    title: pageMetadata.title || metadata.title,
    siteName: pageMetadata.siteName || metadata.siteName || getSiteName(url),
    favicon: pageMetadata.favicon || metadata.favicon,
    imageUrl: pageMetadata.imageUrl || metadata.imageUrl
  });

  if (article?.imageUrl) {
    void downloadArticleImage(article, article.imageUrl);
  }

  if (article?.favicon) {
    void downloadArticleFavicon(article, article.favicon);
  }

  return article;
}

function getArticleCounts(store, articleId) {
  return {
    words: store.words.filter((item) => item.articleId === articleId).length,
    excerpts: store.excerpts.filter((item) => item.articleId === articleId).length,
    aiThreads: store.aiThreads.filter((item) => item.articleId === articleId).length
  };
}

function enrichArticles(store) {
  return store.articles
    .slice()
    .filter((article) => articleHasArtifacts(store, article.id))
    .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
    .map((article) => toRendererArticle(store, article));
}

function findArticle(store, articleId) {
  return store.articles.find((article) => article.id === articleId) || null;
}

function withArticle(store, item) {
  return {
    ...item,
    article: toRendererArticle(store, findArticle(store, item.articleId))
  };
}

function createArtifactsSnapshot(store, articleId = "") {
  const currentArticle = articleId ? findArticle(store, articleId) : null;

  return {
    articles: enrichArticles(store),
    words: store.words.slice().sort((a, b) => b.createdAt - a.createdAt).map((item) => withArticle(store, item)),
    excerpts: store.excerpts.slice().sort((a, b) => b.createdAt - a.createdAt).map((item) => withArticle(store, item)),
    aiThreads: store.aiThreads.slice().sort((a, b) => b.updatedAt - a.updatedAt).map((item) => withArticle(store, item)),
    currentArticle: toRendererArticle(store, currentArticle),
    currentArticleIndex: currentArticle ? findArticleIndex(store, currentArticle.id) : null,
    currentArticleArtifacts: currentArticle
      ? {
          words: store.words.filter((item) => item.articleId === currentArticle.id).sort((a, b) => b.createdAt - a.createdAt),
          excerpts: store.excerpts.filter((item) => item.articleId === currentArticle.id).sort((a, b) => b.createdAt - a.createdAt),
          aiThreads: store.aiThreads.filter((item) => item.articleId === currentArticle.id).sort((a, b) => b.updatedAt - a.updatedAt)
        }
      : {
          words: [],
          excerpts: [],
          aiThreads: []
        }
  };
}

function findArticleSourceText(store, articleId) {
  return store.articleSourceTexts.find((item) => item.articleId === articleId) || null;
}

function findArticleIndex(store, articleId) {
  return store.articleIndexes.find((item) => item.articleId === articleId) || null;
}

function saveArticleSourceTextRecord(store, article, extracted) {
  const now = Date.now();
  const existing = findArticleSourceText(store, article.id);
  const record = {
    id: existing?.id || createId("source"),
    articleId: article.id,
    url: extracted.url || article.url,
    title: extracted.title || article.title,
    siteName: extracted.siteName || article.siteName || getSiteName(article.url),
    readableText: extracted.readableText,
    textLength: extracted.textLength,
    textHash: extracted.textHash || hashSourceText(extracted.readableText),
    extractionMethod: extracted.extractionMethod || "unknown",
    extractionQuality: extracted.extractionQuality || "low",
    extractionNote: extracted.extractionNote || "",
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };

  if (existing) {
    Object.assign(existing, record);
    return existing;
  }

  store.articleSourceTexts.unshift(record);
  return record;
}

function saveArticleIndexRecord(store, nextIndex) {
  const existingIndex = store.articleIndexes.findIndex((item) => item.articleId === nextIndex.articleId);

  if (existingIndex >= 0) {
    store.articleIndexes[existingIndex] = {
      ...store.articleIndexes[existingIndex],
      ...nextIndex,
      id: store.articleIndexes[existingIndex].id,
      updatedAt: Date.now()
    };
    return store.articleIndexes[existingIndex];
  }

  store.articleIndexes.unshift(nextIndex);
  return nextIndex;
}

function updateArticleIndexRecord(store, articleId, patch) {
  const existing = findArticleIndex(store, articleId);
  const now = Date.now();
  const nextIndex = existing
    ? {
        ...existing,
        ...patch,
        updatedAt: now
      }
    : {
        id: createId("index"),
        articleId,
        status: "pending",
        articleKind: "general",
        sourceTextId: "",
        entities: [],
        markdown: "",
        contentNodes: [],
        qaMarkdown: "",
        createdAt: now,
        updatedAt: now,
        ...patch
      };

  return saveArticleIndexRecord(store, nextIndex);
}

function createArticleDetail(store, articleId) {
  const article = findArticle(store, articleId);

  if (!article) {
    return null;
  }

  const sourceText = findArticleSourceText(store, articleId);

  return {
    article: toRendererArticle(store, article),
    isIndexing: articleIndexTasks.has(articleId),
    sourceText: sourceText
      ? {
          ...sourceText,
          readableText: ""
        }
      : null,
    index: findArticleIndex(store, articleId),
    artifacts: {
      words: store.words.filter((item) => item.articleId === articleId).sort((a, b) => b.createdAt - a.createdAt),
      excerpts: store.excerpts.filter((item) => item.articleId === articleId).sort((a, b) => b.createdAt - a.createdAt),
      aiThreads: store.aiThreads.filter((item) => item.articleId === articleId).sort((a, b) => b.updatedAt - a.updatedAt)
    }
  };
}

function normalizeReadableLine(value) {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function uniqueReadableLines(lines) {
  const result = [];
  let previous = "";

  for (const line of lines.map(normalizeReadableLine).filter(Boolean)) {
    if (line === previous) {
      continue;
    }

    previous = line;
    result.push(line);
  }

  return result;
}

function decodeHtmlEntities(value) {
  const namedEntities = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
    nbsp: " "
  };

  return String(value || "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (_match, entity) => {
    const lower = String(entity).toLowerCase();

    if (lower[0] === "#") {
      const radix = lower[1] === "x" ? 16 : 10;
      const codePoint = Number.parseInt(lower.slice(radix === 16 ? 2 : 1), radix);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : "";
    }

    return namedEntities[lower] || "";
  });
}

function stripHtmlTags(value) {
  return decodeHtmlEntities(String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim());
}

function extractTitleFromHtml(html, fallbackTitle = "") {
  const titleMatch = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return stripHtmlTags(titleMatch?.[1] || fallbackTitle);
}

function extractReadableTextFromHtml(html, article) {
  const withoutNoise = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(nav|header|footer|aside|form|button)\b[\s\S]*?<\/\1>/gi, " ");
  const articleMatch = withoutNoise.match(/<article\b[\s\S]*?<\/article>/i);
  const mainMatch = withoutNoise.match(/<main\b[\s\S]*?<\/main>/i);
  const bodyMatch = withoutNoise.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const scope = articleMatch?.[0] || mainMatch?.[0] || bodyMatch?.[1] || withoutNoise;
  const lineMatches = scope.match(/<(h[1-6]|p|li|blockquote|pre|figcaption|td|th)\b[^>]*>[\s\S]*?<\/\1>/gi) || [];
  const lines = lineMatches.map((segment) => {
    const tag = segment.match(/^<([a-z0-9]+)/i)?.[1]?.toLowerCase() || "";
    const text = stripHtmlTags(segment);

    if (!text) {
      return "";
    }

    if (/^h[1-6]$/.test(tag)) {
      return `${"#".repeat(Number(tag[1]))} ${text}`;
    }

    if (tag === "li") {
      return `- ${text}`;
    }

    if (tag === "blockquote") {
      return `> ${text}`;
    }

    return text;
  });
  let readableText = uniqueReadableLines(lines).join("\n\n");

  if (!readableText) {
    readableText = stripHtmlTags(scope);
  }

  const title = extractTitleFromHtml(withoutNoise, article.title);

  return buildExtractedReadableText({
    url: article.url,
    title,
    siteName: article.siteName || getSiteName(article.url),
    readableText,
    extractionMethod: "dom",
    extractionNote: articleMatch ? "Extracted from fetched article HTML." : "Extracted from fetched HTML with conservative fallback."
  });
}

function buildExtractedReadableText(payload) {
  const readableText = normalizeReadableLine(payload.readableText);
  const textLength = readableText.length;
  const extractionQuality = textLength > 1200 ? "high" : textLength > 420 ? "medium" : "low";

  return {
    title: payload.title || "",
    siteName: payload.siteName || "",
    url: payload.url || "",
    readableText,
    textLength,
    textHash: hashSourceText(readableText),
    extractionMethod: payload.extractionMethod || "unknown",
    extractionQuality,
    extractionNote: payload.extractionNote || ""
  };
}

function collectBrowserReadableText() {
  function normalizeText(text) {
    return String(text || "")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function metaContent(selectors) {
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      const content = element?.getAttribute("content");

      if (content) {
        return normalizeText(content);
      }
    }

    return "";
  }

  function isVisible(element) {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();

    return style.display !== "none" &&
      style.visibility !== "hidden" &&
      rect.width > 0 &&
      rect.height > 0;
  }

  function rootScore(element) {
    const textLength = normalizeText(element.innerText || element.textContent || "").length;
    const noisy = element.querySelectorAll("nav, header, footer, aside, form, button, [role='navigation']").length;
    const articleBonus = element.tagName.toLowerCase() === "article" ? 1200 : 0;
    const mainBonus = element.tagName.toLowerCase() === "main" || element.getAttribute("role") === "main" ? 700 : 0;

    return textLength + articleBonus + mainBonus - noisy * 180;
  }

  const candidates = Array.from(document.querySelectorAll("article, main, [role='main'], body"))
    .filter((element) => element instanceof HTMLElement)
    .sort((a, b) => rootScore(b) - rootScore(a));
  const root = candidates[0] || document.body;
  const elements = Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, figcaption, td, th"))
    .filter((element) => element instanceof HTMLElement && isVisible(element));
  const lines = [];

  for (const element of elements) {
    if (element.closest("nav, header, footer, aside, form, button, [role='navigation'], [aria-hidden='true']")) {
      continue;
    }

    const tag = element.tagName.toLowerCase();
    const text = normalizeText(element.innerText || element.textContent || "");

    if (!text || text.length < 2) {
      continue;
    }

    if (/^h[1-6]$/.test(tag)) {
      lines.push(`${"#".repeat(Number(tag[1]))} ${text}`);
    } else if (tag === "li") {
      lines.push(`- ${text}`);
    } else if (tag === "blockquote") {
      lines.push(`> ${text}`);
    } else {
      lines.push(text);
    }
  }

  let readableText = lines
    .map(normalizeText)
    .filter(Boolean)
    .filter((line, index, allLines) => index === 0 || line !== allLines[index - 1])
    .join("\n\n");

  if (!readableText) {
    readableText = normalizeText(root.innerText || root.textContent || "");
  }

  return {
    url: window.location.href,
    title: normalizeText(document.title),
    siteName: metaContent([
      'meta[property="og:site_name"]',
      'meta[name="application-name"]'
    ]),
    readableText,
    extractionMethod: "dom",
    extractionNote: "Extracted from the currently open webview DOM."
  };
}

async function fetchArticleHtml(url) {
  const headers = {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
  };
  const response = browserView?.webContents?.session?.fetch
    ? await browserView.webContents.session.fetch(url, { headers })
    : await fetch(url, { headers });

  if (!response.ok) {
    throw new Error(`ARTICLE_FETCH_FAILED:${response.status}`);
  }

  return response.text();
}

async function extractArticleReadableText(article) {
  if (!article?.url) {
    throw new Error("ARTICLE_MISSING");
  }

  if (isCurrentBrowserUrl(article.url) && browserView && !browserView.webContents.isDestroyed()) {
    const extracted = await browserView.webContents.executeJavaScript(
      `(${collectBrowserReadableText.toString()})()`,
      true
    );

    return buildExtractedReadableText({
      ...extracted,
      title: extracted.title || article.title,
      siteName: extracted.siteName || article.siteName || getSiteName(article.url)
    });
  }

  const html = await fetchArticleHtml(article.url);
  return extractReadableTextFromHtml(html, article);
}

function sanitizeArticlePayload(payload = {}) {
  return {
    url: truncatePayloadText(payload.url, 2000),
    title: truncatePayloadText(payload.title, 240),
    siteName: truncatePayloadText(payload.siteName, 240),
    favicon: truncatePayloadText(payload.favicon, 2000),
    imageUrl: truncatePayloadText(payload.imageUrl, 2000)
  };
}

async function getArtifactsSnapshotForPayload(payload = {}) {
  const articlePayload = sanitizeArticlePayload(payload);
  const store = await readArtifactsStore();
  const article = articlePayload.url ? findArticleByUrl(store, articlePayload.url) : null;
  const currentArticleId = article && articleHasArtifacts(store, article.id)
    ? article.id
    : payload.articleId || "";

  void queueMissingArticleMediaDownloads(store);

  return createArtifactsSnapshot(store, currentArticleId);
}

function normalizeDictionaryWord(value) {
  return String(value || "").trim().toLowerCase();
}

function stripDictionaryWord(value) {
  return normalizeDictionaryWord(value).replace(/[^a-z0-9]/g, "");
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function* parseCsvRows(input) {
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];

    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }

      continue;
    }

    if (char === '"') {
      quoted = true;
      continue;
    }

    if (char === ",") {
      row.push(field);
      field = "";
      continue;
    }

    if (char === "\n") {
      row.push(field);
      field = "";

      if (row.some((value) => value.length > 0)) {
        yield row;
      }

      row = [];
      continue;
    }

    if (char !== "\r") {
      field += char;
    }
  }

  if (field || row.length > 0) {
    row.push(field);
    yield row;
  }
}

function splitDictionaryLines(value, limit = 5) {
  return String(value || "")
    .replace(/\\n/g, "\n")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, limit);
}

async function loadDictionary() {
  if (dictionaryCache) {
    return dictionaryCache;
  }

  const filePath = await getDictionaryPaths().reduce(async (previous, candidate) => {
    const found = await previous;

    if (found) {
      return found;
    }

    return (await pathExists(candidate)) ? candidate : "";
  }, Promise.resolve(""));

  if (!filePath) {
    dictionaryCache = {
      installed: false,
      source: "ECDICT",
      path: "",
      entries: new Map(),
      strippedEntries: new Map()
    };
    return dictionaryCache;
  }

  const raw = await fs.readFile(filePath, "utf8");
  const entries = new Map();
  const strippedEntries = new Map();
  let headerSeen = false;

  for (const row of parseCsvRows(raw)) {
    if (!headerSeen) {
      headerSeen = true;
      continue;
    }

    const word = String(row[0] || "").trim();

    if (!word) {
      continue;
    }

    const entry = {
      word,
      phonetic: String(row[1] || "").trim(),
      definition: splitDictionaryLines(row[2]),
      translation: splitDictionaryLines(row[3]),
      pos: String(row[4] || "").trim(),
      collins: String(row[5] || "").trim(),
      oxford: String(row[6] || "").trim(),
      tag: String(row[7] || "").trim(),
      bnc: String(row[8] || "").trim(),
      frq: String(row[9] || "").trim(),
      exchange: String(row[10] || "").trim()
    };
    const normalized = normalizeDictionaryWord(word);
    const stripped = stripDictionaryWord(word);

    if (!entries.has(normalized)) {
      entries.set(normalized, entry);
    }

    if (stripped && !strippedEntries.has(stripped)) {
      strippedEntries.set(stripped, entry);
    }
  }

  dictionaryCache = {
    installed: true,
    source: "ECDICT",
    path: filePath,
    entries,
    strippedEntries
  };
  return dictionaryCache;
}

async function lookupDictionaryWord(word) {
  const dictionary = await loadDictionary();
  const normalized = normalizeDictionaryWord(word);
  const stripped = stripDictionaryWord(word);
  const entry = dictionary.entries.get(normalized) || dictionary.strippedEntries.get(stripped);

  if (!dictionary.installed) {
    return {
      installed: false,
      found: false,
      source: dictionary.source
    };
  }

  if (!entry) {
    return {
      installed: true,
      found: false,
      source: dictionary.source
    };
  }

  return {
    installed: true,
    found: true,
    source: dictionary.source,
    word: entry.word,
    phonetic: entry.phonetic,
    translation: entry.translation,
    definition: entry.definition,
    pos: entry.pos,
    tag: entry.tag,
    bnc: entry.bnc,
    frq: entry.frq,
    collins: entry.collins,
    oxford: entry.oxford
  };
}

function updateBrowserBounds() {
  if (!mainWindow || !browserView) {
    return;
  }

  const [width, height] = mainWindow.getContentSize();

  if (browserBoundsOverride) {
    const x = Math.min(normalizeBoundsDimension(browserBoundsOverride.x), width);
    const y = Math.min(normalizeBoundsDimension(browserBoundsOverride.y), height);

    browserView.setBounds({
      x,
      y,
      width: Math.min(normalizeBoundsDimension(browserBoundsOverride.width), width - x),
      height: Math.min(normalizeBoundsDimension(browserBoundsOverride.height), height - y)
    });
    return;
  }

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
  browserView.webContents.on("did-stop-loading", () => {
    sendBrowserState();
  });
  browserView.webContents.on("did-navigate", () => {
    sendBrowserState();
  });
  browserView.webContents.on("did-navigate-in-page", () => {
    sendBrowserState();
  });
  browserView.webContents.on("dom-ready", () => {
    void installSelectionToolbarInBrowser();
    void syncBrowserPreviewCloseButton();
  });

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

function setBrowserPreviewCloseButton(enabled) {
  const hostId = "__starisle_preview_close";
  const existing = document.getElementById(hostId);

  if (!enabled) {
    existing?.remove();
    return true;
  }

  if (existing) {
    return true;
  }

  const host = document.createElement("div");
  host.id = hostId;
  host.style.cssText = [
    "position:fixed!important",
    "top:10px!important",
    "right:10px!important",
    "z-index:2147483647!important",
    "width:26px!important",
    "height:26px!important",
    "pointer-events:auto!important"
  ].join(";");

  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    button {
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      padding: 0;
      border: 1px solid rgba(32, 33, 36, 0.12);
      border-radius: 50%;
      background: rgba(250, 250, 249, 0.82);
      box-shadow: 0 2px 8px rgba(20, 24, 28, 0.1);
      color: #202124;
      cursor: pointer;
      font: 300 18px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      opacity: 0.72;
      backdrop-filter: blur(8px);
      transition: background 120ms ease, box-shadow 120ms ease, opacity 120ms ease;
    }
    button:hover {
      background: rgba(255, 255, 255, 0.96);
      box-shadow: 0 3px 10px rgba(20, 24, 28, 0.14);
      opacity: 1;
    }
    button:active {
      background: #f0f0ee;
    }
    button:focus-visible {
      outline: 2px solid #8ba6c8;
      outline-offset: 2px;
    }
  `;
  const button = document.createElement("button");
  button.type = "button";
  button.title = "Close original article";
  button.setAttribute("aria-label", "Close original article");
  button.textContent = "×";
  button.addEventListener("click", () => {
    window.__knowledgeSelection?.closePreview?.();
  });
  shadow.append(style, button);
  document.documentElement.appendChild(host);
  return true;
}

async function syncBrowserPreviewCloseButton() {
  if (!browserView || browserView.webContents.isDestroyed()) {
    return;
  }

  try {
    await browserView.webContents.executeJavaScript(
      `(${setBrowserPreviewCloseButton.toString()})(${Boolean(browserBoundsOverride)})`,
      true
    );
  } catch {
    // Navigation can replace the document while the preview state is changing.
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
  let wordTerm = null;
  let wordPhonetic = null;
  let wordDefinition = null;
  let wordbookButton = null;
  let selectionText = "";
  let wordbookPayload = null;
  let selectionTimer = 0;
  let hideTimer = 0;
  let restTimer = 0;
  let lookupToken = 0;
  let lastDoubleClickAt = 0;
  let isSelectingWithPointer = false;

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

      #${rootId}[data-mode="word"] {
        width: min(374px, calc(100vw - 28px));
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

      #${rootId}[data-mode="word"] .kb-selection-card {
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
      }

      #${rootId} .kb-word-panel {
        box-sizing: border-box;
        display: none;
        min-width: 0;
        gap: 4px;
        padding: 2px 4px 2px 6px;
      }

      #${rootId}[data-mode="word"] .kb-word-panel {
        display: grid;
      }

      #${rootId} .kb-word-head {
        box-sizing: border-box;
        display: flex;
        align-items: baseline;
        gap: 8px;
        min-width: 0;
      }

      #${rootId} .kb-word-term {
        overflow: hidden;
        color: #171717;
        font: 750 15px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      #${rootId} .kb-word-phonetic {
        flex: 0 0 auto;
        color: #8a8d91;
        font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      }

      #${rootId} .kb-word-definition {
        display: -webkit-box;
        overflow: hidden;
        color: #4f5660;
        font: 600 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
      }

      #${rootId}[data-mode="selection"] .kb-word-panel,
      #${rootId}[data-mode="selection"] .kb-wordbook,
      #${rootId}[data-mode="word"] .kb-selection-input,
      #${rootId}[data-mode="word"] .kb-selection-excerpt,
      #${rootId}[data-mode="word"] .kb-selection-ask {
        display: none;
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

      #${rootId} .kb-wordbook {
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
    root.dataset.mode = "selection";
    root.innerHTML = `
      <div class="kb-selection-card">
        <div class="kb-word-panel">
          <div class="kb-word-head">
            <span class="kb-word-term"></span>
            <span class="kb-word-phonetic"></span>
          </div>
          <div class="kb-word-definition">查词中...</div>
        </div>
        <input class="kb-selection-input" type="text" placeholder="写摘录笔记，或输入问题" />
        <div class="kb-selection-actions">
          <button class="kb-selection-excerpt" type="button">✍️ 摘录</button>
          <button class="kb-selection-ask" type="button">✨ 询问</button>
          <button class="kb-wordbook" type="button">＋ 单词本</button>
        </div>
        <div class="kb-selection-status" aria-live="polite"></div>
      </div>
    `;

    input = root.querySelector(".kb-selection-input");
    status = root.querySelector(".kb-selection-status");
    wordTerm = root.querySelector(".kb-word-term");
    wordPhonetic = root.querySelector(".kb-word-phonetic");
    wordDefinition = root.querySelector(".kb-word-definition");
    wordbookButton = root.querySelector(".kb-wordbook");

    root.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    });
    root.addEventListener("mouseenter", wakePopover);
    root.addEventListener("mouseleave", scheduleRest);
    root.addEventListener("focusin", wakePopover);
    root.addEventListener("focusout", scheduleRest);

    root.querySelector(".kb-selection-excerpt").addEventListener("click", () => submitAction("excerpt"));
    root.querySelector(".kb-selection-ask").addEventListener("click", () => submitAction("ask"));
    wordbookButton.addEventListener("click", saveCurrentWord);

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

  function isLookupWord(text) {
    return /^[A-Za-z]+(?:[-'][A-Za-z]+)*$/.test(text);
  }

  function getReadableBlock(node) {
    const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;

    if (!(element instanceof HTMLElement)) {
      return null;
    }

    return element.closest("p, li, blockquote, figcaption, h1, h2, h3, h4, h5, h6") ||
      element.closest("article, main, section") ||
      element;
  }

  function rangeTextBefore(range, blockElement) {
    const beforeRange = document.createRange();
    beforeRange.selectNodeContents(blockElement);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    return beforeRange.toString();
  }

  function rangeTextAfter(range, blockElement) {
    const afterRange = document.createRange();
    afterRange.selectNodeContents(blockElement);
    afterRange.setStart(range.endContainer, range.endOffset);
    return afterRange.toString();
  }

  function extractSentence(context, startOffset, exactLength) {
    const endOffset = startOffset + exactLength;

    if (window.Intl?.Segmenter) {
      try {
        const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });

        for (const segment of segmenter.segment(context)) {
          const segmentStart = segment.index;
          const segmentEnd = segmentStart + segment.segment.length;

          if (startOffset >= segmentStart && endOffset <= segmentEnd) {
            return normalizeText(segment.segment);
          }
        }
      } catch {
        // Fall back to punctuation scanning below.
      }
    }

    const leftBoundary = Math.max(
      context.lastIndexOf(".", startOffset - 1),
      context.lastIndexOf("?", startOffset - 1),
      context.lastIndexOf("!", startOffset - 1),
      context.lastIndexOf("。", startOffset - 1),
      context.lastIndexOf("？", startOffset - 1),
      context.lastIndexOf("！", startOffset - 1)
    );
    const rightCandidates = [".", "?", "!", "。", "？", "！"]
      .map((mark) => context.indexOf(mark, endOffset))
      .filter((index) => index >= 0);
    const sentenceStart = leftBoundary >= 0 ? leftBoundary + 1 : 0;
    const sentenceEnd = rightCandidates.length > 0 ? Math.min(...rightCandidates) + 1 : context.length;

    return normalizeText(context.slice(sentenceStart, sentenceEnd));
  }

  function buildWordbookPayload(selection, exact) {
    if (!selection || selection.rangeCount === 0 || !isLookupWord(exact)) {
      return null;
    }

    const range = selection.getRangeAt(0);
    const blockElement = getReadableBlock(range.startContainer);

    if (!blockElement) {
      return null;
    }

    const prefixText = normalizeText(rangeTextBefore(range, blockElement));
    const suffixText = normalizeText(rangeTextAfter(range, blockElement));
    const exactText = normalizeText(exact);
    const context = normalizeText(`${prefixText ? `${prefixText} ` : ""}${exactText}${suffixText ? ` ${suffixText}` : ""}`);
    const startOffset = prefixText ? prefixText.length + 1 : 0;
    const sentence = extractSentence(context, startOffset, exactText.length);

    return {
      word: exactText,
      sentence: sentence || context,
      url: window.location.href,
      title: document.title,
      createdAt: Date.now(),
      selector: {
        exact: exactText,
        prefix: context.slice(Math.max(0, startOffset - 160), startOffset).trim(),
        suffix: context.slice(startOffset + exactText.length, startOffset + exactText.length + 160).trim()
      }
    };
  }

  function buildSelectionPayload(selection, exact) {
    if (!selection || selection.rangeCount === 0) {
      return {
        exact,
        prefix: "",
        suffix: ""
      };
    }

    const range = selection.getRangeAt(0);
    const blockElement = getReadableBlock(range.startContainer);

    if (!blockElement) {
      return {
        exact,
        prefix: "",
        suffix: ""
      };
    }

    const prefixText = normalizeText(rangeTextBefore(range, blockElement));
    const suffixText = normalizeText(rangeTextAfter(range, blockElement));

    return {
      exact,
      prefix: prefixText.slice(-240),
      suffix: suffixText.slice(0, 240)
    };
  }

  function renderDictionaryResult(result, token) {
    if (token !== lookupToken || !wordDefinition || !wordPhonetic) {
      return;
    }

    if (!result?.installed) {
      wordPhonetic.textContent = "";
      wordDefinition.textContent = "本地 ECDICT 未安装";
      return;
    }

    if (!result.found) {
      wordPhonetic.textContent = "";
      wordDefinition.textContent = "词典未收录";
      return;
    }

    wordPhonetic.textContent = result.phonetic ? `/${result.phonetic}/` : "";
    wordDefinition.textContent = (result.translation || []).join("；") || (result.definition || []).join("; ") || "无释义";
  }

  function lookupCurrentWord() {
    if (!wordbookPayload || !window.__knowledgeSelection?.lookupWord) {
      renderDictionaryResult({ installed: false, found: false }, lookupToken);
      return;
    }

    const token = ++lookupToken;
    wordPhonetic.textContent = "";
    wordDefinition.textContent = "查词中...";

    window.__knowledgeSelection.lookupWord({ word: wordbookPayload.word })
      .then((result) => renderDictionaryResult(result, token))
      .catch(() => renderDictionaryResult({ installed: false, found: false }, token));
  }

  async function saveCurrentWord() {
    if (!wordbookPayload || !window.__knowledgeSelection?.saveWord) {
      return;
    }

    wakePopover();
    wordbookButton.textContent = "保存中";

    try {
      const result = await window.__knowledgeSelection.saveWord(wordbookPayload);
      status.textContent = result?.duplicate ? "已在单词本" : "已加入单词本";
      wordbookButton.textContent = "＋ 单词本";
      root.dataset.state = "sent";
    } catch {
      status.textContent = "保存失败";
      wordbookButton.textContent = "＋ 单词本";
      root.dataset.state = "sent";
    }

    window.clearTimeout(restTimer);
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hidePopover, 1100);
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
    wordbookPayload = null;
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
    wordbookPayload = Date.now() - lastDoubleClickAt < 750 ? buildWordbookPayload(selection, text) : null;
    const popover = ensureRoot();
    popover.dataset.visible = "true";
    popover.dataset.state = "ready";
    popover.dataset.resting = "false";
    status.textContent = "";

    if (wordbookPayload) {
      popover.dataset.mode = "word";
      wordTerm.textContent = wordbookPayload.word;
      wordPhonetic.textContent = "";
      wordDefinition.textContent = "查词中...";
      wordbookButton.textContent = "＋ 单词本";
      lookupCurrentWord();
    } else {
      popover.dataset.mode = "selection";
      input.value = "";
    }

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
      selector: buildSelectionPayload(window.getSelection(), selectionText),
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

  document.addEventListener("selectionchange", () => {
    if (!isSelectingWithPointer) {
      scheduleShow(120);
    }
  });
  document.addEventListener("dblclick", () => {
    lastDoubleClickAt = Date.now();
    scheduleShow(40);
  }, true);
  document.addEventListener("mouseup", () => {
    const wasSelectingWithPointer = isSelectingWithPointer;
    isSelectingWithPointer = false;

    if (wasSelectingWithPointer) {
      scheduleShow(40);
    }
  }, true);
  document.addEventListener("keyup", (event) => {
    if (event.key === "Escape") {
      hidePopover();
      return;
    }

    scheduleShow(40);
  }, true);
  document.addEventListener("mousedown", (event) => {
    if (!root || !root.contains(event.target)) {
      isSelectingWithPointer = true;
      hidePopover();
    }
  }, true);
  window.addEventListener("scroll", hidePopover, true);
  window.addEventListener("resize", hidePopover);

  return true;
}

function collectVisibleTranslatableBlocks(maxBlocks = 6) {
  const translatedClass = "__kb_translation";
  const progressClass = "__kb_translation_progress";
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
  const verticalBuffer = Math.round(window.innerHeight * 0.85);

  function normalizeText(text) {
    return text.replace(/\s+/g, " ").trim();
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    let visibleLeft = Math.max(rect.left, 0);
    let visibleRight = Math.min(rect.right, window.innerWidth);
    let visibleTop = Math.max(rect.top, -verticalBuffer);
    let visibleBottom = Math.min(rect.bottom, window.innerHeight + verticalBuffer);
    let current = element;

    while (current) {
      if (
        current.hidden ||
        current.inert ||
        current.getAttribute("aria-hidden") === "true"
      ) {
        return false;
      }

      if (current instanceof HTMLDetailsElement && !current.open) {
        const summary = current.querySelector(":scope > summary");

        if (!summary || !summary.contains(element)) {
          return false;
        }
      }

      const style = window.getComputedStyle(current);

      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        style.contentVisibility === "hidden" ||
        Number(style.opacity) <= 0.01
      ) {
        return false;
      }

      if (
        current !== element &&
        current !== document.body &&
        current !== document.documentElement
      ) {
        const clipsX = ["auto", "scroll", "hidden", "clip"].includes(style.overflowX);
        const clipsY = ["auto", "scroll", "hidden", "clip"].includes(style.overflowY);

        if (clipsX || clipsY) {
          const clipRect = current.getBoundingClientRect();
          const clipLeft = clipRect.left + current.clientLeft;
          const clipTop = clipRect.top + current.clientTop;

          if (clipsX) {
            visibleLeft = Math.max(visibleLeft, clipLeft);
            visibleRight = Math.min(visibleRight, clipLeft + current.clientWidth);
          }

          if (clipsY) {
            visibleTop = Math.max(visibleTop, clipTop);
            visibleBottom = Math.min(visibleBottom, clipTop + current.clientHeight);
          }
        }
      }

      current = current.parentElement;
    }

    const visibleWidth = visibleRight - visibleLeft;
    const visibleHeight = visibleBottom - visibleTop;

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
    if (blocks.length >= maxBlocks) {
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

    if (document.querySelector(`.${progressClass}[data-kb-source-id="${element.dataset.kbTranslateId}"]`)) {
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

function markVisibleTranslationsPending(payload) {
  const progressClass = "__kb_translation_progress";
  let style = document.getElementById("__kb_translation_progress_style");

  if (!style) {
    style = document.createElement("style");
    style.id = "__kb_translation_progress_style";
    style.textContent = `
      .${progressClass} {
        display: inline-block !important;
        width: 11px !important;
        height: 11px !important;
        margin-left: 0.45em !important;
        border: 1.5px solid rgba(97, 102, 109, 0.24) !important;
        border-top-color: #61666d !important;
        border-radius: 50% !important;
        vertical-align: -0.05em !important;
        pointer-events: none !important;
        animation: __kb_translation_spin 720ms linear infinite !important;
      }
      @keyframes __kb_translation_spin {
        to { transform: rotate(360deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        .${progressClass} { animation-duration: 1500ms !important; }
      }
    `;
    document.head.appendChild(style);
  }

  for (const block of payload.blocks || []) {
    const source = document.querySelector(`[data-kb-translate-id="${CSS.escape(block.id)}"]`);

    if (!source || document.querySelector(`.${progressClass}[data-kb-source-id="${CSS.escape(block.id)}"]`)) {
      continue;
    }

    const progress = document.createElement("span");
    progress.className = progressClass;
    progress.dataset.kbSourceId = block.id;
    progress.setAttribute("role", "status");
    progress.setAttribute("aria-label", "Translating");
    source.appendChild(progress);
  }

  return true;
}

function clearVisibleTranslationProgress(payload = {}) {
  const sourceIds = new Set(payload.sourceIds || []);
  let removed = 0;

  document.querySelectorAll(".__kb_translation_progress").forEach((element) => {
    if (sourceIds.size > 0 && !sourceIds.has(element.dataset.kbSourceId || "")) {
      return;
    }

    element.remove();
    removed += 1;
  });

  return removed;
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

  const sourceIds = new Set(payload.sourceIds || []);
  let applied = 0;

  document.querySelectorAll(".__kb_translation_progress").forEach((element) => {
    if (sourceIds.has(element.dataset.kbSourceId || "")) {
      element.remove();
    }
  });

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
  document.querySelectorAll(".__kb_translation_progress").forEach((element) => element.remove());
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
    "Translate each block into the requested target language with natural phrasing and strict fidelity to that block's exact source text.",
    "Translate only what is explicitly present in the source block. Never summarize, explain, interpret, expand, embellish, infer, or invent content.",
    "Do not replace a block with a summary of its section or use neighboring blocks to add information that is absent from the block itself.",
    "For headings and titles, return only a direct translation of the heading or title itself, never a description or summary of the section beneath it.",
    "Do not omit any meaningful source content. When fluency conflicts with fidelity, fidelity takes priority.",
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

async function callOpenAIChat(messages) {
  const apiKey = await getOpenAIKey();

  if (!apiKey) {
    throw new Error("OPENAI_KEY_MISSING");
  }

  const apiBase = await getOpenAIBase();
  const model = await getOpenAIModel();
  const response = await fetch(`${apiBase}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages
    })
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OPENAI_REQUEST_FAILED:${response.status}:${detail.slice(0, 500)}`);
  }

  const data = await response.json();
  const outputText = collectChatCompletionText(data).trim();

  if (!outputText) {
    throw new Error("OPENAI_EMPTY_RESPONSE");
  }

  return outputText;
}

function prepareArticleTextForAI(readableText) {
  const text = String(readableText || "").trim();

  if (text.length <= MAX_ARTICLE_AI_TEXT_LENGTH) {
    return text;
  }

  return `${text.slice(0, MAX_ARTICLE_AI_TEXT_LENGTH)}\n\n[正文过长，已截断用于本次生成。]`;
}

function normalizeEntityType(value) {
  return [
    "concept",
    "method",
    "system",
    "paper",
    "person",
    "organization",
    "dataset",
    "model",
    "tool",
    "other"
  ].includes(value) ? value : "other";
}

function parseArticleEntities(outputText) {
  const text = String(outputText || "").trim();
  const jsonText = text.startsWith("[")
    ? text
    : (text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] || text.match(/\[[\s\S]*\]/)?.[0] || "[]");

  let parsed = [];

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    parsed = [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const seen = new Set();

  return parsed
    .map((entity) => ({
      id: createId("entity"),
      name: truncatePayloadText(entity?.name, 120),
      type: normalizeEntityType(entity?.type),
      description: truncatePayloadText(entity?.description, 360)
    }))
    .filter((entity) => {
      const key = entity.name.toLowerCase();

      if (!entity.name || seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    })
    .slice(0, 24);
}

function inferArticleKind({ title, url, readableText }) {
  const sample = `${title || ""}\n${url || ""}\n${String(readableText || "").slice(0, 9000)}`.toLowerCase();
  const researchSignals = [
    /\barxiv\b/,
    /\bopenreview\b/,
    /\bbenchmark\b/,
    /\bevaluation\b/,
    /\bablation\b/,
    /\bexperiment(s|al)?\b/,
    /\bmethod\b/,
    /\barchitecture\b/,
    /\bdataset\b/,
    /\bpaper\b/,
    /\bresearch\b/,
    /\bempirical\b/,
    /\bwe propose\b/,
    /\bwe evaluate\b/,
    /\bresults show\b/
  ];

  return researchSignals.some((pattern) => pattern.test(sample)) ? "research" : "general";
}

async function extractImportantEntitiesWithOpenAI({ article, sourceText }) {
  const readableText = prepareArticleTextForAI(sourceText.readableText);
  const output = await callOpenAIChat([
    {
      role: "system",
      content: "你是 StarIsle 的文章 indexing 助手。你只输出 JSON，不输出 Markdown 或解释。"
    },
    {
      role: "user",
      content: [
        "请从下面文章中提取最重要的 entities。Entity 可以是重要概念、方法、系统、项目、论文、人物、机构、数据集、模型、工具或技术术语。",
        "",
        "要求：",
        "- 只提取真正重要的 entities。",
        "- 不要提取普通词。",
        "- 不要提取泛泛的词，例如 article、system、important、amount。",
        "- 每个 entity 给出简短 description。",
        "- 输出 JSON 数组，不要输出 Markdown。",
        "",
        "文章标题：",
        article.title || sourceText.title || "",
        "",
        "文章正文：",
        readableText,
        "",
        "输出格式：",
        "[",
        "  {",
        "    \"name\": \"...\",",
        "    \"type\": \"concept | method | system | paper | person | organization | dataset | model | tool | other\",",
        "    \"description\": \"...\"",
        "  }",
        "]"
      ].join("\n")
    }
  ]);

  return parseArticleEntities(output);
}

async function generateArticleMarkdownWithOpenAI({ article, sourceText, entities }) {
  const readableText = prepareArticleTextForAI(sourceText.readableText);
  const entityText = entities.map((entity) =>
    `${entity.name} (${entity.type})${entity.description ? `: ${entity.description}` : ""}`
  ).join("\n");

  return callOpenAIChat([
    {
      role: "system",
      content: "你是 StarIsle 的文章阅读助手。你的任务不是写普通摘要，而是把文章变成用户之后可以回看的知识卡片。直接输出 Markdown。"
    },
    {
      role: "user",
      content: [
        "请先判断文章类型：",
        "- research：研究型文章。包括论文、技术研究博客、方法提出类文章、实验分析类文章、benchmark/evaluation 类文章。注意 research 不一定是 paper。",
        "- general：一般文章，包括观点文章、新闻、教程、随笔、产品文章、经验分享等。",
        "",
        "然后根据文章类型生成 Markdown。",
        "",
        "通用要求：",
        "- 生成一份从头到尾连续的 Markdown 文档，不要区分 Summary 和 Analysis。",
        "- 无论文章属于哪种类型，正文开头都必须先输出一段话总结；这是必需内容，不能省略。",
        "- 一段话总结必须只有一个自然段，不使用列表，具体概括文章的核心问题、主要观点或方法，以及最重要的结论。",
        "- 一段话总结前不要添加 Summary、Analysis 或“一段话总结”标题；总结结束后空一行，再进入后续 Markdown 章节。",
        "- 内容要具体，不要空泛。",
        "- 不要把目录改写成总结。",
        "- 不要编造文章没有的信息。",
        "- 如果文章没有实验，不要硬编实验。",
        "- 如果信息不足，请明确说明。",
        "- 数学公式使用标准 LaTeX：行内公式用 $...$，独立公式用 $$...$$，不要用代码块包裹公式。",
        "- 直接输出 Markdown，不要输出 JSON。",
        "",
        "文章标题：",
        article.title || sourceText.title || "",
        "",
        "文章 URL：",
        article.url || sourceText.url || "",
        "",
        "重要 entities：",
        entityText || "无",
        "",
        "文章正文：",
        readableText,
        "",
        "如果是 research 型文章，请使用这个框架：",
        "",
        "## 研究背景与动机",
        "",
        "## 方法详解",
        "",
        "需要尽量覆盖：",
        "- 整体框架",
        "- 关键设计",
        "- 关键模块 / 机制",
        "- 方法为什么可能有效",
        "",
        "## 实验与结果",
        "",
        "需要尽量覆盖：",
        "- 数据集 / benchmark / 任务",
        "- 关键数据",
        "- 消融实验",
        "- 关键发现",
        "",
        "如果文章没有实验，明确说明。",
        "",
        "## 亮点与洞察",
        "",
        "## 局限与展望",
        "",
        "## 相关工作与启发",
        "",
        "如果是 general 型文章，请使用这个框架：",
        "",
        "## 核心观点",
        "",
        "## 重要细节",
        "",
        "## 读完能带走什么",
        "",
        "## 可能的盲点",
        "",
        "## 延伸思考"
      ].join("\n")
    }
  ]);
}

async function generateArticleQAMarkdownWithOpenAI({ article, sourceText, entities }) {
  const readableText = prepareArticleTextForAI(sourceText.readableText);
  const entityText = entities.map((entity) =>
    `${entity.name} (${entity.type})${entity.description ? `: ${entity.description}` : ""}`
  ).join("\n");

  return callOpenAIChat([
    {
      role: "system",
      content: "你是 StarIsle 的文章阅读助手。直接输出 Markdown。"
    },
    {
      role: "user",
      content: [
        "请基于下面文章生成 3-6 个相关问题与回答，用来帮助用户进一步理解文章。",
        "",
        "要求：",
        "- 问题要具体。",
        "- 不要问“这篇文章讲了什么？”这种泛泛问题。",
        "- 回答必须基于原文。",
        "- 可以包含批判性问题。",
        "- 可以包含后续阅读或研究启发。",
        "- 数学公式使用标准 LaTeX：行内公式用 $...$，独立公式用 $$...$$，不要用代码块包裹公式。",
        "- 直接输出 Markdown。",
        "",
        "文章标题：",
        article.title || sourceText.title || "",
        "",
        "文章 URL：",
        article.url || sourceText.url || "",
        "",
        "重要 entities：",
        entityText || "无",
        "",
        "文章正文：",
        readableText,
        "",
        "输出格式：",
        "",
        "## 相关问题与回答",
        "",
        "### Q1: ...",
        "",
        "A: ...",
        "",
        "### Q2: ...",
        "",
        "A: ..."
      ].join("\n")
    }
  ]);
}

async function runArticleIndex(articleId) {
  let store = await readArtifactsStore();
  const article = findArticle(store, articleId);

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  let sourceText = null;

  try {
    const extracted = await extractArticleReadableText(article);

    store = await readArtifactsStore();
    const currentArticle = findArticle(store, articleId) || article;
    sourceText = saveArticleSourceTextRecord(store, currentArticle, extracted);
    updateArticleIndexRecord(store, articleId, {
      status: "pending",
      articleKind: inferArticleKind({
        title: currentArticle.title,
        url: currentArticle.url,
        readableText: sourceText.readableText
      }),
      sourceTextId: sourceText.id,
      entities: [],
      markdown: "",
      contentNodes: [],
      qaMarkdown: "",
      error: ""
    });
    await writeArtifactsStore(store);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("artifacts:changed", { articleId });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "ARTICLE_EXTRACTION_FAILED";
    updateArticleIndexRecord(store, articleId, {
      status: "failed",
      error: message
    });
    await writeArtifactsStore(store);
    return createArticleDetail(store, articleId);
  }

  try {
    if (!sourceText.readableText || sourceText.textLength < 80) {
      throw new Error("ARTICLE_TEXT_TOO_SHORT");
    }

    const entities = await extractImportantEntitiesWithOpenAI({ article, sourceText });
    const markdown = await generateArticleMarkdownWithOpenAI({ article, sourceText, entities });
    const qaMarkdown = await generateArticleQAMarkdownWithOpenAI({ article, sourceText, entities });

    store = await readArtifactsStore();
    updateArticleIndexRecord(store, articleId, {
      status: "ready",
      articleKind: inferArticleKind({
        title: article.title,
        url: article.url,
        readableText: sourceText.readableText
      }),
      sourceTextId: sourceText.id,
      entities,
      markdown: markdown.trim(),
      contentNodes: [],
      qaMarkdown: qaMarkdown.trim(),
      error: ""
    });
    await writeArtifactsStore(store);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("artifacts:changed", { articleId });
    }

    return createArticleDetail(store, articleId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "ARTICLE_INDEX_FAILED";

    store = await readArtifactsStore();
    updateArticleIndexRecord(store, articleId, {
      status: "failed",
      sourceTextId: sourceText?.id || "",
      error: message
    });
    await writeArtifactsStore(store);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("artifacts:changed", { articleId });
    }

    return createArticleDetail(store, articleId);
  }
}

function generateArticleIndex(articleId) {
  const existingTask = articleIndexTasks.get(articleId);

  if (existingTask) {
    return existingTask;
  }

  const task = (async () => {
    try {
      await runArticleIndex(articleId);
    } finally {
      articleIndexTasks.delete(articleId);

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("artifacts:changed", { articleId });
      }
    }

    const store = await readArtifactsStore();
    return createArticleDetail(store, articleId);
  })();
  articleIndexTasks.set(articleId, task);
  return task;
}

function sanitizeArticleContentNodes(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const serialized = JSON.stringify(value);

  if (serialized.length > 2_000_000) {
    throw new Error("ARTICLE_CONTENT_TOO_LARGE");
  }

  return JSON.parse(serialized).slice(0, 1200);
}

async function updateArticleIndexContent(articleId, patch = {}) {
  const store = await readArtifactsStore();
  const article = findArticle(store, articleId);
  const index = findArticleIndex(store, articleId);

  if (!article || !index) {
    throw new Error("ARTICLE_INDEX_MISSING");
  }

  const hasContentNodes = Object.prototype.hasOwnProperty.call(patch, "contentNodes");
  const hasEntities = Object.prototype.hasOwnProperty.call(patch, "entities");

  if (hasContentNodes) {
    index.contentNodes = sanitizeArticleContentNodes(patch.contentNodes);

    if (index.contentNodes.length > 0) {
      index.markdown = "";
    }
  }

  if (hasEntities) {
    const seen = new Set();
    index.entities = (Array.isArray(patch.entities) ? patch.entities : [])
      .map((entity) => ({
        id: truncatePayloadText(entity?.id, 160) || createId("entity"),
        name: truncatePayloadText(entity?.name, 120),
        type: normalizeEntityType(entity?.type),
        description: truncatePayloadText(entity?.description, 360)
      }))
      .filter((entity) => {
        const key = entity.name.trim().toLowerCase();

        if (!key || seen.has(key)) {
          return false;
        }

        seen.add(key);
        return true;
      })
      .slice(0, 24);
  }

  index.updatedAt = Date.now();
  await writeArtifactsStore(store);
  return createArticleDetail(store, articleId);
}

async function removeArticleCachedFiles(articleId) {
  const locations = [
    {
      directory: getArticleImagesDir(),
      prefixes: [`${articleId}-`, `cover-option-${articleId}-`]
    },
    {
      directory: getArticleFaviconsDir(),
      prefixes: [`${articleId}-`]
    }
  ];

  await Promise.all(locations.map(async ({ directory, prefixes }) => {
    let fileNames = [];

    try {
      fileNames = await fs.readdir(directory);
    } catch {
      return;
    }

    await Promise.all(fileNames
      .filter((fileName) => prefixes.some((prefix) => fileName.startsWith(prefix)))
      .map((fileName) => fs.rm(path.join(directory, fileName), { force: true }).catch(() => undefined)));
  }));
}

async function deleteArticleAndArtifacts(articleId) {
  const store = await readArtifactsStore();
  const article = findArticle(store, articleId);

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  store.articles = store.articles.filter((item) => item.id !== articleId);
  store.words = store.words.filter((item) => item.articleId !== articleId);
  store.excerpts = store.excerpts.filter((item) => item.articleId !== articleId);
  store.aiThreads = store.aiThreads.filter((item) => item.articleId !== articleId);
  store.articleSourceTexts = store.articleSourceTexts.filter((item) => item.articleId !== articleId);
  store.articleIndexes = store.articleIndexes.filter((item) => item.articleId !== articleId);

  await writeArtifactsStore(store);
  await removeArticleCachedFiles(articleId);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("artifacts:changed", { articleId, deleted: true });
  }

  return { deleted: true, articleId };
}

async function collectCurrentArticleAndGenerateIndex(payload = {}) {
  const articlePayload = sanitizeArticlePayload(payload);
  const browserUrl = browserView && !browserView.webContents.isDestroyed()
    ? browserView.webContents.getURL()
    : "";
  const url = articlePayload.url || browserUrl;

  if (!isHttpUrl(url)) {
    throw new Error("ARTICLE_URL_INVALID");
  }

  const article = await createOrUpdateArticleForArtifact(url, articlePayload);

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("artifacts:changed", { articleId: article.id });
  }

  const store = await readArtifactsStore();
  const existingIndex = findArticleIndex(store, article.id);

  if (existingIndex?.status === "ready") {
    return createArticleDetail(store, article.id);
  }

  return generateArticleIndex(article.id);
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
    browserBoundsOverride = null;
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

function registerArticleImageProtocol() {
  protocol.handle(ARTICLE_IMAGE_PROTOCOL, async (request) => {
    try {
      const requestUrl = new URL(request.url);
      const fileName = decodeURIComponent(requestUrl.pathname.replace(/^\/+/, ""));
      const directoryByHost = {
        article: getArticleImagesDir(),
        favicon: getArticleFaviconsDir(),
        wallpaper: getWallpaperImagesDir()
      };
      const directoryGetter = directoryByHost[requestUrl.hostname];

      if (!directoryGetter || !fileName || fileName !== path.basename(fileName)) {
        return new Response("Not found", { status: 404 });
      }

      const imagesDir = path.resolve(directoryGetter);
      const imagePath = path.resolve(path.join(imagesDir, fileName));

      if (!imagePath.startsWith(`${imagesDir}${path.sep}`) || !(await pathExists(imagePath))) {
        return new Response("Not found", { status: 404 });
      }

      return net.fetch(pathToFileURL(imagePath).toString());
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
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

ipcMain.handle("browser:set-bounds", (_event, bounds) => {
  const previewWasEnabled = Boolean(browserBoundsOverride);

  if (bounds === null) {
    browserBoundsOverride = null;
  } else if (
    Number.isFinite(bounds?.x) &&
    Number.isFinite(bounds?.y) &&
    Number.isFinite(bounds?.width) &&
    Number.isFinite(bounds?.height)
  ) {
    browserBoundsOverride = {
      x: normalizeBoundsDimension(bounds.x),
      y: normalizeBoundsDimension(bounds.y),
      width: normalizeBoundsDimension(bounds.width),
      height: normalizeBoundsDimension(bounds.height)
    };
  }

  updateBrowserBounds();

  if (previewWasEnabled !== Boolean(browserBoundsOverride)) {
    void syncBrowserPreviewCloseButton();
  }
});

ipcMain.on("browser:close-preview", (event) => {
  if (
    browserBoundsOverride &&
    browserView &&
    event.sender === browserView.webContents &&
    mainWindow &&
    !mainWindow.isDestroyed()
  ) {
    mainWindow.webContents.send("browser:preview-close");
  }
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
    apiBase: await getOpenAIBase(),
    model: await getOpenAIModel()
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

ipcMain.handle("settings:save-openai-model", async (_event, model) => {
  const settings = await readSettings();
  settings.openaiModel = normalizeOpenAIModel(model);
  await writeSettings(settings);

  return {
    model: settings.openaiModel
  };
});

ipcMain.handle("translation:get-settings", async () => {
  return getTranslationSettings();
});

ipcMain.handle("translation:save-settings", async (_event, nextSettings = {}) => {
  const settings = await readSettings();
  const currentTranslation = normalizeTranslationSettings(settings.translation);

  settings.translation = normalizeTranslationSettings({
    ...currentTranslation,
    ...nextSettings
  });
  await writeSettings(settings);

  return normalizeTranslationSettings(settings.translation);
});

ipcMain.handle("wallpaper:get-settings", async () => {
  return getWallpaperSettings();
});

ipcMain.handle("wallpaper:save-settings", async (_event, nextSettings = {}) => {
  const settings = await readSettings();
  const currentWallpaper = normalizeWallpaperSettings(settings.wallpaper);

  settings.wallpaper = normalizeWallpaperSettings({
    ...currentWallpaper,
    ...nextSettings
  });
  await writeSettings(settings);

  return normalizeWallpaperSettings(settings.wallpaper);
});

ipcMain.handle("wallpaper:choose-local-image", async () => {
  return chooseLocalWallpaperImage();
});

ipcMain.handle("wallpaper:get-bing-daily-image", async () => {
  return getBingDailyImage();
});

ipcMain.handle("translation:translate-visible", async (_event, options = {}) => {
  if (!browserVisible || !browserView) {
    throw new Error("BROWSER_NOT_OPEN");
  }

  const blocks = await browserView.webContents.executeJavaScript(
    `(${collectVisibleTranslatableBlocks.toString()})(6)`,
    true
  );

  if (!blocks.length) {
    return {
      collected: 0,
      applied: 0
    };
  }

  const sourceIds = blocks.map((block) => block.id);

  await browserView.webContents.executeJavaScript(
    `(${markVisibleTranslationsPending.toString()})(${JSON.stringify({ blocks })})`,
    true
  );

  try {
    const translated = await translateBlocksWithOpenAI({
      blocks,
      targetLanguage: options.targetLanguage || "Simplified Chinese",
      model: options.model || await getOpenAIModel()
    });

    const translations = (translated.translations || []).filter((item) =>
      blocks.some((block) => block.id === item.id)
    );

    const applied = await browserView.webContents.executeJavaScript(
      `(${applyVisibleTranslations.toString()})(${JSON.stringify({ translations, sourceIds })})`,
      true
    );

    return {
      collected: blocks.length,
      translated: translations.length,
      applied
    };
  } catch (error) {
    try {
      await browserView.webContents.executeJavaScript(
        `(${clearVisibleTranslationProgress.toString()})(${JSON.stringify({ sourceIds })})`,
        true
      );
    } catch {
      // The page may have navigated while the translation request was running.
    }

    throw error;
  }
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
    selector: {
      exact: truncatePayloadText(payload?.selector?.exact || text, 8000),
      prefix: truncatePayloadText(payload?.selector?.prefix, 500),
      suffix: truncatePayloadText(payload?.selector?.suffix, 500)
    },
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now()
  };
}

function sanitizeWordbookPayload(payload) {
  const word = truncatePayloadText(payload?.word, 120);
  const sentence = truncatePayloadText(payload?.sentence, 4000);
  const exact = truncatePayloadText(payload?.selector?.exact || word, 240);

  if (!word || !sentence || !exact) {
    return null;
  }

  const createdAt = Number(payload?.createdAt);

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    word,
    normalized: normalizeDictionaryWord(word),
    sentence,
    source: {
      url: truncatePayloadText(payload?.url, 2000),
      title: truncatePayloadText(payload?.title, 240)
    },
    selector: {
      exact,
      prefix: truncatePayloadText(payload?.selector?.prefix, 500),
      suffix: truncatePayloadText(payload?.selector?.suffix, 500)
    },
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now()
  };
}

async function answerSelectionQuestion({ article, selectedText, question }) {
  const apiKey = await getOpenAIKey();

  if (!apiKey) {
    return `（Mock）${question || "解释这段内容"}：这段内容的重点是 ${selectedText.slice(0, 120)}${selectedText.length > 120 ? "..." : ""}`;
  }

  const apiBase = await getOpenAIBase();
  const model = await getOpenAIModel();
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
          content: "你是一个阅读助手。回答要清晰、简洁。如果用户问的是解释，请先解释这段话的意思，再说明它在上下文中可能承担的作用。"
        },
        {
          role: "user",
          content: [
            `文章标题：${article?.title || ""}`,
            `文章 URL：${article?.url || ""}`,
            `用户选中的内容：${selectedText}`,
            `用户的问题：${question}`
          ].join("\n\n")
        }
      ]
    })
  });

  if (!response.ok) {
    return "AI 请求失败，但这次询问已经保存。";
  }

  const data = await response.json();
  return collectChatCompletionText(data) || "AI 没有返回内容，但这次询问已经保存。";
}

async function saveWordArtifact(payload) {
  const entry = sanitizeWordbookPayload(payload);

  if (!entry) {
    throw new Error("INVALID_WORDBOOK_ENTRY");
  }

  const dictionary = await lookupDictionaryWord(entry.word);
  const article = await createOrUpdateArticleForArtifact(entry.source.url, {
    title: entry.source.title,
    siteName: getSiteName(entry.source.url)
  });

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  const store = await readArtifactsStore();
  const existing = store.words.find((item) =>
    item.articleId === article.id &&
    normalizeDictionaryWord(item.word) === entry.normalized
  );

  if (existing) {
    return {
      entry: withArticle(store, existing),
      duplicate: true
    };
  }

  const wordItem = {
    id: createId("word"),
    articleId: article.id,
    word: entry.word,
    phonetic: dictionary.found ? dictionary.phonetic : "",
    translation: dictionary.found ? (dictionary.translation || []).join("\n") : "",
    definition: dictionary.found ? (dictionary.definition || []).join("\n") : "",
    sourceSentence: entry.sentence,
    sourceUrl: entry.source.url,
    sourceTitle: entry.source.title || article.title,
    selector: entry.selector,
    createdAt: entry.createdAt
  };

  store.words.unshift(wordItem);
  await writeArtifactsStore(store);

  return {
    entry: withArticle(store, wordItem),
    duplicate: false
  };
}

async function saveExcerptArtifact(action) {
  const article = await createOrUpdateArticleForArtifact(action.url, {
    title: action.title,
    siteName: getSiteName(action.url)
  });

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  const store = await readArtifactsStore();
  const excerpt = {
    id: createId("excerpt"),
    articleId: article.id,
    selectedText: action.text,
    note: action.input,
    sourceUrl: action.url,
    sourceTitle: action.title || article.title,
    contextBefore: action.selector.prefix,
    contextAfter: action.selector.suffix,
    textQuoteSelector: action.selector,
    createdAt: action.createdAt
  };

  store.excerpts.unshift(excerpt);
  await writeArtifactsStore(store);

  return withArticle(store, excerpt);
}

async function saveAIThreadArtifact(action) {
  const article = await createOrUpdateArticleForArtifact(action.url, {
    title: action.title,
    siteName: getSiteName(action.url)
  });

  if (!article) {
    throw new Error("ARTICLE_MISSING");
  }

  const question = action.input || "解释这段内容";
  const selectedText = action.text.slice(0, 3000);
  const now = Date.now();
  const answer = await answerSelectionQuestion({
    article,
    selectedText,
    question
  });
  const store = await readArtifactsStore();
  const thread = {
    id: createId("thread"),
    articleId: article.id,
    selectedText,
    sourceUrl: action.url,
    sourceTitle: action.title || article.title,
    title: question,
    messages: [
      {
        id: createId("msg"),
        role: "user",
        content: question,
        createdAt: now
      },
      {
        id: createId("msg"),
        role: "assistant",
        content: answer,
        createdAt: Date.now()
      }
    ],
    saved: false,
    createdAt: now,
    updatedAt: Date.now()
  };

  store.aiThreads.unshift(thread);
  await writeArtifactsStore(store);

  return withArticle(store, thread);
}

async function handleSelectionAction(event, payload) {
  if (!browserView || event.sender !== browserView.webContents) {
    return;
  }

  const action = sanitizeSelectionAction(payload);

  if (!action || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  try {
    if (action.action === "excerpt") {
      const excerpt = await saveExcerptArtifact(action);
      mainWindow.webContents.send("selection:action", {
        ...action,
        excerpt
      });
      mainWindow.webContents.send("artifacts:changed", {
        articleId: excerpt.articleId
      });
    } else {
      mainWindow.webContents.send("selection:action", {
        ...action,
        pending: true
      });

      const thread = await saveAIThreadArtifact(action);
      mainWindow.webContents.send("selection:action", {
        ...action,
        thread
      });
      mainWindow.webContents.send("artifacts:changed", {
        articleId: thread.articleId
      });
    }
  } catch {
    mainWindow.webContents.send("selection:action", {
      ...action,
      error: true
    });
  }
}

ipcMain.on("selection:action", (event, payload) => {
  void handleSelectionAction(event, payload);
});

ipcMain.handle("wordbook:lookup", async (_event, payload = {}) => {
  const word = truncatePayloadText(payload.word, 120);

  if (!word) {
    return {
      installed: false,
      found: false,
      source: "ECDICT"
    };
  }

  return lookupDictionaryWord(word);
});

ipcMain.handle("wordbook:save", async (event, payload = {}) => {
  if (!browserView || event.sender !== browserView.webContents) {
    throw new Error("INVALID_WORDBOOK_SENDER");
  }

  const result = await saveWordArtifact(payload);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("wordbook:saved", {
      ...result.entry,
      duplicate: result.duplicate
    });
    mainWindow.webContents.send("artifacts:changed", {
      articleId: result.entry.articleId
    });
  }

  return result;
});

ipcMain.handle("artifacts:snapshot", async (_event, payload = {}) => {
  return getArtifactsSnapshotForPayload(payload);
});

ipcMain.handle("artifacts:article-detail", async (_event, articleId) => {
  const store = await readArtifactsStore();
  return createArticleDetail(store, truncatePayloadText(articleId, 160));
});

ipcMain.handle("artifacts:article-source-text", async (_event, articleId) => {
  const store = await readArtifactsStore();
  return findArticleSourceText(store, truncatePayloadText(articleId, 160));
});

ipcMain.handle("artifacts:generate-article-index", async (_event, articleId) => {
  return generateArticleIndex(truncatePayloadText(articleId, 160));
});

ipcMain.handle("artifacts:collect-and-index-current", async (_event, payload = {}) => {
  return collectCurrentArticleAndGenerateIndex(payload);
});

ipcMain.handle("artifacts:cover-candidates", async (_event, articleId) => {
  return getArticleCoverCandidates(truncatePayloadText(articleId, 160));
});

ipcMain.handle("artifacts:set-cover", async (_event, payload = {}) => {
  return setArticleCover(payload);
});

ipcMain.handle("artifacts:update-index", async (_event, articleId, patch = {}) => {
  return updateArticleIndexContent(truncatePayloadText(articleId, 160), patch);
});

ipcMain.handle("artifacts:delete-article", async (_event, articleId) => {
  return deleteArticleAndArtifacts(truncatePayloadText(articleId, 160));
});

app.whenReady().then(() => {
  registerArticleImageProtocol();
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
