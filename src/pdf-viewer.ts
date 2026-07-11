import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import {
  EventBus,
  PDFLinkService,
  PDFViewer
} from "pdfjs-dist/web/pdf_viewer.mjs";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";
import "./pdf-viewer.css";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
document.documentElement.dataset.pdfUiReady = "true";

type PdfSelectionContext = {
  page: number;
  exact: string;
  prefix: string;
  suffix: string;
  sentence: string;
  url: string;
  title: string;
};

type PdfTextContent = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;

type PdfExtractedDocument = {
  url: string;
  title: string;
  siteName: string;
  readableText: string;
  pageCount: number;
  extractionMethod: "pdf";
  extractionNote: string;
};

type PdfNavigationSnapshot = {
  pageNumber: number;
  scrollTop: number;
  scrollLeft: number;
  scale: number;
  fitWidth: boolean;
};

declare global {
  interface Window {
    __knowledgeSelection?: {
      onToolsPanelChanged?: (listener: (open: boolean) => void) => () => void;
      requestHighlights?: () => void;
    };
    __starisleReapplyHighlights?: () => boolean;
    __starislePdf?: {
      sourceUrl: string;
      getSelectionContext: (exact: string) => PdfSelectionContext | null;
      extractText: () => Promise<PdfExtractedDocument>;
      captureCover: () => Promise<string>;
      getLocation: () => { page: number; scrollRatio: number; scale: number };
    };
  }
}

const params = new URLSearchParams(window.location.search);
const documentId = params.get("document") || "";
const sourceUrl = params.get("source") || "";
const pagesContainer = document.querySelector<HTMLDivElement>("#pdf-pages")!;
const viewerElement = document.querySelector<HTMLDivElement>("#pdf-viewer")!;
const status = document.querySelector<HTMLElement>("#pdf-status")!;
const pageInput = document.querySelector<HTMLInputElement>("#pdf-page-number")!;
const pageCountLabel = document.querySelector<HTMLElement>("#pdf-page-count")!;
const zoomOutButton = document.querySelector<HTMLButtonElement>("#pdf-zoom-out")!;
const zoomInButton = document.querySelector<HTMLButtonElement>("#pdf-zoom-in")!;
const fitWidthButton = document.querySelector<HTMLButtonElement>("#pdf-fit-width")!;
const citationBackButton = document.querySelector<HTMLButtonElement>("#pdf-citation-back")!;
const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus });
const pdfViewer = new PDFViewer({
  container: pagesContainer,
  viewer: viewerElement,
  eventBus,
  linkService,
  removePageBorders: true,
  textLayerMode: 1,
  annotationMode: 2,
  enableDetailCanvas: true,
  enableOptimizedPartialRendering: true,
  minDurationToUpdateCanvas: 300
});
const pageTextCache = new Map<number, string>();
const citationNavigationStack: PdfNavigationSnapshot[] = [];
let pdfDocument: PDFDocumentProxy | null = null;
let fitWidth = true;
let activePage = 1;
let gestureScale = 0;
let gestureEndTimer = 0;
let previousContainerWidth = pagesContainer.clientWidth;
let basePageCssWidth = 816;

linkService.setViewer(pdfViewer);

function normalizeText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function textContentToString(textContent: PdfTextContent) {
  let text = "";

  for (const item of textContent.items) {
    if (!("str" in item)) continue;
    text += item.str;
    text += item.hasEOL ? "\n" : " ";
  }

  return text
    .split("\n")
    .map(normalizeText)
    .filter(Boolean)
    .join("\n");
}

function extractSentence(context: string, start: number, length: number) {
  const end = start + length;

  if (Intl.Segmenter) {
    try {
      const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });

      for (const segment of segmenter.segment(context)) {
        if (start >= segment.index && end <= segment.index + segment.segment.length) {
          return normalizeText(segment.segment);
        }
      }
    } catch {
      // Punctuation scanning below handles environments without sentence segmentation.
    }
  }

  const before = context.slice(0, start);
  const after = context.slice(end);
  const leftMatch = before.match(/[.!?。！？][^.!?。！？]*$/);
  const rightMatch = after.match(/^[\s\S]*?[.!?。！？]/);
  const left = leftMatch ? start - leftMatch[0].length + 1 : 0;
  const right = rightMatch ? end + rightMatch[0].length : context.length;
  return normalizeText(context.slice(left, right));
}

async function loadPageText(pageNumber: number, page?: PDFPageProxy) {
  const cached = pageTextCache.get(pageNumber);
  if (cached !== undefined) return cached;

  const targetPage = page || await pdfDocument!.getPage(pageNumber);
  const textContent = await targetPage.getTextContent({ includeMarkedContent: true });
  const text = textContentToString(textContent);
  pageTextCache.set(pageNumber, text);
  return text;
}

function scrollToPage(pageNumber: number) {
  if (!pdfDocument) return;
  pdfViewer.currentPageNumber = Math.min(pdfDocument.numPages, Math.max(1, Math.round(pageNumber)));
}

