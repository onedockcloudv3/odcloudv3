export function filePreview({focusFallback}) {
  const dialog = document.querySelector("#preview-dialog");
  const title = document.querySelector("#preview-title");
  const image = document.querySelector("#preview-image");
  const pdf = document.querySelector("#preview-pdf");
  const external = document.querySelector("#preview-external");
  const download = document.querySelector("#preview-download");
  const status = document.querySelector("#preview-status");
  const navigation = document.querySelector("#image-navigation");
  const position = document.querySelector("#preview-position");
  const previous = document.querySelector("#previous-image");
  const next = document.querySelector("#next-image");
  let pageImages = [];
  let gallery = [];
  let index = 0;
  let trigger;

  const panel=document.createElement("section");panel.className="pdf-light-viewer";panel.hidden=true;dialog.append(panel);
  panel.innerHTML='<div class="pdf-light-header"><span class="pdf-mark">PDF</span><div><strong class="pdf-name"></strong><small class="pdf-meta"></small></div><button data-action="native">Browser viewer</button><button data-action="print">Print</button><a data-action="download">Download</a><button data-action="share">Share</button><button data-action="edit">Edit PDF</button><button data-action="expand" aria-label="Expand viewer">⤢</button><button data-action="close" aria-label="Close PDF">×</button></div><div class="pdf-light-toolbar"><button data-action="thumbs" aria-label="Toggle thumbnails">▦</button><button data-action="prev" aria-label="Previous page">‹</button><input type="number" min="1" value="1" aria-label="Page number"><span class="pdf-count"></span><button data-action="next" aria-label="Next page">›</button><button data-action="minus" aria-label="Zoom out">−</button><select aria-label="Zoom"><option value="0">Fit width</option><option value=".75">75%</option><option value="1" selected>100%</option><option value="1.25">125%</option><option value="1.5">150%</option><option value="2">200%</option></select><button data-action="plus" aria-label="Zoom in">+</button><input type="search" placeholder="Search in document…" aria-label="Search document"><button data-action="search">Find</button></div><div class="pdf-light-body"><aside aria-label="Page thumbnails"></aside><div class="pdf-light-paper"><canvas aria-label="PDF page"></canvas></div></div><p class="pdf-light-status" role="status"></p>';
  const q=s=>panel.querySelector(s), action=(name,fn)=>q('[data-action="'+name+'"]').onclick=fn;
  let nativeURL,task,doc,currentFile,page=1,epoch=0,renderEpoch=0,searchEpoch=0;
  const report=t=>q(".pdf-light-status").textContent=t;
  function disposePDF(){if(nativeURL)URL.revokeObjectURL(nativeURL);nativeURL=null;q(".pdf-native-frame")?.remove();epoch++;renderEpoch++;searchEpoch++;if(task)void task.destroy().catch(()=>{});task=null;doc=null;panel.hidden=true;dialog.classList.remove("pdf-preview-mode","pdf-expanded");}
  async function paintPDF(n){if(!doc)return;const source=doc,token=++renderEpoch;page=Math.max(1,Math.min(source.numPages,n));q('input[type=number]').value=page;const p=await source.getPage(page),unit=p.getViewport({scale:1}),zoom=Number(q("select").value)||Math.max(.25,(q(".pdf-light-paper").clientWidth-32)/unit.width),v=p.getViewport({scale:Math.min(zoom,2400/Math.max(unit.width,unit.height))}),c=document.createElement("canvas");c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);await p.render({canvas:c,canvasContext:c.getContext("2d",{alpha:false}),viewport:v,background:"rgb(255,255,255)"}).promise;if(token!==renderEpoch)return;const target=q(".pdf-light-paper canvas");target.hidden=false;target.width=c.width;target.height=c.height;target.getContext("2d",{alpha:false}).drawImage(c,0,0);const pixels=target.getContext("2d").getImageData(0,0,target.width,target.height).data;let ink=false;for(let k=0;k<pixels.length;k+=4){if(pixels[k]<245||pixels[k+1]<245||pixels[k+2]<245){ink=true;break;}}if(!ink){report("Page appears blank. Use Browser viewer to check the original PDF.");}else report("");target.setAttribute("aria-label","PDF page "+page);for(const b of q("aside").children)b.setAttribute("aria-current",String(Number(b.dataset.page)===page));}
  const go=n=>void paintPDF(n).catch(e=>report(e.message));
  async function openPDF(file,url){disposePDF();const token=epoch;currentFile=file;panel.hidden=false;dialog.classList.add("pdf-preview-mode");pdf.hidden=true;external.hidden=true;navigation.hidden=true;q(".pdf-name").textContent=file.name;q(".pdf-meta").textContent="Loading PDF…";q('[data-action="download"]').href=download.href;q("aside").replaceChildren();q("select").value="0";q(".pdf-count").textContent="";q(".pdf-light-paper canvas").hidden=true;report("Loading document…");try{const {getDocument,GlobalWorkerOptions}=await import("/pdf-renderer.mjs");if(token!==epoch)return;GlobalWorkerOptions.workerSrc="/pdf-worker.mjs";const response=await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error'});if(!response.ok)throw Error('PDF server request failed (HTTP '+response.status+')');const bytes=new Uint8Array(await response.arrayBuffer());if(!new TextDecoder().decode(bytes.subarray(0,1024)).includes("%PDF-"))throw Error("Server did not return a PDF document.");if(token!==epoch)return;nativeURL=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));task=getDocument({data:bytes,isEvalSupported:false,useWasm:false,useSystemFonts:true});const source=await task.promise;if(token!==epoch)return;doc=source;q(".pdf-meta").textContent=source.numPages+" pages"+(Number.isFinite(Number(file.bytes))?" · "+(Number(file.bytes)/1048576).toFixed(2)+" MiB":"");q(".pdf-count").textContent="/ "+source.numPages;q('input[type=number]').max=source.numPages;await paintPDF(1);for(let n=1;n<=source.numPages;n++){if(token!==epoch)return;const b=document.createElement("button");b.dataset.page=n;b.textContent="Page "+n;b.onclick=()=>go(n);b.setAttribute("aria-current",String(n===page));q("aside").append(b);if(n<=100){const p=await source.getPage(n),v=p.getViewport({scale:100/p.getViewport({scale:1}).width}),c=document.createElement("canvas");c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);await p.render({canvas:c,canvasContext:c.getContext("2d",{alpha:false}),viewport:v,background:"rgb(255,255,255)"}).promise;if(token!==epoch)return;b.prepend(c);}}}catch(e){if(token===epoch){q(".pdf-meta").textContent="Preview unavailable";q(".pdf-light-paper canvas").hidden=true;report("PDF preview unavailable: "+e.message+". Use Browser viewer, Download or Edit PDF.");}}}
  action("native",()=>{if(!nativeURL){report("PDF is still loading.");return;}window.open(nativeURL,"_blank","noopener");});
  action("prev",()=>go(page-1));action("next",()=>go(page+1));q('input[type=number]').onchange=e=>go(Number(e.target.value)||1);q("select").onchange=()=>go(page);
  for(const [name,delta] of [["minus",-1],["plus",1]])action(name,()=>{const s=q("select");s.selectedIndex=Math.max(0,Math.min(s.options.length-1,s.selectedIndex+delta));go(page);});
  action("thumbs",()=>panel.classList.toggle("pdf-hide-thumbs"));action("expand",()=>dialog.classList.toggle("pdf-expanded"));action("close",()=>dialog.close());action("edit",()=>{if(currentFile)location.href="/office/pdf?"+new URLSearchParams({source:currentFile.id,name:currentFile.name});});
  action("print",()=>{if(currentFile)window.open("/api/account/drive/read-pdf?"+new URLSearchParams({id:currentFile.id}),"_blank","noopener");report("PDF opened in a new tab. Use the browser Print command.");});
  action("share",()=>{if(currentFile){dialog.close();const event=new CustomEvent("zunko-pdf-share",{detail:currentFile});document.dispatchEvent(event);}});
  async function findPDF(){const term=q('input[type=search]').value.trim().toLowerCase(),source=doc,token=++searchEpoch;if(!term||!source)return;report("Searching…");try{for(let offset=0;offset<source.numPages;offset++){const n=(page+offset)%source.numPages+1,p=await source.getPage(n),content=await p.getTextContent();if(token!==searchEpoch)return;if(content.items.map(x=>x.str||"").join(" ").toLowerCase().includes(term)){go(n);report("Match on page "+n);return;}}report("No matching selectable text found.");}catch(e){if(token===searchEpoch)report(e.message);}}
  action("search",()=>void findPDF());q('input[type=search]').onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();void findPDF();}};
  function show(file) {disposePDF();
    const query = new URLSearchParams({id: file.id});
    title.textContent = file.name;
    download.href = "/api/account/drive/download?" + query;
    status.textContent = "";
    image.hidden = !file.image_preview;
    pdf.hidden = external.hidden = !file.pdf_preview;
    navigation.hidden = gallery.length < 2;
    if (file.image_preview) {
      image.alt = file.name;
      image.src = "/api/account/drive/preview?" + query + "&opened=true";
      previous.disabled = index === 0;
      next.disabled = index === gallery.length - 1;
      position.textContent = (index + 1) + " / " + gallery.length;
    } else {
      void openPDF(file,"/api/account/drive/read-pdf?" + query + "&opened=true");
    }
  }

  function step(offset) {
    if (!gallery[index + offset]) return;
    const focused = document.activeElement;
    index += offset;
    show(gallery[index]);
    if (focused === previous && previous.disabled) next.focus();
    if (focused === next && next.disabled) previous.focus();
  }

  image.addEventListener("error", () => {
    if (dialog.open && !image.hidden) status.textContent = "Could not load this image. You can download it instead.";
  });
  previous.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  dialog.addEventListener("keydown", event => {
    if (navigation.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") step(1);
    else return;
    event.preventDefault();
  });
  document.querySelector("#close-preview").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    disposePDF();image.removeAttribute("src");
    pdf.removeAttribute("src");
    if (trigger?.isConnected) trigger.focus();
    else focusFallback();
  });

  function openFile(file, source) {
    trigger = source;
    index = pageImages.findIndex(item => item.id === file.id);
    gallery = index < 0 ? [] : pageImages;
    dialog.showModal();
    show(file);
  }

  return {
    openFile,
    close() {if (dialog.open) dialog.close();},
    setFiles(files) {pageImages = files.filter(file => file.image_preview);},
    button(file) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "preview-file";
      button.textContent = file.image_preview ? "View image" : "View PDF";
      button.setAttribute("aria-label", button.textContent + " " + file.name);
      button.addEventListener("click", () => openFile(file, button));
      return button;
    },
  };
}
