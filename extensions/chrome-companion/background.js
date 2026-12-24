const API = "https://onedock.cloud/api/account/";
const TOKEN = "onedockCompanionDriveToken";
const DOWNLOAD_HISTORY = "onedockCompanionDownloadHistory";
const DOWNLOAD_SETTINGS = "onedockCompanionDownloadSettings";

async function getToken() {
  const stored = await chrome.storage.local.get(TOKEN);
  const token = stored[TOKEN];
  return token && token.expires_at > Date.now() ? token : null;
}

async function uploadToDrive(name, blob) {
  const token = await getToken();
  if (!token) throw new Error("Connect OneDock Drive in the Companion popup.");
  const uploadId = crypto.randomUUID();
  const response = await fetch(API + "companion/drive/upload?upload=" + uploadId, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token.access_token,
      "Content-Type": "application/octet-stream",
      "X-Zunko-File-Name": encodeURIComponent(name)
    },
    body: blob
  });
  if (!response.ok) throw new Error("Drive upload failed (" + response.status + ").");
  return response.json();
}

function fileExtension(item) {
  const raw = (item.filename || item.url || "").split(/[?#]/)[0];
  const name = raw.split(/[\\\\/]/).pop() || "";
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "other";
}

function categoryFor(item) {
  const ext = fileExtension(item);
  const groups = {
    Documents: ["pdf", "doc", "docx", "txt", "rtf", "odt"],
    Spreadsheets: ["xls", "xlsx", "csv"],
    Presentations: ["ppt", "pptx"],
    Images: ["jpg", "jpeg", "png", "gif", "webp", "svg"],
    Audio: ["mp3", "wav", "m4a"],
    Video: ["mp4", "mov", "webm"],
    Archives: ["zip", "rar", "7z", "gz"],
    Applications: ["exe", "msi", "dmg"]
  };
  for (const [category, extensions] of Object.entries(groups)) {
    if (extensions.includes(ext)) return category;
  }
  return "Other";
}

async function saveDownload(item, patch = {}) {
  const stored = await chrome.storage.local.get(DOWNLOAD_HISTORY);
  const history = Array.isArray(stored[DOWNLOAD_HISTORY]) ? stored[DOWNLOAD_HISTORY] : [];
  const entry = {
    id: item.id,
    filename: item.filename || "",
    url: item.url || "",
    state: item.state || "in_progress",
    bytesReceived: item.bytesReceived || 0,
    totalBytes: item.totalBytes || 0,
    category: categoryFor(item),
    updatedAt: Date.now(),
    ...patch
  };
  const index = history.findIndex(row => row.id === item.id);
  if (index >= 0) history[index] = { ...history[index], ...entry };
  else history.unshift(entry);
  await chrome.storage.local.set({ [DOWNLOAD_HISTORY]: history.slice(0, 300) });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "onedock-save-link", title: "Save link shortcut to OneDock Drive", contexts: ["link"] });
    chrome.contextMenus.create({ id: "onedock-save-download", title: "Save linked file to OneDock Drive", contexts: ["link"] });
    chrome.contextMenus.create({ id: "onedock-save-image", title: "Save image to OneDock Drive", contexts: ["image"] });
    chrome.contextMenus.create({ id: "onedock-save-page", title: "Save page link to OneDock Drive", contexts: ["page"] });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const target = info.linkUrl || info.srcUrl || (tab && tab.url);
    if (!target || !/^https?:/i.test(target)) throw new Error("Only web links can be saved.");
    const rawName = info.selectionText || (tab && tab.title) || new URL(target).hostname;
    const name = rawName.split("").map(char => "/\\\\:*?\"<>|".includes(char) ? " " : char).join("").slice(0, 150);
    if (info.srcUrl || info.menuItemId === "onedock-save-download") {
      const response = await fetch(target);
      if (!response.ok) throw new Error("Could not retrieve linked file.");
      const blob = await response.blob();
      const path = new URL(target).pathname;
      const dot = path.lastIndexOf(".");
      const extension = dot >= 0 ? path.slice(dot + 1).replace(/[^a-z0-9]/gi, "").slice(0, 8) : "bin";
      await uploadToDrive(name + "." + (extension || "bin"), blob);
    } else {
      const shortcut = new Blob(["[InternetShortcut]\\r\\nURL=" + target + "\\r\\n"], { type: "text/plain" });
      await uploadToDrive(name + ".url", shortcut);
    }
    chrome.action.setBadgeText({ text: "✓", tabId: tab && tab.id });
    chrome.action.setBadgeBackgroundColor({ color: "#1674d1" });
  } catch (error) {
    console.warn("OneDock context save failed:", error.message);
  }
});

chrome.downloads.onCreated.addListener(item => {
  saveDownload(item).catch(error => console.warn("Download history:", error.message));
});

chrome.downloads.onChanged.addListener(async delta => {
  try {
    const matches = await chrome.downloads.search({ id: delta.id });
    const item = matches[0];
    if (!item) return;
    await saveDownload(item);
    if (delta.state && delta.state.current === "complete") {
      const settings = (await chrome.storage.local.get(DOWNLOAD_SETTINGS))[DOWNLOAD_SETTINGS] || {};
      if (settings.duplicateAlerts === false) return;
      const matchesByUrl = await chrome.downloads.search({ url: item.url });
      const duplicates = matchesByUrl.filter(row => row.id !== item.id && row.state === "complete");
      if (duplicates.length) {
        chrome.notifications.create("onedock-duplicate-" + item.id, {
          type: "basic",
          iconUrl: "icon128.png",
          title: "Possible duplicate download",
          message: "This file may already have been downloaded. Check Downloads Manager."
        });
      }
    }
  } catch (error) {
    console.warn("Download monitor:", error.message);
  }
});

chrome.downloads.onDeterminingFilename.addListener(async (item, suggest) => {
  try {
    const stored = await chrome.storage.local.get(DOWNLOAD_SETTINGS);
    const settings = stored[DOWNLOAD_SETTINGS] || { organise: true };
    if (settings.organise === false) {
      suggest();
      return;
    }
    const original = item.filename || "download";
    const parts = original.split(/[\\\\/]/);
    const filename = parts[parts.length - 1] || "download";
    suggest({ filename: categoryFor(item) + "/" + filename, conflictAction: "uniquify" });
  } catch (error) {
    console.warn("Download organisation:", error.message);
    suggest();
  }
});
