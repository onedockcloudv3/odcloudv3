import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const read=name=>readFileSync(new URL("../apps/web/"+name,import.meta.url),"utf8");
test("Backup and Sync are one application and one canonical route",()=>{
 const account=read("account.js");
 const navigation=readFileSync(new URL("../apps/api/navigation.ts",import.meta.url),"utf8");
 const server=readFileSync(new URL("../apps/api/server.ts",import.meta.url),"utf8");
 assert.match(account,/if\(location.pathname==="\/sync"\)\{syncScreen\(\);return;\}/);
 assert.match(account,/<h3 id="security-heading" class="account-security-heading">/);
 assert.doesNotMatch(account,/<a href="#security-heading">Security<\/a>/);
 assert.match(navigation,/\["\/sync","Backup & Sync"\]/);
 assert.doesNotMatch(navigation,/\["\/backup","Backup"\]/);
 assert.match(navigation,/function normalizeNavigation/);
 assert.match(server,/pages\.set\("\/sync",\s*webFile\("backup\.html"\)\)/);
 assert.match(server,/pathname==="\/backup".*Location:"\/sync"/);
 assert.match(read("dashboard.js"),/\["Backup & Sync","\/sync"/);
 assert.doesNotMatch(read("dashboard.js"),/\["Backup","\/backup"|\["Sync","\/sync"/);
 assert.match(read("dashboard.html"),/href="\/sync">Manage Backup &amp; Sync/);
});
test("Transfer exposes file upload and requires confirmed Drive ID before sending",()=>{
 const html=read("transfer.html"),js=read("transfer.js");
 assert.match(html,/id="upload-transfer-file"/);
 assert.match(html,/id="retry-local-upload"/);
 assert.match(js,/item.id=await uploadLocal\(item\)/);
 assert.match(js,/if \(busy \|\| !selected\?\.id\) return/);
 assert.match(js,/request\("transfer\/create", \{id: item.id/);
});
test("shared modal X runs cancel guards and reuses existing close controls",()=>{
 const js=read("site-nav.js"),start=js.indexOf("function ensureDialogClose(dialog)"),end=js.indexOf("function refreshDialogCloses",start);
 assert.ok(start>=0&&end>start);
 let control,closed=0,clicked=0,prevented=false,exists=false;
 const dialog={open:true,classList:{add(){},contains(){return false;}},querySelector:()=>exists?control:null,querySelectorAll:()=>[],append(c){control=c;exists=true;},dispatchEvent(){return !prevented;},close(value){assert.equal(value,"cancel");closed++;this.open=false;}};
 const createElement=()=>({dataset:{},setAttribute(){},addEventListener(type,callback){this.click=callback;}});
 const context=vm.createContext({document:{createElement},Event});
 vm.runInContext(js.slice(start,end)+";globalThis.ensure=ensureDialogClose",context);
 context.ensure(dialog);assert.equal(control.type,"button");assert.equal(control.dataset.zunkoClose,"true");
 prevented=true;control.click();assert.equal(closed,0);
 prevented=false;control.click();assert.equal(closed,1);
 dialog.open=true;const existing={getAttribute:()=>null,textContent:"Cancel",getClientRects:()=>[{}],click(){clicked++;},disabled:true};
 dialog.querySelectorAll=()=>[existing];control.click();assert.equal(clicked,0);
 existing.disabled=false;control.click();assert.equal(clicked,1);assert.equal(closed,1);
});

test("Features has its own public route, Chase artwork and full feature catalogue",()=>{
 const server=readFileSync(new URL("../apps/api/server.ts",import.meta.url),"utf8");
 const navigation=readFileSync(new URL("../apps/api/navigation.ts",import.meta.url),"utf8");
 const features=read("features.html"),landing=read("index.html"),dashboard=read("dashboard.html"),styles=read("home.css");
 assert.match(server,/pathname === "\/" \? home : pathname === "\/features" \? features : roadmap/);
 assert.match(features,/Chase%20Welcomes%20You%20to%20OneDock\.png/);
 assert.match(features,/<h2>OneDock Drive<\/h2>/);
 for(const label of ["Radio & Playlists","Forms, Surveys & Notes","Account & Security","Chase AI","Family & Business"])assert.ok(features.includes(label),label);
 assert.doesNotMatch(features,/Creative Studio|creative-studio/);
 assert.doesNotMatch(navigation,/\["\/creative-studio","Creative Studio"\]/);
 assert.match(landing,/class="primary-link" href="\/features">Explore All Features/);
 assert.match(dashboard,/class="dashboard-features-button" href="\/features"/);
 assert.match(styles,/dashboard-features-button/);
});
