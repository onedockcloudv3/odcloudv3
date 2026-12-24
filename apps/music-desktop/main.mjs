import {app, BrowserWindow, Menu, ipcMain, session} from "electron";
import {extname} from "node:path";
import {pathToFileURL} from "node:url";
import {fileURLToPath} from "node:url";

const origin = "https://onedock.cloud";
const music = origin + "/drive?view=music";
const setup = {width: 1260, height: 840, minWidth: 480, minHeight: 480};
let window;
let localWindow;
let uploading = false;
const localPage = fileURLToPath(new URL('./local.html', import.meta.url));
const localURL = pathToFileURL(localPage).href;
const audioExtensions = new Set(['.mp3','.wav','.m4a','.aac','.ogg','.oga','.opus','.flac']);
const maxUpload = 50 * 1024 * 1024;

function allowedPage(url) {
  if (!URL.canParse(url)) return false;
  const page = new URL(url);
  return page.origin === origin && (page.pathname === "/account" ||
    (page.pathname === "/drive" && page.searchParams.get("view") === "music"));
}

function openMusic() {
  window = new BrowserWindow({
    ...setup,
    title: "OneDock Music",
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: fileURLToPath(new URL("./music-preload.cjs", import.meta.url)),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      partition: "persist:zunko-music",
    },
  });

  const contents = window.webContents;
  contents.session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  contents.session.setPermissionCheckHandler(() => false);
  for (const eventName of ["will-navigate", "will-redirect"]) {
    contents.on(eventName, (event, url) => {
      if (!allowedPage(event.url ?? url)) event.preventDefault();
    });
  }
  contents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame && !allowedPage(url)) void contents.loadURL(music).catch(() => {});
  });
  window.on("page-title-updated", event => event.preventDefault());
  contents.setWindowOpenHandler(() => ({action: "deny"}));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label: "Music", submenu: [
      {label: "On this device", accelerator: "Ctrl+O", click: () => openLocal()},
      {label: "Open library", accelerator: "Ctrl+L", click: () => {if (!window) openMusic(); else {window.focus(); void window.loadURL(music).catch(() => {});}}},
      {role: "reload"},
      {role: "quit"},
    ]},
    {role: "editMenu"},
  ]));
  window.on("closed", () => {window = undefined;});
  void window.loadURL(music).catch(() => {});
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    if (localWindow) localWindow.focus();
    else window?.focus();
  });
  app.whenReady().then(() => {
    app.setAppUserModelId("com.digitaloriginstudios.zunko.music");
    openMusic();
    app.on("activate", () => {if (!window) openMusic();});
  });
  app.on("window-all-closed", () => app.quit());
}

function openLocal(mode = "browse") {
  if (localWindow) {
    localWindow.focus();
    if (mode === "upload") localWindow.webContents.send("music:show-upload");
    return;
  }
  localWindow = new BrowserWindow({
    width: 920, height: 700, minWidth: 420, minHeight: 420, title: "OneDock Music — On this device",
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: fileURLToPath(new URL("./local-preload.cjs", import.meta.url)),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  localWindow.webContents.on("will-navigate", event => event.preventDefault());
  localWindow.webContents.setWindowOpenHandler(() => ({action: "deny"}));
  localWindow.on("closed", () => {localWindow = undefined;});
  void localWindow.loadFile(localPage, {query: {mode}}).catch(() => {});
}

function localRequest(event) {
  if (event.sender !== localWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url.split("?")[0] !== localURL) throw Error("This action is available only in the local music library.");
}

function cloudRequest(event) {
  if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame) return false;
  const page = new URL(event.senderFrame.url);
  return page.origin === origin && page.pathname === "/drive" && page.searchParams.get("view") === "music";
}

ipcMain.on("music:open-local", (event, mode) => {
  if (cloudRequest(event)) openLocal(mode === "upload" ? "upload" : "browse");
});

ipcMain.handle("music:upload-local", async (event, track) => {
  localRequest(event);
  if (uploading) throw Error("Wait for the current upload to finish.");
  if (typeof track?.name !== "string" || [...track.name].length > 200 ||
      /[\\/\x00-\x1f\x7f]/.test(track.name) || !audioExtensions.has(extname(track.name).toLowerCase()) ||
      !(track.bytes instanceof Uint8Array) || !track.bytes.length || track.bytes.length > maxUpload ||
      typeof track.id !== "string" || !/^[0-9a-f-]{36}$/i.test(track.id)) {
    throw Error("Choose a supported audio file up to 50 MiB.");
  }
  uploading = true;
  try {
    const cookies = await (window?.webContents.session ?? session.fromPartition("persist:zunko-music"))
      .cookies.get({url: origin, name: "__Host-zunko_session"});
    const auth = cookies.find(cookie => cookie.secure && cookie.httpOnly && cookie.hostOnly);
    if (!auth) throw Error("Sign in to the OneDock Music library before uploading.");
    async function drive(path, body, headers = {}) {
      const response = await fetch(origin + "/api/account/drive/" + path, {
        method: body === undefined ? "GET" : "POST", body, redirect: "error",
        signal: AbortSignal.timeout(120000),
        headers: {Cookie: auth.name + "=" + auth.value, Origin: origin, ...headers},
      });
      if (response.status === 401) throw Error("Sign in to the OneDock Music library before uploading.");
      const data = await response.json();
      if (!response.ok) {
        const error = Error(data.error || "The Drive request could not be completed.");
        error.status = response.status;
        throw error;
      }
      return data;
    }
    async function musicFolder() {
      for (let page = 1; page <= 100; page++) {
        const data = await drive("folders?" + new URLSearchParams({page}));
        if (!data.filesEnabled) throw Error("Drive storage is unavailable.");
        const folder = data.folders.find(folder => folder.name.toLowerCase() === "music");
        if (folder) return folder.id;
        if (!data.hasMore) return null;
      }
      throw Error("Could not locate a Music folder in Drive.");
    }
    let folder = await musicFolder();
    if (!folder) {
      try {
        const created = await drive("create", JSON.stringify({name: "Music", parentId: null}),
          {"Content-Type": "application/json"});
        folder = created.folder.id;
      } catch (error) {
        if (error.status !== 409) throw error;
        folder = await musicFolder();
        if (!folder) throw error;
      }
    }
    await drive("upload?" + new URLSearchParams({folder, upload: track.id}), track.bytes, {
      "Content-Type": "application/octet-stream",
      "X-OneDock-File-Name": encodeURIComponent(track.name),
    });
    if (window && allowedPage(window.webContents.getURL())) window.webContents.send("music:library-updated");
  } finally {
    uploading = false;
  }
});
