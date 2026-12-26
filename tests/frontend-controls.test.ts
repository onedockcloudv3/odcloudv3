import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import type {Pool, PoolClient} from "pg";
import {createZunkoServer} from "../apps/api/server.ts";
import {defaultNavigation,validateNavigation,saveNavigation,visibleNavigation} from "../apps/api/navigation.ts";
import {accountServices,pageServices,requireService} from "../apps/api/admin.ts";

test("navigation accepts safe links, rejects malformed menus and detects stale publications",async()=>{
  const item={...defaultNavigation[0],href:"https://example.org/news"};
  const items=[...defaultNavigation,item];
  assert.deepEqual(validateNavigation(items),items);
  for(const href of ["javascript:alert(1)","//example.org","/\\example.org","/drive","https://user@example.org"]){
    assert.throws(()=>validateNavigation([...defaultNavigation,{...item,href}]));
  }
  assert.throws(()=>validateNavigation(defaultNavigation.slice(1)));
  assert.throws(()=>validateNavigation([...defaultNavigation,{...item,icon:"unknown"}]));
  const db={query:async()=>({rowCount:0})} as unknown as PoolClient;
  await assert.rejects(saveNavigation(db,{items,revision:0}),/Refresh/);
});

test("Music and Videos routes retain their own service gates and legacy Drive links",()=>{
  assert.deepEqual(pageServices("/music"),["drive","music"]);
  assert.deepEqual(pageServices("/videos"),["drive","videos"]);
  assert.deepEqual(pageServices("/drive?view=music"),pageServices("/music"));
  assert.deepEqual(pageServices("/drive?view=videos"),pageServices("/videos"));
  assert.deepEqual(accountServices("drive/files",new URLSearchParams("view=music")),["drive","music"]);
  assert.deepEqual(pageServices("/connect"),["connect"]);
  assert.deepEqual(pageServices("/connect/meetings"),["connect"]);
  assert.deepEqual(pageServices("/life/connect"),["life"]);
});

test("tier links stay out of signed-out menus",async()=>{
  const items=defaultNavigation.map(i=>({...i,tier:"premium"}));
  const pool={query:async()=>({rows:[{items,revision:1}]})} as unknown as Pool;
  assert.deepEqual(await visibleNavigation(pool,""),[]);
});

test("menu hiding, maintenance and disabling have distinct effects on pages and APIs",async t=>{
  const items=structuredClone(defaultNavigation);
  items[0].label="My <files>";
  items[0].mobile=false;
  const flags:object[]=[];
  const pool={query:async(sql:string)=>({rows:sql.includes("frontend_navigation")?[{items,revision:1}]:flags})} as unknown as Pool;
  const server=createZunkoServer({origin:"http://localhost",pool,key:Buffer.alloc(32),sendLink:async()=>{}});
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.close()});
  const get=(path:string)=>fetch("http://127.0.0.1:"+(server.address() as AddressInfo).port+path);
  const html=await (await get("/home")).text();
  assert.match(html,/hide-mobile[^>]+href="\/drive"[^>]*>My &lt;files&gt;/);
  assert.equal((await get("/drive")).status,200);
  const flag={key:"maintenance:drive",enabled:true,disabled:false,maintenance_message:"Back <soon>"};
  flags.push(flag);
  const page=await get("/drive");
  assert.equal(page.status,503);
  assert.match(await page.text(),/Back &lt;soon&gt;/);
  assert.match(await (await get("/home")).text(),/My &lt;files&gt;/);
  const scopes=accountServices("drive/files",new URLSearchParams("view=music"));
  await assert.rejects(requireService(pool,scopes),/Back <soon>/);
  flag.disabled=true;
  assert.equal((await get("/drive?view=music")).status,403);
  assert.doesNotMatch(await (await get("/home")).text(),/My &lt;files&gt;/);
  await assert.rejects(requireService(pool,scopes),/Drive is disabled/);
  assert.equal((await get("/admin")).status,200);
});
