const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("shengyuDesktop", {
  notifyAudioComplete: (title, body, options) => ipcRenderer.send("audio-complete", title, body, options),
  getAppInfo: () => ipcRenderer.invoke("get-app-info"),
  checkUpdates: () => ipcRenderer.send("check-updates"),
  installUpdate: () => ipcRenderer.send("install-update"),
  onUpdateStatus: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("update-status", listener);
    return () => ipcRenderer.removeListener("update-status", listener);
  },
});
