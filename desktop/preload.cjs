const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("shengyuDesktop", {
  notifyAudioComplete: (title, body, options) => ipcRenderer.send("audio-complete", title, body, options),
});