function updateCitationBackControl() {
  const destination = citationNavigationStack.at(-1);
  citationBackButton.dataset.visible = destination ? "true" : "false";
  citationBackButton.disabled = !destination;
  citationBackButton.setAttribute("aria-hidden", destination ? "false" : "true");
  citationBackButton.setAttribute("aria-label", destination ? `Return to page ${destination.pageNumber}` : "Return to previous position");
  citationBackButton.title = destination ? `Return to page ${destination.pageNumber}` : "Return to previous position";
  citationBackButton.textContent = destination ? `← ${destination.pageNumber}` : "←";
  document.querySelector<HTMLElement>(".pdf-controls__divider--citation")!.dataset.visible = destination ? "true" : "false";
}

function rememberCitationOrigin() {
  citationNavigationStack.push({
    pageNumber: activePage,
    scrollTop: pagesContainer.scrollTop,
    scrollLeft: pagesContainer.scrollLeft,
    scale: pdfViewer.currentScale,
    fitWidth
  });

  if (citationNavigationStack.length > 24) citationNavigationStack.shift();
  updateCitationBackControl();
}

function restorePreviousCitationPosition() {
  const destination = citationNavigationStack.pop();
  if (!destination) return;

  fitWidth = destination.fitWidth;
  fitWidthButton.dataset.active = destination.fitWidth ? "true" : "false";
  pagesContainer.dataset.fitWidth = destination.fitWidth ? "true" : "false";
  pdfViewer.currentScaleValue = String(destination.scale);
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    pagesContainer.scrollTo({
      top: destination.scrollTop,
      left: destination.scrollLeft,
      behavior
    });
    updateCitationBackControl();
  }));
}

pagesContainer.addEventListener("click", (event) => {
  const anchor = (event.target as Element).closest<HTMLAnchorElement>(".annotationLayer .linkAnnotation > a");
  if (anchor?.closest("[data-internal-link]")) rememberCitationOrigin();
}, true);

citationBackButton.addEventListener("click", restorePreviousCitationPosition);
updateCitationBackControl();

function selectionPageNumber(selection: Selection) {
  if (selection.rangeCount === 0) return activePage;
  const node = selection.getRangeAt(0).startContainer;
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node as Element;
  return Number(element?.closest<HTMLElement>(".page")?.dataset.pageNumber) || activePage;
}

function getSelectionContext(exactValue: string): PdfSelectionContext | null {
  const exact = normalizeText(exactValue);
  const selection = window.getSelection();
  if (!exact || !selection) return null;

  const page = selectionPageNumber(selection);
  const context = normalizeText(pageTextCache.get(page) || exact);
  const index = Math.max(0, context.toLocaleLowerCase().indexOf(exact.toLocaleLowerCase()));
  return {
    page,
    exact,
    prefix: context.slice(Math.max(0, index - 240), index).trim(),
    suffix: context.slice(index + exact.length, index + exact.length + 240).trim(),
    sentence: extractSentence(context, index, exact.length) || exact,
    url: sourceUrl,
    title: document.title
  };
}

async function extractText(): Promise<PdfExtractedDocument> {
  const sections: string[] = [];

  for (let pageNumber = 1; pageNumber <= (pdfDocument?.numPages || 0); pageNumber += 1) {
    const text = await loadPageText(pageNumber);
    sections.push(`--- Page ${pageNumber} ---\n\n${text}`);
  }

  return {
    url: sourceUrl,
    title: document.title,
    siteName: "PDF",
    readableText: sections.join("\n\n"),
    pageCount: pdfDocument?.numPages || 0,
    extractionMethod: "pdf",
    extractionNote: "Extracted page by page with PDF.js."
  };
}

