const names={
  homepage:"Homepage",dashboard:"Dashboard",branding:"Branding",
  sections:"Page sections",products:"Featured applications",shortcuts:"Quick actions",apps:"Application cards",widgets:"Dashboard widgets",
  hero:"Hero",features:"Drive highlights",ecosystem:"Application directory",docs:"Office Suite",ai:"AI",
  quick:"Quick actions",applications:"Applications",files:"Recent files",storage:"Storage and sync",photos:"Photos",
  music:"Music",documents:"Recent documents",versions:"Version activity",folder:"Drive",image:"Photos",video:"Videos",file:"Office Suite",
  cloud:"Backup",lock:"Vault",refresh:"Convert",tools:"Tools",upload:"Upload files",document:"Create document",sync:"Sync",
  logo:"Brand logo",favicon:"Browser icon"
};
const groups={
  homepage:[
    ["Hero",["layout","headline","description","hero","primary","primaryUrl","secondary","secondaryUrl"]],
    ["Drive highlights",["featuresTitle","firstTitle","firstBody","secondTitle","secondBody","thirdTitle","thirdBody"]],
    ["Application directory",["productsTitle","productsIntro"]],
    ["Layout",["sections","products"]]
  ],
  dashboard:[
    ["Welcome",["welcome","subtitle","quickTitle","appsTitle","recent"]],
    ["Layout",["sections","shortcuts","apps","widgets"]]
  ],
  branding:[
    ["Identity",["name","logo","favicon"]],
    ["Colors and typography",["theme","primaryColor","secondaryColor","darkPrimary","darkSecondary","font","buttons"]],
    ["Sign-in and registration",["accountTitle","accountIntro","login","register"]],
    ["Footer",["copyright","footerLabel","footerUrl"]]
  ]
};
const labels={
  firstTitle:"First heading",firstBody:"First description",secondTitle:"Second heading",secondBody:"Second description",thirdTitle:"Third heading",thirdBody:"Third description",
  layout:"Hero layout",headline:"Headline",description:"Description",hero:"Hero artwork",primary:"Primary button",primaryUrl:"Primary destination",
  secondary:"Secondary link",secondaryUrl:"Secondary destination",featuresTitle:"Drive section",productsTitle:"Directory title",productsIntro:"Directory introduction",
  welcome:"Welcome message · use {name} to personalize",subtitle:"Introduction",quickTitle:"Quick actions heading",appsTitle:"Applications heading",
  recent:"Show apps recently launched from this dashboard first on this device",
  name:"Header name",logo:"Logo",favicon:"Favicon",theme:"Default theme",primaryColor:"Light · primary",secondaryColor:"Light · secondary text",
  darkPrimary:"Dark · primary",darkSecondary:"Dark · secondary text",font:"Font",buttons:"Button shape",accountTitle:"Welcome heading",
  accountIntro:"Welcome text",login:"Sign-in heading",register:"Registration heading",copyright:"Copyright",footerLabel:"Extra link label",footerUrl:"Extra link destination",
  banner:"Announcement",bannerLabel:"Link label",bannerUrl:"Link destination",starts:"Starts · local time",ends:"Ends · local time"
};
const choices={layout:["original","editable"],theme:["light","dark","system"],font:["System","Humanist","Serif","Rounded"],buttons:["Rounded","Square","Pill"]};
const nameOf=key=>names[key]||key[0].toUpperCase()+key.slice(1);
function element(tag,text,style){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(style)el.className=style;
  return el;
}
function button(text,click){
  const el=element("button",text);el.type="button";el.onclick=click;return el;
}

async function raster(file,slot){
  if(!file||!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>8*1024*1024)
    throw Error("Choose a PNG, JPEG or WebP file up to 8 MiB.");
  const image=await createImageBitmap(file);
  try{
    const canvas=document.createElement("canvas");
    const max=slot==="hero"?1800:slot==="logo"?512:96;
    let ratio=Math.min(1,max/Math.max(image.width,image.height));
    for(let i=0;i<8;i++){
      canvas.width=Math.max(1,Math.round(image.width*ratio));
      canvas.height=Math.max(1,Math.round(image.height*ratio));
      canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL("image/png");
      if(data.length<=699070)return data;
      ratio*=.8;
    }
    throw Error("Choose a smaller image.");
  }finally{image.close();}
}

