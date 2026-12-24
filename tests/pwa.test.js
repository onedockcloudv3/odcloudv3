import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
const read=name=>readFileSync(new URL("../apps/web/"+name,import.meta.url),"utf8");
test("PWA manifest declares standalone launch and available brand assets",()=>{const m=JSON.parse(read("manifest.webmanifest"));assert.equal(m.display,"standalone");assert.equal(m.start_url,"/home");assert.equal(m.scope,"/");for(const icon of m.icons)assert.ok(existsSync(new URL("../apps/web"+icon.src,import.meta.url)));assert.ok(m.icons.some(i=>i.sizes.includes("512x512")));assert.match(read("onedock-icon.svg"),/<svg/);});
test("PWA assets remain served without an install prompt in the shared shell",()=>{const s=readFileSync(new URL("../apps/api/server.ts",import.meta.url),"utf8");for(const name of ["manifest.webmanifest","zunko-mobile.js","zunko-sw.js","onedock-icon.svg"])assert.ok(s.includes("/"+name));const mobile=read("zunko-mobile.js");assert.match(mobile,/navigator\.serviceWorker\.register/);assert.doesNotMatch(mobile,/beforeinstallprompt|Add to Home Screen|Install OneDock/);});
