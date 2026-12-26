import {importWord, exportWord} from "./office-word.js";
import {importExcel, excelPackage} from "./office-excel.js";
import {importPowerpoint, powerpointPackage} from "./office-powerpoint.js";

const formats = {
  docx: {kind: "writer", read: importWord},
  xlsx: {kind: "sheets", read: importExcel},
  pptx: {kind: "slides", read: importPowerpoint},
};

export function columnName(index) {
  let name = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name;
  }
  return name;
}

export async function readOfficeFile(file, cleanHTML) {
  const extension = file.name.split(".").at(-1).toLowerCase();
  const format = Object.hasOwn(formats, extension) ? formats[extension] : null;
  if (!format) throw Error("Choose a .docx, .xlsx, or .pptx file.");
  if (file.size > 5_000_000) throw Error("Choose an Office file under 5 MB.");
  const content = await format.read(await file.arrayBuffer());
  const warnings = [];
  if (content.cachedFormulas) {
    warnings.push("Some Excel formulas were imported as their last saved values.");
    delete content.cachedFormulas;
  }
  if (format.kind === "writer") {content.html = cleanHTML(content.html);warnings.push("Word page layout and unsupported formatting may differ from the original.");}
  if (format.kind === "slides") {
    warnings.push("PowerPoint layouts, animations and some objects may be simplified in editable copies.");
    if (content.slides.length > 50) throw Error("Presentations can contain up to 50 slides.");

  }

  const title = file.name.slice(0, -(extension.length + 1)).trim().slice(0, 200) || "Imported file";
  return {kind: format.kind, title, content, warnings};
}

const slideThemes = {light: "#ffffff", navy: "#172554", mint: "#dcfce7"};

