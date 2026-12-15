const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("focusDesktop", {
  isElectron: true,
  platform: process.platform,
  onQuickCapture: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on("quick-capture:add", handler);
    return () => ipcRenderer.removeListener("quick-capture:add", handler);
  },
  syncQuickCaptureMeta: (meta) => {
    ipcRenderer.send("quick-capture:sync-meta", meta);
  },
  openQuickCapture: () => {
    ipcRenderer.send("quick-capture:open");
  },
  getDesktopSettings: () => ipcRenderer.invoke("desktop-settings:get"),
  setDesktopSettings: (patch) => ipcRenderer.invoke("desktop-settings:set", patch),
});
