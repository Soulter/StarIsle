const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__knowledgeSelection", {
  sendAction: (payload) => ipcRenderer.send("selection:action", payload)
});
