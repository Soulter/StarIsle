const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__knowledgeSelection", {
  sendAction: (payload) => ipcRenderer.send("selection:action", payload),
  lookupWord: (payload) => ipcRenderer.invoke("wordbook:lookup", payload),
  saveWord: (payload) => ipcRenderer.invoke("wordbook:save", payload)
});
