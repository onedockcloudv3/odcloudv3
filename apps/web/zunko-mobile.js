(()=>{
  // Each workspace owns one real submenu control. Do not inject a second
  // sidebar toggle: it hid the nav containing the actual app menu controls.
  if("serviceWorker" in navigator&&window.isSecureContext){
    navigator.serviceWorker.register("/zunko-sw.js?v=export-download-20261224",{scope:"/"}).catch(()=>{});
  }
})();
