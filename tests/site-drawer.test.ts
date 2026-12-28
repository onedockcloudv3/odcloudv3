import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {renderDrawer, renderToggle} from "../apps/api/site-drawer.ts";
import {createOneDockServer} from "../apps/api/server.ts";

const items=([
  ["/drive","Drive"],["/office","Office Suite"],["/sign","Sign"],["/sync","Backup & Sync"],["/vault","Vault"],
  ["/photos","Photos"],["/drive?view=music","Music"],["/drive?view=videos","Videos"],["/dj","DJ Studio"],["/radio","Radio"],
  ["/tools","Tools"],["/convert","Convert"],["/transfer","Transfer"],["/booking","Booking"],["/life","Life"],
  ["/family","Family"],["/business","Business"],["/store","OneDock Store"]
] as [string,string][]).map(([href,label])=>({href,label,group:"Applications",desktop:true,mobile:true,icon:label,badge:"",tier:"all"}));
const base={homeHref:"/home",items,groups:[],accounts:true,appRoute:(h:string)=>h==="/drive?view=music"?"/music":h==="/drive?view=videos"?"/videos":h};

test("workspace drawer renders the approved navigation order and always-visible groups",()=>{
  const html=renderDrawer({...base,current:"/home",workspace:true});
  assert.match(html,/id="od-drawer"[^>]*aria-hidden="true"[^>]*inert/);
  assert.match(html,/data-workspace="true"/);
  const order=[">Core / Daily Workspace<",">Home</a>",">Drive</a>",">Office Suite</a>",">Sign</a>",">Backup &amp; Sync</a>",">Vault</a>",">Media &amp; Studio<",">Photos</a>",">Music</a>",">Videos</a>",">DJ Studio</a>",">Radio</a>",">Utilities &amp; Tools<",">Tools</a>",">Convert</a>",">Transfer</a>",">Booking</a>",">Life</a>",">Plans &amp; Perks<",">Students</a>",">Family</a>",">Business</a>",">OneDock Store</a>",">Subscriptions</a>",">My Add-ons</a>",">System &amp; Support<",">Install OneDock</a>",">System Status</a>",">Help Center</a>"];
  let previous=-1;
  for(const label of order){const next=html.indexOf(label);assert.ok(next>previous,`Expected ${label} after previous navigation item`);previous=next;}
  assert.match(html,/<section class="od-section od-core"/);
  assert.match(html,/<section class="od-section od-plans"/);
});

test("media and utilities are collapsed by default and Students has a SAVE badge",()=>{
  const html=renderDrawer({...base,current:"/home",workspace:true});
  assert.match(html,/<details class="od-section od-collapsible" data-nav-group="Media & Studio">/);
  assert.match(html,/<details class="od-section od-collapsible" data-nav-group="Utilities & Tools">/);
  assert.doesNotMatch(html,/data-nav-group="Media &amp; Studio" open/);
  assert.doesNotMatch(html,/data-nav-group="Utilities &amp; Tools" open/);
  assert.match(html,/Students<\/a><span class="od-nav-badge" aria-label="SAVE">SAVE<\/span>/);
});

test("account actions are hosted in one profile popover and Help Center appears once",()=>{
  const html=renderDrawer({...base,current:"/home",workspace:true});
  assert.match(html,/<details class="od-account-menu"/);
  assert.match(html,/data-zunko-account-links/);
  assert.equal((html.match(/Help Center/g)||[]).length,1);
  assert.doesNotMatch(html,/Account settings/);
  assert.doesNotMatch(html,/Sign out/);
});

test("public pages get the same drawer with marketing links",()=>{
  const html=renderDrawer({...base,current:"/",workspace:false,homeHref:"/"});
  assert.match(html,/data-workspace="false"/);
  assert.match(html,/href="\/features"/);
  assert.doesNotMatch(html,/href="\/drive"/);
  assert.match(renderToggle(),/aria-controls="od-drawer"/);
  assert.match(renderToggle(),/class="od-header-home" href="\/"[^>]*aria-label="Go to OneDock home"/);
});

test("drawer assets are served and the controller drives the slide-in state",async t=>{
  const server=createOneDockServer();
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();
  assert.ok(address&&typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;
  for(const path of ["/menu-controller.js","/onedock-drawer.css"]){
    const response=await fetch(origin+path);
    assert.equal(response.status,200,path);
  }
  const page=await (await fetch(origin+"/")).text();
  assert.match(page,/class="od-menu-toggle"/);
  assert.match(page,/class="od-header-home" href="\/"[^>]*aria-label="Go to OneDock home"/);
  assert.match(page,/id="od-drawer"/);
  assert.match(page,/\/onedock-drawer\.css/);
  assert.doesNotMatch(page,/dock-final\.css/);
  const css=readFileSync(new URL("../apps/web/onedock-drawer.css",import.meta.url),"utf8");
  assert.match(css,/\.od-drawer\{[^}]*translate3d\(-104%/);
  assert.match(css,/body\.od-drawer-open \.od-drawer\{[^}]*translate3d\(0,0,0\)/);
  assert.match(css,/\.od-header-home\{[^}]*display:inline-grid/);
});