export function encodeOfficeFile(doc, cleanHTML) {
  let extension;
  let blob;
  if (doc.kind === "writer") {
    extension = "docx";
    blob = exportWord(cleanHTML(doc.content.html ?? "<p></p>"),doc.content.layout);
  } else if (doc.kind === "sheets") {
    extension = "xlsx";
    blob = excelPackage(doc.content.sheets);
  } else if (doc.kind === "slides") {
    extension = "pptx";
    const slides = doc.content.slides.map(slide => {
      if(Array.isArray(slide.elements))return slide;
      const elements = [
        {type: "text", text: slide.title, x: 48, y: 38, width: 864, height: 75, fontSize: 34},
        {type: "text", text: slide.body, x: 48, y: 130, width: 864, height: slide.image ? 150 : 340, fontSize: 20},
        ...(slide.objects ?? []).map(item => ({
          type: item.kind === "text" ? "text" : item.kind === "circle" ? "ellipse" : "rect",
          text: item.text, x: item.x * 9.6, y: item.y * 5.4, width: 173, height: 65,
        })),
      ];
      if (slide.image) {
        elements.push({type: "image", src: slide.image, x: 290, y: 290, width: 380, height: 200});
      }
      return {background: slideThemes[slide.theme] ?? slideThemes.light, elements};
    });
    blob = powerpointPackage(slides,doc.content.master);
  } else {
    throw Error("Unsupported document type.");
  }
  return {blob, name: doc.title.replace(/[\\/:*?"<>|]/g, "_") + "." + extension};
}

export function downloadOfficeFile(doc, cleanHTML) {
  const {blob, name} = encodeOfficeFile(doc, cleanHTML);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function previewOfficeDocument(doc, cleanHTML, importFile) {
  const dialog = element("dialog");
  dialog.className = "office-file-preview";
  dialog.setAttribute("aria-label", doc.title);
  dialog.append(element("h2", doc.title));
  const body = element("div");
  body.className = "office-preview-body";
  if (doc.kind === "writer") {
    body.innerHTML = cleanHTML(doc.content.html ?? "<p></p>");
  } else if (doc.kind === "sheets") {
    const sheets=doc.content.sheets??[];
    const controls=element("div");controls.className="office-preview-controls";
    const pick=element("select");pick.setAttribute("aria-label","Worksheet");
    sheets.forEach((sheet,i)=>{const option=element("option",sheet.name);option.value=String(i);pick.append(option);});
    const prev=element("button","Previous rows"),next=element("button","Next rows"),left=element("button","Previous columns"),right=element("button","Next columns"),range=element("span"),grid=element("div");
    range.setAttribute("role","status");let row=0,col=0;
    function render(){const sheet=sheets[Number(pick.value)];grid.replaceChildren();if(!sheet)return;
      const rows=Math.max(1,Math.min(200,sheet.rows||30)),cols=Math.max(1,Math.min(50,sheet.cols||12));
      const table=element("table"),head=table.createTHead().insertRow();head.append(element("th","#"));
      for(let c=col;c<Math.min(cols,col+12);c++)head.append(element("th",columnName(c)));
      const tbody=table.createTBody();for(let r=row;r<Math.min(rows,row+25);r++){const line=tbody.insertRow();line.append(element("th",String(r+1)));for(let c=col;c<Math.min(cols,col+12);c++)line.insertCell().textContent=sheet.cells?.[columnName(c)+(r+1)]??"";}
      grid.append(table);range.textContent="Rows "+(row+1)+"–"+Math.min(rows,row+25)+" · Columns "+columnName(col)+"–"+columnName(Math.min(cols,col+12)-1);
      prev.disabled=row===0;next.disabled=row+25>=rows;left.disabled=col===0;right.disabled=col+12>=cols;
    }
    pick.onchange=()=>{row=col=0;render();};prev.onclick=()=>{row=Math.max(0,row-25);render();};next.onclick=()=>{row+=25;render();};left.onclick=()=>{col=Math.max(0,col-12);render();};right.onclick=()=>{col+=12;render();};
    controls.append(pick,prev,next,left,right,range);body.append(controls,grid);render();
  } else if (doc.kind === "slides") {
    for (const [index, slide] of (doc.content.slides ?? []).entries()) {
      const section = element("section");
      section.append(element("h3", "Slide " + (index + 1)));
      if(Array.isArray(slide.elements)){
        const stage=element("div");stage.className="office-slide-preview-stage";
        const safeColor=(v,f)=>/^#[0-9a-f]{6}$/i.test(v??"")?v:f;
        stage.style.backgroundColor=safeColor(slide.background,"#ffffff");
        for(const item of [...(doc.content.master?.elements??[]),...slide.elements]){
          if(!["text","image","rect","ellipse"].includes(item.type))continue;
          const obj=element("div");obj.className="office-slide-preview-object";
          const num=(v,f)=>Number.isFinite(Number(v))?Number(v):f;
          Object.assign(obj.style,{left:num(item.x,0)/9.6+"%",top:num(item.y,0)/5.4+"%",width:num(item.width,100)/9.6+"%",height:num(item.height,50)/5.4+"%",transform:"rotate("+num(item.rotation,0)+"deg)",color:safeColor(item.color,"#17253a"),fontSize:Math.max(1,num(item.fontSize,20))/9.6+"cqw",fontWeight:item.bold?"700":"400",fontStyle:item.italic?"italic":"normal",textAlign:["left","center","right"].includes(item.align)?item.align:"left"});
          if(item.type==="text")obj.textContent=item.text??"";
          if(item.type==="rect"||item.type==="ellipse"){obj.style.backgroundColor=safeColor(item.fill,"#2563eb");if(item.type==="ellipse")obj.style.borderRadius="50%";}
          if(item.type==="image"&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(item.src??"")){const img=element("img");img.src=item.src;img.alt="Slide image";obj.append(img);}
          stage.append(obj);
        }
        section.append(stage);body.append(section);continue;
      }
      section.append(element("p", slide.body ?? ""));
      if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(slide.image ?? "")) {
        const image = element("img");
        image.src = slide.image;
        image.alt = "Slide illustration";
        section.append(image);
      }
      for (const item of slide.objects ?? []) {
        if (item.text) section.append(element("p", item.text));
      }
      body.append(section);
    }
  }
  dialog.append(body);
  const close = element("button", "Close");
  close.onclick = () => dialog.close();
  dialog.append(close);
  if (importFile) {
    const note = element("p", "Imported copies may lose formatting or features. Your original file remains intact.");
    const button = element("button", "Import a copy");
    button.onclick = () => {
      dialog.close();
      void importFile();
    };
    dialog.append(note);
    for (const warning of doc.warnings ?? []) dialog.append(element("p", warning));
    dialog.append(button);
  }
  dialog.addEventListener("close", () => dialog.remove(), {once: true});
  document.body.append(dialog);
  dialog.showModal();
}
