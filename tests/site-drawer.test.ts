import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {renderDrawer, renderToggle} from "../apps/api/site-drawer.ts";
import {createOneDockServer} from "../apps/api/server.ts";

const items=[
  {href:"/drive",label:"Drive",group:"Applications",desktop:true,mobile:true,icon:"Drive",badge:""},
  {href:"/office",label:"Office Suite",group:"Applications",desktop:true,mobile:true,icon:"Office Suite",badge:""},
  {href:"/life",label:"Life",group:"More",desktop:true,mobile:true,icon:"Life",badge:""},
];
const base={homeHref:"/home",items,groups:["Applications","More"],accounts:true,appRoute:(h:string)=>h};

test("workspace drawer is closed by default and lists apps with vertical submenus",()=>{
  const html=renderDrawer({...base,current:"/office",workspace:true});
  assert.match(html,/id="od-drawer"[^>]*aria-hidden="true"[^>]*inert/);
  assert.match(html,/data-workspace="true"/);
  assert.match(html,/class="od-drawer-home"[^>]*aria-label="Go Home"/);
  assert.match(html,/href="\/office\/writer"/);
  assert.match(html,/<ul class="od-sub" id="od-sub-docs" data-od-static>/,"current app's submenu starts expanded");
  assert.match(html,/<ul class="od-sub" id="od-sub-life" data-od-static hidden>/,"other submenus start collapsed");
  assert.match(html,/aria-current="page"/);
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
