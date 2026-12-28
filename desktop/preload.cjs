const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("shengyuDesktop", {
  notifyAudioComplete: (title, body) => ipcRenderer.send("audio-complete", title, body),
});