async function captureCover() {
  if (!pdfDocument) return "";
  const page = await pdfDocument.getPage(1);
  const baseViewport = page.getViewport({ scale: 1 });
  const coverScale = Math.min(1.5, 960 / baseViewport.width);
  const viewport = page.getViewport({ scale: coverScale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return "";
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  return canvas.toDataURL("image/png");
}

function zoomOrigin(clientX = pagesContainer.clientWidth / 2, clientY = pagesContainer.clientHeight / 2) {
  const rect = pagesContainer.getBoundingClientRect();
  return [clientX || rect.left + rect.width / 2, clientY || rect.top + rect.height / 2];
}

function updateScale(scaleFactor: number, origin?: number[], drawingDelay = 280) {
  fitWidth = false;
  fitWidthButton.dataset.active = "false";
  pagesContainer.dataset.fitWidth = "false";
  pdfViewer.updateScale({ scaleFactor, drawingDelay, origin });
}

function fitToWidth() {
  fitWidth = true;
  fitWidthButton.dataset.active = "true";
  pagesContainer.dataset.fitWidth = "true";
  pagesContainer.scrollLeft = 0;
  const availableWidth = Math.max(1, pagesContainer.clientWidth);
  const exactScale = Math.min(10, Math.max(0.1, availableWidth / basePageCssWidth));
  pdfViewer.currentScaleValue = String(exactScale);
}

async function initialize() {
  if (!/^[a-f0-9]{16,64}$/i.test(documentId)) {
    status.textContent = "This PDF could not be opened.";
    return;
  }

  try {
    const loadingTask = getDocument({
      url: `kb-pdf://document/${encodeURIComponent(documentId)}.pdf`,
      cMapUrl: "kb-pdf://asset/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "kb-pdf://asset/standard_fonts/",
      wasmUrl: "kb-pdf://asset/wasm/"
    });
    pdfDocument = await loadingTask.promise;
    const firstPage = await pdfDocument.getPage(1);
    basePageCssWidth = firstPage.getViewport({ scale: 1 }).width * (96 / 72);
    const metadata = await pdfDocument.getMetadata().catch(() => null);
    const metadataTitle = metadata?.info && typeof metadata.info === "object" && "Title" in metadata.info
      ? String(metadata.info.Title || "").trim()
      : "";
    const fallbackTitle = decodeURIComponent(sourceUrl.split("/").pop() || "Document").replace(/\.pdf(?:\?.*)?$/i, "");
    document.title = metadataTitle || fallbackTitle || "PDF";
    pageCountLabel.textContent = `/ ${pdfDocument.numPages}`;
    pageInput.max = String(pdfDocument.numPages);
    linkService.setDocument(pdfDocument);
    pdfViewer.setDocument(pdfDocument);

    window.__starislePdf = {
      sourceUrl,
      getSelectionContext,
      extractText,
      captureCover,
      getLocation: () => ({
        page: activePage,
        scrollRatio: pagesContainer.scrollHeight > pagesContainer.clientHeight
          ? pagesContainer.scrollTop / (pagesContainer.scrollHeight - pagesContainer.clientHeight)
          : 0,
        scale: pdfViewer.currentScale
      })
    };
  } catch (error) {
    console.error(error);
    status.textContent = "This PDF could not be opened.";
  }
}

eventBus.on("pagesinit", () => {
  fitToWidth();
  status.textContent = "";
  window.__knowledgeSelection?.requestHighlights?.();
});

eventBus.on("pagerendered", (event: { pageNumber: number }) => {
  void loadPageText(event.pageNumber);
  window.__starisleReapplyHighlights?.();
  if (event.pageNumber !== 1 || document.documentElement.dataset.pdfLoaded === "true") return;
  document.documentElement.dataset.pdfLoaded = "true";
  window.__knowledgeSelection?.requestHighlights?.();
});

eventBus.on("textlayerrendered", () => {
  window.__starisleReapplyHighlights?.();
});

eventBus.on("pagechanging", (event: { pageNumber: number }) => {
  activePage = event.pageNumber;
  pageInput.value = String(activePage);
});

pagesContainer.addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !event.metaKey) return;

  event.preventDefault();
  const normalizedDelta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL
    ? event.deltaY
    : event.deltaY * 16;
  const eventFactor = Math.min(1.18, Math.max(0.85, Math.exp(-normalizedDelta / 100)));
  gestureScale = gestureScale || pdfViewer.currentScale;
  gestureScale = Math.min(10, Math.max(0.1, gestureScale * eventFactor));
  updateScale(gestureScale / pdfViewer.currentScale, zoomOrigin(event.clientX, event.clientY), 320);

  window.clearTimeout(gestureEndTimer);
  gestureEndTimer = window.setTimeout(() => {
    gestureScale = 0;
  }, 360);
}, { passive: false });

pageInput.addEventListener("change", () => scrollToPage(Number(pageInput.value)));
pageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") scrollToPage(Number(pageInput.value));
});
zoomOutButton.addEventListener("click", () => updateScale(1 / 1.1, zoomOrigin(), 160));
zoomInButton.addEventListener("click", () => updateScale(1.1, zoomOrigin(), 160));
fitWidthButton.addEventListener("click", () => {
  fitToWidth();
});
document.addEventListener("keydown", (event) => {
  if (!event.metaKey && !event.ctrlKey) return;

  if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    updateScale(1.1, zoomOrigin(), 160);
  } else if (event.key === "-") {
    event.preventDefault();
    updateScale(1 / 1.1, zoomOrigin(), 160);
  } else if (event.key === "0") {
    event.preventDefault();
    fitToWidth();
  }
});
window.addEventListener("resize", () => {
  const nextWidth = pagesContainer.clientWidth;
  const toolsPanelOpened = nextWidth < previousContainerWidth - 120;
  previousContainerWidth = nextWidth;

  if (fitWidth || toolsPanelOpened) {
    fitToWidth();
  }
});
window.__knowledgeSelection?.onToolsPanelChanged?.((open) => {
  if (!open) return;

  fitWidth = true;
  fitWidthButton.dataset.active = "true";
  pagesContainer.dataset.fitWidth = "true";
  pagesContainer.scrollLeft = 0;
  window.requestAnimationFrame(() => window.requestAnimationFrame(fitToWidth));
});

void initialize();
