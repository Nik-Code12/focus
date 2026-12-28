const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("focusDesktop", {
  isElectron: true,
  platform: process.platform,
  // `cb` adds the capture and returns where it went; that is sent back as the delivery ack.
  onQuickCapture: (cb) => {
    const handler = (_event, payload) => {
      const result = cb(payload);
      if (result && typeof result.id === "string") ipcRenderer.send("quick-capture:ack", result);
    };
    ipcRenderer.on("quick-capture:add", handler);
    ipcRenderer.send("quick-capture:ready");
    return () => ipcRenderer.removeListener("quick-capture:add", handler);
  },
  syncQuickCaptureMeta: (meta) => {
    ipcRenderer.send("quick-capture:sync-meta", meta);
  },
  openQuickCapture: () => {
    ipcRenderer.send("quick-capture:open");
  },
  openDataFolder: () => {
    ipcRenderer.send("data-folder:open");
  },
  // The main process shows a Windows notification at `at` unless the window is focused.
  scheduleSprintAlert: (alert) => {
    ipcRenderer.send("sprint-alert:schedule", alert);
  },
  cancelSprintAlert: () => {
    ipcRenderer.send("sprint-alert:cancel");
  },
  scheduleEveningAlert: (alert) => {
    ipcRenderer.send("evening-alert:schedule", alert);
  },
  getDesktopSettings: () => ipcRenderer.invoke("desktop-settings:get"),
  setDesktopSettings: (patch) => ipcRenderer.invoke("desktop-settings:set", patch),
});
