import {app, BrowserWindow, Menu, dialog, ipcMain, shell} from "electron";
import {access, open} from "node:fs/promises";
import {join} from "node:path";
import {basename, extname, isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
import {convertLocalOffice, findLibreOffice, legacyExtensions, maxOfficeBytes} from "./legacy-office.mjs";

const origin = "https://onedock.cloud";
const library = origin + "/office";
const officePaths = new Set(["/office", "/office/writer", "/office/sheets", "/office/slides"]);
const pdfPath = "/office/pdf";
const extensions = new Set([".docx", ".xlsx", ".pptx", ...legacyExtensions]);
let window;
let pendingFile;
let reading = false;

function page(url) {
  if (!URL.canParse(url)) return null;
  const value = new URL(url);
  return value.origin === origin ? value : null;
}

function officePage(url) {
  return officePaths.has(page(url)?.pathname);
}

function launchFile(args) {
  return args.find(value => isAbsolute(value) && extensions.has(extname(value).toLowerCase()));
}

function queueFile(file) {
  if (!file) return;
  pendingFile = file;
  if (officePage(window.webContents.getURL())) {
    window.webContents.send("office-desktop:file-ready");
  } else {
    void window.loadURL(library).catch(() => {});
  }
}

async function chooseFile() {
  const result = await dialog.showOpenDialog(window, {
    properties: ["openFile"],
    filters: [{name: "Microsoft Office files", extensions: [...extensions].map(ext => ext.slice(1))}],
  });
  if (!result.canceled) queueFile(result.filePaths[0]);
}

ipcMain.handle("office-desktop:read-file", async event => {
  if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame ||
      !officePage(event.senderFrame.url)) {
    throw Error("Office desktop file access is unavailable on this page.");
  }
  if (!pendingFile || reading) return null;

  const path = pendingFile;
  pendingFile = undefined;
  reading = true;
  try {
    const file = await open(path, "r");
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > maxOfficeBytes) throw Error("Choose an Office file up to 5 MB.");
      const content = Buffer.alloc(info.size + 1);
      let total = 0;
      while (total < content.length) {
        const {bytesRead} = await file.read(content, total, content.length - total, total);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total !== info.size) throw Error("The file changed while it was being opened. Try again.");
      const name = basename(path);
      const bytes = content.subarray(0, total);
      if (!legacyExtensions.includes(extname(name).toLowerCase())) return {name,bytes};
      const executable = await findLibreOffice();
      if (!executable) {
        const choice = await dialog.showMessageBox(window, {
          title:"LibreOffice is required", message:"Install LibreOffice to open .doc, .xls, and .ppt files.",
          detail:"LibreOffice is free. Once it is installed, open your file again in OneDock Office.",
          buttons:["Get LibreOffice","Cancel"],defaultId:0,cancelId:1,
        });
        if (choice.response===0) await shell.openExternal("https://www.libreoffice.org/download/download-libreoffice/");
        return null;
      }
      return await convertLocalOffice(name,bytes,executable);
    } finally {
      await file.close();
    }
  } finally {
    reading = false;
    if (pendingFile && window && officePage(window.webContents.getURL())) {
      window.webContents.send("office-desktop:file-ready");
    }
  }
});

function createWindow() {
  window = new BrowserWindow({
    title: "OneDock Office Suite",
    width: 1360, height: 860, minWidth: 620, minHeight: 520,
    webPreferences: {
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      partition: "persist:zunko-office",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const contents = window.webContents;
  contents.session.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  contents.session.setPermissionCheckHandler(() => false);
  for (const eventName of ["will-navigate", "will-redirect"]) {
    contents.on(eventName, (event, url) => {
      const target = page(event.url ?? url);
      if (!target || !(officePaths.has(target.pathname) ||
          [pdfPath, "/account", "/drive", "/photos", "/"].includes(target.pathname))) event.preventDefault();
    });
  }
  contents.setWindowOpenHandler(() => ({action: "deny"}));
  contents.session.on("will-download", (event, item, sender) => {
    if (sender !== contents || !(officePage(sender.getURL()) || page(sender.getURL())?.pathname === pdfPath)) {
      event.preventDefault();
      return;
    }
    item.setSaveDialogOptions({title: "Save a local copy"});
  });
  window.on("closed", () => {window = undefined;});
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label: "File", submenu: [
      {label: "Open local file…", accelerator: "Ctrl+O", click: () => {void chooseFile().catch(error => dialog.showErrorBox("Open file", error.message));}},
      {label: "Office library", accelerator: "Ctrl+L", click: () => {void window?.loadURL(library).catch(() => {});}},
      {role: "reload"},
      {role: "quit"},
    ]},
    {role: "editMenu"},
  ]));
  void window.loadURL(library).catch(() => {});
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pendingFile = launchFile(process.argv.slice(1));
  app.on("second-instance", (_event, args) => {
    if (!window) return;
    queueFile(launchFile(args.slice(1)));
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(() => {
    app.setAppUserModelId("com.digitaloriginstudios.zunko.office");
    createWindow();
    void startUpdates().catch(error => console.warn("Office updater unavailable:", error.message));
  });
  app.on("window-all-closed", () => app.quit());
}

async function startUpdates() {
  if (!app.isPackaged || process.platform !== "win32") return;
  try {
    await access(join(process.resourcesPath, "app-update.yml"));
  } catch {
    return;
  }
  const {default: updaterPackage} = await import("electron-updater");
  const updater = updaterPackage.autoUpdater;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on("error", error => console.warn("Office update check failed:", error.message));
  updater.on("update-downloaded", () => {
    if (window) void dialog.showMessageBox(window, {
      title: "OneDock Office update",
      message: "A verified update is ready. It will install when you quit OneDock Office.",
    }).catch(() => {});
  });
  const check = () => void updater.checkForUpdates().catch(() => {});
  check();
  const timer = setInterval(check, 6 * 60 * 60 * 1000);
  timer.unref();
}
