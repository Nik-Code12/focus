const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("focusDesktop", {
  isElectron: true,
  platform: process.platform,
});
