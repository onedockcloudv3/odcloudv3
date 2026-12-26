const id=chrome.runtime.id;
document.getElementById("extensionId").textContent=id;
document.getElementById("copyId").addEventListener("click",async()=>{
  const status=document.getElementById("copyStatus");
  try{await navigator.clipboard.writeText(id);status.textContent="Extension ID copied.";}
  catch{status.textContent="Copy unavailable. Select and copy the ID above.";}
});
