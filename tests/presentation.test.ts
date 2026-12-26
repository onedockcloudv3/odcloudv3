import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import type {PoolClient} from "pg";
import {defaults,imageBytes,onColor,present,savePresentation,validateSettings} from "../apps/api/presentation.ts";

const template=(file:string)=>readFileSync(new URL("../apps/web/"+file+".html",import.meta.url),"utf8");

test("homepage uses editable text, ordered cards and scheduled banners without trusting markup",()=>{
  const settings=structuredClone(defaults.homepage);
  Object.assign(settings,{layout:"editable",headline:'<script>alert(1)</script> $&',banner:"Launch week",starts:"2026-09-01T00:00Z",ends:"2026-09-08T00:00Z"});
  settings.products.reverse();
  settings.products.find(p=>p.key==="music")!.visible=false;
  const page=(now:string)=>present(template("index"),"/",{homepage:{settings,revision:1,images:["hero"]}},Date.parse(now));
  const html=page(settings.starts);
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt; \$&amp;/);
  assert.match(html,/site-image\/hero\?v=1/);
  assert.match(html,/Launch week/);
  assert.doesNotMatch(page(settings.ends),/Launch week/);
  assert.doesNotMatch(html,/id="service-music"/);
  assert.ok(html.indexOf('id="service-connect"')<html.indexOf('id="service-drive"'));
  assert.equal((html.match(/class="tile ecosystem-card"/g)||[]).length,12);
  assert.equal((html.match(/id="service-sync"/g)||[]).length,1);
  assert.doesNotMatch(html,/id="service-backup"/);
});
test("invalid links, colors, layouts, images and dates are rejected",()=>{
  for(const area of ["homepage","branding","dashboard"] as const)assert.deepEqual(validateSettings(area,defaults[area]),defaults[area]);
  for(const primaryUrl of ["javascript:alert(1)","//example.com","/\\example.com","https://user@example.com","data:text/html,bad"]){
    assert.throws(()=>validateSettings("homepage",{...defaults.homepage,primaryUrl}),/site path/);
  }
  assert.throws(()=>validateSettings("branding",{...defaults.branding,primaryColor:"red;display:none"}));
  assert.throws(()=>validateSettings("dashboard",{...defaults.dashboard,widgets:[]}));
  assert.throws(()=>validateSettings("homepage",{...defaults.homepage,starts:"2026-05-03",ends:"2026-05-01"}));
  assert.throws(()=>imageBytes("data:image/svg+xml;base64,QQ==","logo"));
  assert.equal(onColor("#ffffff"),"#000");
  assert.equal(onColor("#000000"),"#fff");
});
test("branding preserves admin access, escapes account headings and honors the default theme",()=>{
  const settings={...defaults.branding,login:'A "new" sign-in',theme:"dark"};
  const site={branding:{settings,revision:3,images:["favicon"]}};
  const admin=template("admin");
  assert.equal(present(admin,"/admin",site),admin);
  const account=present(template("account"),"/account",site);
  assert.match(account,/data-login="A &quot;new&quot; sign-in"/);
  assert.match(account,/data-default-theme="dark"/);
  assert.match(account,/site-image\/favicon\?v=3/);
});
test("unpublished dashboard banner copy stays out of page data",()=>{
  const settings={...defaults.dashboard,banner:"Later announcement",starts:"2030-01-01T00:00Z"};
  const page=present(template("dashboard"),"/home",{dashboard:{settings,revision:1,images:[]}},0);
  assert.match(page,/data-layout=/);
  assert.doesNotMatch(page,/Later announcement/);
});
test("stale editor saves stop before asset changes and audit writes",async()=>{
  const sql:string[]=[];
  const db={query:async(q:string)=>{sql.push(q);return {rowCount:0};}} as unknown as PoolClient;
  await assert.rejects(savePresentation(db,{area:"branding",settings:defaults.branding,images:{logo:null},revision:1},"actor"),/Another administrator/);
  assert.equal(sql.length,1);
});

test("branding default follows the system colour scheme",()=>{assert.equal(defaults.branding.theme,"system");});
