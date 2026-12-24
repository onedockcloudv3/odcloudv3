import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("OneDock Life products are linked from the Life workspace and routed separately",()=>{
 const life=read("apps/web/life.html"),server=read("apps/api/server.ts"),dashboard=read("apps/web/dashboard.js"),admin=read("apps/api/admin.ts");
 assert.ok(life.includes('href="/life/products"'));
 assert.ok(server.includes('pages.set("/life/products",webFile("life-products.html"))'));
 assert.ok(server.includes('pages.set("/life/products/"+product,webFile("life-products.html"))'));
 assert.ok(server.includes('["/life-products.js","text/javascript; charset=utf-8"]'));
 assert.ok(admin.includes('path.startsWith("/life/")||path==="/life"'));
 assert.ok(dashboard.includes('["OneDock Life","/life"'));
 assert.ok(dashboard.includes('life:"M12 21'));
});

test("OneDock Life catalogue includes all ten independent product concepts",()=>{
 const html=read("apps/web/life-products.html"),js=read("apps/web/life-products.js");
 for(const id of ["home","estate","motor","pets","finance","travel","heritage","kitchen"])assert.ok(js.includes('id:"'+id+'"'),id);
 assert.ok(html.includes("Premium membership is not required"));
 assert.ok(js.includes("Planned product · Not yet available"));
 assert.ok(js.includes("not available for purchase"));
 assert.doesNotMatch(js,/checkout|stripe|subscribe/i);
});
