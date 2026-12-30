import type {Pool, PoolClient} from "pg";
import {DriveError} from "./drive.ts";
import {bundleEntitlements} from "./entitlements.ts";

const builtins = [
  ["/drive","Drive"], ["/office","Office Suite"], ["/sign","Sign"], ["/sync","Backup & Sync"],
  ["/photos","Photos"], ["/connect","Connect"], ["/drive?view=music","Music"], ["/drive?view=videos","Videos"], ["/dj","DJ Studio"], ["/life","Life"],
  ["/tools","Tools"], ["/convert","Convert"], ["/transfer","Transfer"],
  ["/radio","Radio"], ["/vault","Vault"], ["/addons","Add-ons"], ["/install","Install OneDock"], ["/status","System Status"], ["/business","Business"], ["/booking","Booking"], ["/family","Family"]
];
export const defaultNavigation = builtins.map(([href,label],index)=>({
  href,label,group:index<10||href==="/booking"?"Applications":"More",desktop:true,mobile:true,icon:label,badge:"",tier:"all"
}));
type Item=typeof defaultNavigation[number];
function normalizeNavigation(items:Item[]):Item[] {
  const source=(Array.isArray(items)?items:defaultNavigation)
    .filter(item=>item.href!=="/inbox"&&item.href!=="/life/inbox"&&item.label!=="Inbox"&&item.label!=="OneDock Inbox")
    .map(item=>item.href==="/connect/meetings"&&item.label==="Connect"?{...item,href:"/connect"}:item);
  const positions=source.map((item,index)=>({item,index})).filter(({item})=>item.href==="/sync"||item.href==="/backup");
  const first=positions[0];
  if(!first)return source;
  const canonical:Item={...first.item,href:"/sync",label:"Backup & Sync",group:"Applications",icon:"Backup & Sync"};
  const result=source.filter(item=>item.href!=="/sync"&&item.href!=="/backup");
  result.splice(Math.min(first.index,result.length),0,canonical);
  return result;
}
export const icons=[...builtins.map(([,label])=>label),"Home","Office","Applications","Account"];
export const groups=["Applications","More"];
export function menuGroups(items:Item[]) {
  return [...new Set([...groups,...items.map(item=>item.group)])];
}
export function validateNavigation(input:unknown):Item[] {
  const invalid=()=>new DriveError(400,"Check menu links, labels, visibility and groups.");
  if(!Array.isArray(input)||input.length>32)throw invalid();
  const links=new Set<string>();
  const items=input.map(item=>{
    if(!item||typeof item!=="object")throw invalid();
    const {href,label,group,desktop,mobile,icon,badge,tier}=item;
    if(typeof href!=="string"||href==="/backup"||href==="/inbox"||href==="/life/inbox"||href.length>240||links.has(href)||
       typeof label!=="string"||!label.trim()||label.length>36||(href==="/sync"&&(label.trim()!=="Backup & Sync"||group!=="Applications"||icon!=="Backup & Sync"))||
       typeof desktop!=="boolean"||typeof mobile!=="boolean"||
       !icons.includes(icon)||typeof group!=="string"||!/^[A-Za-z0-9][A-Za-z0-9 &-]{0,23}$/.test(group)||!["","New","Beta","Premium"].includes(badge)||
       !["all","premium","ultimate"].includes(tier))throw invalid();
    if(!defaultNavigation.some(i=>i.href===href)) {
      if(!/^(\/[^/]|https:\/\/)/.test(href)||/[\s\\]/.test(href))throw invalid();
      let url;
      try {url=new URL(href,"https://zunko.invalid");} catch {throw invalid();}
      if(url.protocol!=="https:"||url.username||url.password)throw invalid();
    }
    links.add(href);
    return {href,label:label.trim(),group,desktop,mobile,icon,badge,tier};
  });
  if(menuGroups(items).length>10||defaultNavigation.some(i=>!links.has(i.href)))throw invalid();
  return items;
}

export async function navigation(db:Pick<Pool,"query">) {
  const {rows:[row]}=await db.query("SELECT items,revision FROM frontend_navigation WHERE singleton");
  const items=normalizeNavigation((row.items??defaultNavigation) as Item[]);
  return {items,revision:row.revision,defaults:defaultNavigation,groups:menuGroups(items),icons};
}
export async function saveNavigation(db:PoolClient,body:Record<string,unknown>) {
  const items=validateNavigation(body.items);
  if(!Number.isSafeInteger(body.revision))throw new DriveError(400,"Refresh the navigation editor.");
  const result=await db.query("UPDATE frontend_navigation SET items=$1,revision=revision+1 WHERE singleton AND revision=$2",
    [JSON.stringify(items),body.revision]);
  if(!result.rowCount)throw new DriveError(409,"Navigation changed. Refresh before editing again.");
}
export async function visibleNavigation(db:Pool,hash:string) {
  const {items}=await navigation(db);
  const {rows:disabled}=await db.query<{key:string}>(`SELECT key FROM feature_flags WHERE enabled AND disabled AND key IN ('maintenance:family','maintenance:business')`);
  const hidden=new Set(disabled.map(row=>row.key));
  const available=items.filter(item=>!(item.href==="/family"&&hidden.has("maintenance:family"))&&!(item.href==="/business"&&hidden.has("maintenance:business")));
  if(!available.some(i=>i.tier!=="all"))return available;
  const owner=hash&&(await db.query(`SELECT owner_id FROM sessions JOIN users ON users.id=sessions.owner_id
    WHERE token_hash=$1 AND expires_at>now() AND suspended_at IS NULL`,[hash])).rows[0]?.owner_id;
  const plans=owner?await bundleEntitlements(db,owner):[];
  const ultimate=plans.some(p=>p.plan_key.startsWith("ultimate"));
  return available.filter(i=>i.tier==="all"||ultimate||i.tier==="premium"&&plans.some(p=>p.plan_key.startsWith("premium")));
}
