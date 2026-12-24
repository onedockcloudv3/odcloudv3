(() => {
  const message = document.querySelector("#message");
  const report = error => {
    const detail = error instanceof Error ? error.message : String(error || "Unknown module startup failure");
    console.error("OneDock Drive module failed to start:", error);
    if (message) {
      message.dataset.error = "true";
      message.textContent = "Drive could not start: " + detail;
    }
  };
  import("/drive.js?v=music-library-first-page-20261221-4").catch(report);
})();
