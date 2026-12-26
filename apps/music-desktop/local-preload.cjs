const {contextBridge, ipcRenderer} = require("electron");
contextBridge.exposeInMainWorld("localMusic", {
  upload: track => ipcRenderer.invoke("music:upload-local", track),
  onShowUpload: callback => ipcRenderer.on("music:show-upload", () => callback()),
});
