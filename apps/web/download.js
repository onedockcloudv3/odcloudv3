async function showWindowsDownload(product) {
  const status = document.getElementById("windows-" + product + "-status");
  const link = document.getElementById("windows-" + product + "-download");
  const checksum = document.getElementById("windows-" + product + "-checksum");
  try {
    const response = await fetch("https://onedock.cloud/api/downloads/windows-" + product, {cache: "no-store"});
    if (!response.ok) throw new Error("Installer information is unavailable.");
    const {release} = await response.json();
    if (!release) {
      status.textContent = "The standalone Windows installer is not yet available.";
      return;
    }
    link.href = "https://onedock.cloud/download/windows-" + product;
    link.hidden = false;
    status.textContent = "Latest version " + release.version + " · " + (release.bytes / 1_000_000).toFixed(0) + " MB";
    checksum.textContent = "SHA-256 " + release.sha256;
    checksum.hidden = false;
  } catch {
    status.textContent = "Installer information is unavailable. Refresh to try again.";
  }
}
void showWindowsDownload("drive");
void showWindowsDownload("drive-portable");