export function renderEditor(area,data,save,confirm){
  const host=document.getElementById(area);
  const settings=structuredClone(data.settings);
  const images={};
  const toolbar=element("div",undefined,"controls editor-tools");
  const status=element("small","Published revision "+data.revision);
  status.setAttribute("role","status");
  const publish=button("Publish changes",()=>{
    if(!form.reportValidity())return;
    save({action:"presentation",area,settings,images,revision:data.revision},"Publish "+names[area].toLowerCase()+" changes for all visitors?");
  });
  publish.disabled=true;
  const reset=button("Restore defaults",async()=>{
    if(!await confirm("Replace the current draft with defaults? Publish to apply."))return;
    Object.assign(settings,structuredClone(data.defaults));
    for(const slot of ["logo","favicon","hero"])if(data.images.includes(slot)||slot in images)images[slot]=null;
    build();changed();
  });
  const split=element("div",undefined,"editor-split");
  const form=element("form",undefined,"editor-form");
  form.onsubmit=e=>e.preventDefault();
  const preview=element("div",undefined,"editor-preview");
  const card=element("div",undefined,"editor-panel");
  const modes=element("div",undefined,"controls");
  modes.append(element("strong","Draft preview"));
  if(area==="branding"){
    const theme=button("Dark preview",()=>{
      preview.classList.toggle("night");
      theme.textContent=preview.classList.contains("night")?"Light preview":"Dark preview";
      draw();
    });
    modes.append(theme);
  }
  toolbar.append(publish,reset,status);
  card.append(modes,preview);
  split.append(form,card);
  host.replaceChildren(element("h2",names[area]+" editor"),toolbar,split);
  host.dataset.dirty="false";
  let pending=0;
  function changed(){
    host.dataset.dirty="true";
    publish.disabled=pending>0;
    status.textContent=pending?"Preparing image…":"Unpublished changes";
    draw();
  }
  const source=slot=>slot in images?images[slot]:data.images.includes(slot)?"/site-image/"+slot+"?v="+data.revision:null;
  function picture(slot,src){
    const img=element("img");
    img.alt=nameOf(slot);img.src=src;return img;
  }
  function draw(){
    const s=settings;
    preview.replaceChildren();
    const visible=key=>s[key].filter(i=>i.visible).map(i=>i.key);
    const pill=text=>element("span",text,"editor-pill");
    if(s.banner){
      const bar=element("div",s.banner+" "+s.bannerLabel,"editor-banner");
      preview.append(bar);
    }
    if(area==="branding"){
      const dark=preview.classList.contains("night");
      const primary=dark?s.darkPrimary:s.primaryColor;
      const [r,g,b]=[1,3,5].map(i=>parseInt(primary.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      preview.style.setProperty("--preview-ink",r*.2126+g*.7152+b*.0722>.179?"#000":"#fff");
      preview.style.setProperty("--preview-color",primary);
      preview.style.setProperty("--preview-muted",dark?s.darkSecondary:s.secondaryColor);
      preview.style.fontFamily={System:"system-ui",Serif:"Georgia,serif",Rounded:"ui-rounded,sans-serif",Humanist:"Trebuchet MS,sans-serif"}[s.font];
      preview.style.setProperty("--preview-radius",{Square:"0",Pill:"99px",Rounded:"10px"}[s.buttons]);
      const brand=element("div",undefined,"controls");
      brand.append(picture("logo",source("logo")||"/onedock-logo.svg"),element("strong",s.name));
      if(source("favicon"))brand.append(picture("favicon",source("favicon")));
      preview.append(brand,element("h2",s.accountTitle),element("p",s.accountIntro),pill(s.login),element("p",s.register),element("small",[s.copyright,s.footerLabel].filter(Boolean).join(" · ")));
      return;
    }
    if(area==="dashboard")preview.append(element("h2",s.welcome.replaceAll("{name}","Sam")),element("p",s.subtitle));
    for(const key of visible("sections")){
      const section=element("div",undefined,"preview-block");
      if(key==="hero"){
        if(s.layout==="original")section.append(picture("hero","/onedock-hero.svg"));
        else{
          section.append(element("h2",s.headline),element("p",s.description));
          if(source("hero"))section.append(picture("hero",source("hero")));
        }
        if(s.primary)section.append(pill(s.primary));
        if(s.secondary)section.append(element("strong",s.secondary));
      }else if(key==="features")section.append(element("h3",s.featuresTitle),element("small",[s.firstTitle,s.secondTitle,s.thirdTitle].join(" · ")));
      else{
        const keyMap={quick:"shortcuts",applications:"apps",ecosystem:"products",widgets:"widgets"};
        const list=keyMap[key];
        if(key!=="widgets")section.append(element("h3",({quick:s.quickTitle,applications:s.appsTitle,ecosystem:s.productsTitle})[key]));
        if(key==="ecosystem")section.append(element("p",s.productsIntro));
        for(const item of visible(list))section.append(element("span",itemName(list,item),"editor-chip"));
      }
      preview.append(section);
    }
  }
  function itemName(group,key){
    if(group==="shortcuts")return ({photos:"Upload photos",folder:"New folder",transfer:"Send transfer",convert:"Convert files"})[key]||nameOf(key);
    return nameOf(key);
  }
  function order(key){
    const wrap=element("div",undefined,"editor-order");
    wrap.append(element("strong",nameOf(key)));
    const list=element("ol");
    function render(){
      list.replaceChildren(...settings[key].map((item,i)=>{
        const row=element("li"),label=element("label"),box=element("input");
        const name=itemName(key,item.key);
        box.type="checkbox";box.checked=item.visible;
        box.onchange=()=>{item.visible=box.checked;changed();};
        label.append(box,document.createTextNode(name));row.append(label);
        for(const delta of [-1,1]){
          const move=button(delta===1?"↓":"↑",()=>{
            const items=settings[key];
            items.splice(i,1);items.splice(i+delta,0,item);
            render();changed();list.children[i+delta].querySelector("input").focus();
          });
          move.disabled=!settings[key][i+delta];
          move.setAttribute("aria-label","Move "+name+(delta>0?" down":" up"));
          row.append(move);
        }
        return row;
      }));
    }
    render();wrap.append(list);return wrap;
  }
  function field(key){
    if(Array.isArray(settings[key]))return order(key);
    const label=element("label",labels[key]);
    if(["hero","logo","favicon"].includes(key)){
      const file=element("input");
      file.type="file";file.accept="image/png,image/jpeg,image/webp";
      const remove=button("Remove "+labels[key].toLowerCase(),()=>{
        images[key]=null;file.value="";remove.disabled=true;changed();
      });
      remove.disabled=!source(key);
      file.onchange=async()=>{
        if(!file.files[0])return;
        pending++;file.disabled=true;publish.disabled=true;reset.disabled=true;
        status.textContent="Preparing image…";
        try{
          images[key]=await raster(file.files[0],key);
          remove.disabled=false;changed();
        }catch(error){file.value="";status.textContent=error.message;}
        finally{
          file.disabled=false;pending--;reset.disabled=pending>0;
          publish.disabled=!!pending||host.dataset.dirty!=="true";
          if(!pending&&status.textContent==="Preparing image…")status.textContent="Unpublished changes";
        }
      };
      const wrap=element("div",undefined,"editor-upload");
      label.append(file);wrap.append(label,remove);return wrap;
    }
    const input=element(choices[key]?"select":/description|Intro|Body$|^banner$/.test(key)?"textarea":"input");
    if(choices[key])for(const value of choices[key])input.add(new Option(value,value));
    if(typeof settings[key]==="boolean"){input.type="checkbox";input.checked=settings[key];}
    else if(["starts","ends"].includes(key)){
      input.type="datetime-local";
      if(settings[key]){
        const date=new Date(settings[key]);
        input.value=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
      }
    }else{
      if(["primaryColor","secondaryColor","darkPrimary","darkSecondary"].includes(key))input.type="color";
      input.value=settings[key];
      if(key.endsWith("Url"))input.placeholder="/path or https://…";
      if(!choices[key])input.maxLength=key==="name"?24:key.endsWith("Url")?500:/description|Intro|Body$|banner$|subtitle/.test(key)?320:100;
    }
    input.oninput=()=>{
      settings[key]=input.type==="checkbox"?input.checked:input.type==="datetime-local"&&input.value?new Date(input.value).toISOString():input.value;
      if(key==="layout")syncLayout();
      changed();
    };
    label.append(input);return label;
  }
  function syncLayout(){
    for(const el of form.querySelectorAll("[data-editable]"))el.hidden=settings.layout!=="editable";
  }
  function build(){
    const panels=[...groups[area]];
    if(area!=="branding")panels.push(["Scheduled banner",["banner","bannerLabel","bannerUrl","starts","ends"]]);
    form.replaceChildren(...panels.map(([heading,keys],i)=>{
      const group=element("details");
      group.open=i===0;
      group.append(element("summary",heading));
      if(heading==="Hero")group.append(element("p","Use editable layout to replace the original artwork with a headline, description and optional image."));
      if(heading==="Scheduled banner")group.append(element("p","Leave the times blank for continuous display. Preview ignores the schedule."));
      if(heading==="Identity")group.append(element("p","PNG, JPEG or WebP up to 8 MiB. Square images work best."));
      if(heading==="Layout")group.append(element("p","Uncheck to hide an item. Use the arrows to change the order."));
      for(const key of keys){
        const el=field(key);
        if(area==="homepage"&&["headline","description","hero"].includes(key))el.dataset.editable="";
        group.append(el);
      }
      return group;
    }));
    syncLayout();
  }
  build();draw();
}
