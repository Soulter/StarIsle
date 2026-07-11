const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__knowledgeSelection", {
  sendAction: (payload) => ipcRenderer.send("selection:action", payload),
  closePreview: () => ipcRenderer.send("browser:close-preview"),
  expandPreview: () => ipcRenderer.send("browser:expand-preview"),
  lookupWord: (payload) => ipcRenderer.invoke("wordbook:lookup", payload),
  saveWord: (payload) => ipcRenderer.invoke("wordbook:save", payload),
  translateText: (payload) => ipcRenderer.invoke("translation:translate-selection", payload),
  updateTranslationPanel: (payload) => ipcRenderer.send("translation:panel-event", payload),
  focusExcerpt: (excerptId) => ipcRenderer.send("excerpt:focus", excerptId),
  requestHighlights: () => ipcRenderer.send("highlights:request"),
  onTranslationPanelClosed: (listener) => {
    const wrapped = () => listener();
    ipcRenderer.on("translation:panel-closed", wrapped);

    return () => ipcRenderer.removeListener("translation:panel-closed", wrapped);
  },
  onToolsPanelChanged: (listener) => {
    const wrapped = (_event, open) => listener(Boolean(open));
    ipcRenderer.on("browser:tools-panel-changed", wrapped);

    return () => ipcRenderer.removeListener("browser:tools-panel-changed", wrapped);
  }
});

function requestCurrentHighlights() {
  ipcRenderer.send("highlights:request");
}

window.addEventListener("DOMContentLoaded", requestCurrentHighlights, { once: true });
window.addEventListener("load", () => {
  requestCurrentHighlights();
  window.setTimeout(requestCurrentHighlights, 360);
  window.setTimeout(requestCurrentHighlights, 1200);
}, { once: true });
