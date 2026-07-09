const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("knowledgeBrowser", {
  platform: process.platform,
  browser: {
    open: (url) => ipcRenderer.invoke("browser:open", url),
    hide: () => ipcRenderer.invoke("browser:hide"),
    setPanelOpen: (open) => ipcRenderer.invoke("browser:set-panel-open", open),
    setLayout: (layout) => ipcRenderer.invoke("browser:set-layout", layout),
    goBack: () => ipcRenderer.invoke("browser:go-back"),
    goForward: () => ipcRenderer.invoke("browser:go-forward"),
    reload: () => ipcRenderer.invoke("browser:reload"),
    stop: () => ipcRenderer.invoke("browser:stop"),
    onState: (listener) => {
      const wrapped = (_event, state) => listener(state);
      ipcRenderer.on("browser:state", wrapped);

      return () => ipcRenderer.removeListener("browser:state", wrapped);
    }
  }
});
