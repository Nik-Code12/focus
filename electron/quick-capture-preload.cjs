const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("quickCapture", {
  onInit: (cb) => {
    const handler = (_event, meta) => cb(meta);
    ipcRenderer.on("quick-capture:init", handler);
    return () => ipcRenderer.removeListener("quick-capture:init", handler);
  },
  submit: (payload) => ipcRenderer.send("quick-capture:submit", payload),
  onResult: (cb) => {
    const handler = (_event, result) => cb(result);
    ipcRenderer.on("quick-capture:result", handler);
    return () => ipcRenderer.removeListener("quick-capture:result", handler);
  },
  close: () => ipcRenderer.send("quick-capture:close"),
});
