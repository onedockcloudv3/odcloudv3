const {contextBridge, ipcRenderer} = require("electron");

if (location.origin === "https://onedock.cloud" &&
    ["/office", "/office/writer", "/office/sheets", "/office/slides"].includes(location.pathname)) {
  contextBridge.exposeInMainWorld("zunkoOfficeDesktop", {
    readLocalFile: () => ipcRenderer.invoke("office-desktop:read-file"),
    onFileReady: callback => {
      ipcRenderer.on("office-desktop:file-ready", () => callback());
    },
  });
}
