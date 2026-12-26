import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";

const promotion={banner:"",bannerLabel:"",bannerUrl:"",starts:"",ends:""};
const list=(keys:string[])=>keys.map(key=>({key,visible:true}));
export const defaults={
  homepage:{
    layout:"original",headline:"Store, Share, Sync and Collaborate",
    description:"A complete cloud platform for your files, media, work and team collaboration — secure, simple and accessible anywhere, on any device.",
    primary:"Start for Free",primaryUrl:"/account?mode=register",secondary:"Explore Drive",secondaryUrl:"#drive",
    firstTitle:"Find what you need",firstBody:"Group files in private folders and search by file or folder name across your Drive.",
    secondTitle:"Share with a link",secondBody:"Send a file with a 24-hour download link. You can revoke the link if plans change.",
    thirdTitle:"Recover earlier work",thirdBody:"Restore files from Trash or make an earlier version of a file current again.",
    featuresTitle:"Why Choose OneDock",productsTitle:"The OneDock ecosystem",
    productsIntro:"Open a OneDock app or explore products on the roadmap.",
    sections:list(["hero","features","ecosystem"]),
    products:list(["drive","docs","photos","music","videos","sync","transfer","convert","vault","backup","family","business","ai","connect"]),
    ...promotion
  },
  dashboard:{
    welcome:"Welcome, {name}.",subtitle:"Files, media and productivity in one place.",
    quickTitle:"Quick actions",appsTitle:"Your applications",recent:false,
    sections:list(["quick","applications","widgets"]),
    widgets:list(["files","storage","photos","music","documents","versions"]),
    apps:list(["folder","image","music","video","file","cloud","sync","transfer","lock","refresh","tools"]),
    shortcuts:list(["upload","photos","folder","document","transfer","convert","tools"]),
    ...promotion
  },
  branding:{
    name:"OneDock",primaryColor:"#2563eb",secondaryColor:"#526174",darkPrimary:"#60a5fa",darkSecondary:"#a8b5c7",
    theme:"system",font:"System",buttons:"Rounded",login:"Sign in to OneDock",register:"Create your account",
    accountTitle:"Your world. Stored.",accountIntro:"Sign in to manage your files, shared links, and account security.",
    copyright:"Digital Origin Studios · OneDock",footerLabel:"",footerUrl:""
  }
};
export type Area=keyof typeof defaults;
export type Presentation={ [K in Area]?:{settings:typeof defaults[K];revision:number;images:string[]} };
const slots={homepage:["hero"],dashboard:[],branding:["logo","favicon"]} as Record<Area,string[]>;
const choices:Record<string,string[]>={layout:["original","editable"],theme:["light","system","dark"],font:["System","Humanist","Serif","Rounded"],buttons:["Rounded","Square","Pill"]};
const optional=new Set(["banner","bannerUrl","bannerLabel","starts","ends","footerLabel","footerUrl","copyright","description","productsIntro","subtitle","secondary","primary"]);
export function isArea(area:unknown):area is Area{
  return typeof area==="string"&&Object.hasOwn(defaults,area);
}
function validLink(value:string){
  if(!/^(?:\/(?!\/)|#[\w-]+$|https:\/\/)/.test(value)||/[\s\\]/.test(value))return false;
  try{
    const url=new URL(value,"https://zunko.invalid");
    return url.protocol==="https:"&&!url.username&&!url.password;
  }catch{return false;}
}
export function validateSettings(area:Area,raw:unknown){
  if(!raw||typeof raw!=="object")throw new DriveError(400,"Missing page settings.");
  const data=raw as Record<string,unknown>;
  const clean:Record<string,unknown>={};
  for(const [key,initial] of Object.entries(defaults[area])){
    const value=data[key];
    const error=()=>new DriveError(400,"Check the "+key+" setting.");
    if(Array.isArray(initial)){
      const keys=new Set(initial.map(i=>i.key));
      if(!Array.isArray(value)||value.length!==keys.size)throw error();
      clean[key]=value.map(item=>{
        if(!item||!keys.delete(item.key)||typeof item.visible!=="boolean")throw error();
        return {key:item.key,visible:item.visible};
      });
      if(key==="sections"&&!value.some(i=>i.visible))throw new DriveError(400,"Keep at least one section visible.");
    }else if(typeof initial==="boolean"){
      if(typeof value!=="boolean")throw error();
      clean[key]=value;
    }else{
      const max=key==="name"?24:key.endsWith("Url")?500:/description|Intro|Body$|banner$|subtitle/.test(key)?320:100;
      if(typeof value!=="string"||value.length>max||(!optional.has(key)&&!value.trim()))throw error();
      if(choices[key]&&!choices[key].includes(value))throw error();
      if(["primaryColor","secondaryColor","darkPrimary","darkSecondary"].includes(key)&&!/^#[0-9a-f]{6}$/i.test(value))throw error();
      if(key.endsWith("Url")&&value&&!validLink(value))throw new DriveError(400,"Use a site path, section anchor or HTTPS link.");
      if((key==="starts"||key==="ends")&&value&&!Number.isFinite(Date.parse(value)))throw error();
      clean[key]=value.trim();
    }
  }
  if(area==="homepage"&&clean.sections instanceof Array){
    const visible=clean.sections.filter(item=>item.visible);
    if(visible.some(i=>i.key==="ecosystem")&&Array.isArray(clean.products)&&!clean.products.some(i=>i.visible))
      throw new DriveError(400,"Select a featured application or hide the application directory.");
  }
  if(area==="dashboard"&&Array.isArray(clean.sections)){
    for(const entry of clean.sections){
      const items=clean[entry.key==="quick"?"shortcuts":entry.key==="applications"?"apps":"widgets"];
      if(entry.visible&&Array.isArray(items)&&!items.some(i=>i.visible))throw new DriveError(400,"Keep an item in each visible dashboard section.");
    }
  }
  for(const prefix of ["banner","footer"])if(Boolean(clean[prefix+"Label"])!==Boolean(clean[prefix+"Url"]))
    throw new DriveError(400,"Enter both a link label and a destination.");
  if(clean.starts&&clean.ends&&Date.parse(String(clean.starts))>=Date.parse(String(clean.ends)))
    throw new DriveError(400,"Choose an end time after the start.");
  return clean;
}
export async function readPresentation(db:Pool){
  const {rows}=await db.query(`SELECT area,settings,revision,ARRAY(SELECT slot FROM site_images) AS images FROM site_presentation`);
  const result:Presentation={};
  for(const row of rows){
    const area=row.area;
    if(isArea(area))Object.assign(result,{[area]:{revision:row.revision,settings:{...defaults[area],...row.settings},images:slots[area].filter(slot=>row.images.includes(slot))}});
  }
  return result;
}
export function imageBytes(value:unknown,slot:string){
  const invalid=()=>new DriveError(400,"Choose a PNG up to 512 KiB.");
  if(typeof value!=="string"||!value.startsWith("data:image/png;base64,"))throw invalid();
  const bytes=Buffer.from(value.slice(22),"base64");
  const max=slot==="hero"?2000:512;
  if(bytes.length<32||bytes.length>524288||bytes.subarray(0,16).toString("hex")!=="89504e470d0a1a0a0000000d49484452"||
    !bytes.readUInt32BE(16)||!bytes.readUInt32BE(20)||bytes.readUInt32BE(16)>max||bytes.readUInt32BE(20)>max||
    bytes.subarray(-8).toString("hex")!=="49454e44ae426082")throw invalid();
  return bytes;
}
export async function savePresentation(db:PoolClient,body:Record<string,unknown>,actor:string){
  const {area,revision,images}=body;
  if(!isArea(area)||!Number.isSafeInteger(revision)||!images||typeof images!=="object")throw new DriveError(400,"Invalid page settings.");
  const settings=validateSettings(area,body.settings);
  const updates=Object.entries(images).map(([slot,value])=>{
    if(!slots[area].includes(slot))throw new DriveError(400,"Invalid image slot.");
    return {slot,bytes:value===null?null:imageBytes(value,slot)};
  });
  const saved=await db.query("UPDATE site_presentation SET settings=$1,revision=revision+1 WHERE area=$2 AND revision=$3",[JSON.stringify(settings),area,revision]);
  if(!saved.rowCount)throw new DriveError(409,"Another administrator published changes. Refresh to review the latest version.");
  for(const {slot,bytes} of updates){
    if(bytes)await db.query("INSERT INTO site_images(slot,image) VALUES($1,$2) ON CONFLICT(slot) DO UPDATE SET image=EXCLUDED.image",[slot,bytes]);
    else await db.query("DELETE FROM site_images WHERE slot=$1",[slot]);
  }
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.presentation:"+area+":"+(Number(revision)+1)]);
  return {ok:true};
}

const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function link(label:string,url:string,style=""){
  return label?`<a class="${style}" href="${escape(url)}">${escape(label)}</a>`:"";
}
function banner(p:typeof promotion,now:number){
  if(!p.banner||p.starts&&Date.parse(p.starts)>now||p.ends&&Date.parse(p.ends)<=now)return "";
  return `<aside class="site-promo">${escape(p.banner)} ${link(p.bannerLabel,p.bannerUrl)}</aside>`;
}
export function onColor(hex:string){
  const [r,g,b]=[1,3,5].map(n=>parseInt(hex.slice(n,n+2),16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
  return r*.2126+g*.7152+b*.0722>.179?"#000":"#fff";
}
function brandStyle(b:typeof defaults.branding){
  const font=({System:"system-ui,sans-serif",Humanist:"'Trebuchet MS',sans-serif",Serif:"Georgia,serif",Rounded:"ui-rounded,'Arial Rounded MT Bold',sans-serif"} as Record<string,string>)[b.font];
  const radius=b.buttons==="Pill"?"99px":b.buttons==="Square"?"0":"10px";
  const vars=(primary:string,secondary:string)=>`--z-accent:${primary};--z-on-accent:${onColor(primary)};--z-muted:${secondary};--blue:${primary};--z-focus:${primary};--z-radius:${radius}`;
  return `<style>
    html:root:not([data-theme=dark]):not([data-theme=contrast]){${vars(b.primaryColor,b.secondaryColor)}}
    html:root[data-theme=dark]{${vars(b.darkPrimary,b.darkSecondary)}}
    body,body :is(.dashboard,.zunko-site-header,.zunko-global-rail,button,input,select,textarea){font-family:${font}!important}
    html body :is(.primary-link,.primary,.z-button--primary,button[type=submit],.dashboard-actions a,.hero-actions a){border-radius:${radius}!important}
    html:root:not([data-theme=contrast]) body .dashboard .dashboard-actions a,html:root:not([data-theme=contrast]) body #account-page button[type=submit],html:root body :is(.primary-link,.primary,.z-button--primary,.site-promo){background:var(--z-accent)!important;color:var(--z-on-accent)!important}
    .zunko-brand img{object-fit:contain}
    .zunko-brand span{max-width:30vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    </style>`;
}
function publicHome(html:string,config:NonNullable<Presentation["homepage"]>,now:number){
  const p=config.settings;
  if(p.headline==="OneDock Cloud Storage & Collaboration"||p.headline==="Your world. Stored."||p.headline==="Store, Share, Sync and Collaborate"||!p.headline)p.headline="Your World. Stored";
  if(p.featuresTitle==="What you can do in Drive")p.featuresTitle="Why Choose OneDock";
  if(p.description==="The Future of Cloud Storage & Team Collaboration")p.description="A complete cloud platform for your files, media, work and team collaboration — secure, simple and accessible anywhere, on any device.";
  const all=[...html.matchAll(/<section class="(hero|features|ecosystem) wrap"[\s\S]*?<\/section>/g)];
  const blocks:Record<string,string>=Object.fromEntries(all.map(m=>[m[1],m[0]]));
  if(all.length!==3)return html;
  const cards=new Map([...blocks.ecosystem.matchAll(/<a class="tile ecosystem-card" id="service-([a-z]+)"[\s\S]*?<\/a>/g)].map(m=>[m[1],m[0]]));
  blocks.ecosystem=blocks.ecosystem.replace(/<h2 id="products">.*?<\/h2>\s*<p>.*?<\/p>/,()=>
    `<h2 id="products">${escape(p.productsTitle)}</h2><p>${escape(p.productsIntro)}</p>`)
    .replace(/<div class="grid">[\s\S]*?<!-- ecosystem-grid-end -->/,()=>{const keys=[...new Set(p.products.filter(i=>i.visible).map(i=>i.key==="backup"?"sync":i.key))];return `<div class="grid">${keys.map(key=>cards.get(key)).filter(Boolean).join("")}</div><!-- ecosystem-grid-end -->`;});
  blocks.features=blocks.features.replace(/<h2 id="drive-title">.*?<\/h2>/,()=>`<h2 id="drive-title">${escape(p.featuresTitle)}</h2>`);
  const highlights=[[p.firstTitle,p.firstBody],[p.secondTitle,p.secondBody],[p.thirdTitle,p.thirdBody]];
  if((blocks.features.match(/<article>/g)||[]).length===3)blocks.features=blocks.features.replace(/<div class="feature-grid">[\s\S]*?<\/div>/,()=>
    `<div class="feature-grid">${highlights.map(([title,body])=>`<article><h3>${escape(title)}</h3><p>${escape(body)}</p></article>`).join("")}</div>`);
  const actions=link(p.primary,p.primaryUrl,"primary-link")+link(p.secondary,p.secondaryUrl,"text-link");
  if(p.layout==="editable"){
    const image=config.images.includes("hero")?`<img alt="" src="/site-image/hero?v=${config.revision}">`:"";
    blocks.hero=`<section class="custom-hero wrap" aria-labelledby="headline"><div><h1 id="headline">${p.headline==="Your World. Stored"?"Your World. <span>Stored</span>":escape(p.headline)}</h1><p>${escape(p.description)}</p><div class="hero-actions">${actions}</div></div>${image}<div class="security-trust" aria-label="OneDock Vault security standards"><span class="security-trust-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><rect x="8.5" y="10" width="7" height="6" rx="1.2"/><path d="M10 10V8.5a2 2 0 0 1 4 0V10"/></svg></span><span class="security-trust-label">OneDock Vault security</span><span class="security-trust-divider" aria-hidden="true"></span><span class="security-trust-item"><strong>AES-256-GCM</strong> encryption</span><span class="security-trust-divider" aria-hidden="true"></span><span class="security-trust-item"><strong>Zero-Knowledge</strong> Vault</span></div></section>`;
  }else blocks.hero=blocks.hero.replace(/<h1 id="headline">[\s\S]*?<\/h1>/,()=>`<h1 id="headline">${p.headline==="Store, Share, Sync and Collaborate"?"Store, Share, Sync and <span>Collaborate</span>":escape(p.headline)}</h1>`).replace(/<p class="hero-description">[\s\S]*?<\/p>/,()=>`<p class="hero-description">${escape(p.description)}</p>`).replace(/<div class="hero-actions">[\s\S]*?<\/div>/,()=>`<div class="hero-actions">${actions}</div>`);
  const content=p.sections.filter(i=>i.visible).map(i=>blocks[i.key]).join("");
  return html.replace(/<main id="main">[\s\S]*?<\/main>/,()=>`<main id="main">${banner(p,now)}${content}</main>`)
    .replace(/<meta name="description"[^>]*>/,()=>`<meta name="description" content="${escape(p.description)}">`);
}
export function present(html:string,path:string,site:Presentation,now=Date.now()){
  if(path==="/admin")return html;
  if(path==="/"&&site.homepage?.revision)html=publicHome(html,site.homepage,now);
  if(path==="/home"&&site.dashboard?.revision){
    const d=site.dashboard.settings;
    const {banner:message,bannerLabel,bannerUrl,starts,ends,...layout}=d;
    html=html.replace('<main id="main" class="dashboard">',()=>`<main id="main" class="dashboard" data-layout="${escape(JSON.stringify(layout))}">${banner(d,now)}`);
  }
  if(!site.branding?.revision)return html;
  const {settings:b,revision,images}=site.branding;
  const logo=images.includes("logo")?"/site-image/logo?v="+revision:"/onedock-icon.svg";
  const icon=images.includes("favicon")?`<link rel="icon" type="image/png" href="/site-image/favicon?v=${revision}">`:"";
  const footer=[escape(b.copyright),link(b.footerLabel,b.footerUrl)].filter(Boolean).join(" · ");
  return html.replace(/<title>([^<]*)<\/title>/,(_,title:string)=>"<title>"+title.replaceAll("OneDock",()=>escape(b.name))+"</title>")
    .replace(/<html\b/,()=>`<html data-default-theme="${b.theme}"`)
    .replace(/<link rel="icon"[^>]*>/g,match=>icon?"":match)
    .replace("</head>",()=>icon+brandStyle(b)+"</head>")
    .replace(/<meta name="theme-color"[^>]*>/,()=>`<meta name="theme-color" content="${b.primaryColor}">`)
    .replace(/<a href="\/" target="_self" class="zunko-brand"[^>]*>.*?<\/a>/,()=>
      `<a href="/" target="_self" class="zunko-brand" aria-label="${escape(b.name)} home"><img src="${logo}" width="36" height="36" alt=""><span>${escape(b.name)}</span></a>`)
    .replace(/<aside class="welcome" aria-label="OneDock Drive">[\s\S]*?<\/aside>/,()=>
      `<aside class="welcome" aria-label="${escape(b.name)}"><strong>${escape(b.accountTitle)}</strong><p>${escape(b.accountIntro)}</p></aside>`)
    .replace('<main id="account-page">',()=>`<main id="account-page" data-login="${escape(b.login)}" data-register="${escape(b.register)}">`)
    .replace('<footer class="wrap">Digital Origin Studios · OneDock</footer>',"")
    .replace('aria-label="Legal links">',match=>match+(footer?footer+" · ":""));
}
