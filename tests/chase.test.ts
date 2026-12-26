import test from "node:test";
import assert from "node:assert/strict";
import {createOneDockServer} from "../apps/api/server.ts";

test("Chase public foundation routes are served without account services", async t => {
  const server=createOneDockServer();
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();
  assert.ok(address&&typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;

  const status=await fetch(origin+"/api/chase/status");
  assert.equal(status.status,200);
  const statusBody=await status.json() as {enabled:boolean;text:boolean;voice:boolean;integrations:boolean};
  assert.equal(statusBody.enabled,false);
  assert.equal(statusBody.text,true);
  assert.equal(statusBody.voice,false);
  assert.equal(statusBody.integrations,false);

  const script=await fetch(origin+"/chase.js");
  assert.equal(script.status,200);
  const chaseCode=await script.text();
  assert.match(chaseCode,/Ask Chase/);

  const style=await fetch(origin+"/chase.css");
  assert.equal(style.status,200);
  const floatingCss=await style.text();
  assert.match(floatingCss,/\.chase-panel/);

  const home=await fetch(origin+"/");
  assert.equal(home.status,200);
  const homeHtml=await home.text();
  assert.match(homeHtml,/\/chase\.js/);
  assert.match(homeHtml,/\/chase\.css/);
  assert.match(homeHtml,/id="onedock-chase-launcher"/);
  assert.match(homeHtml,/id="onedock-back-to-top"/);
  assert.match(chaseCode,/className="onedock-back-to-top"/);
  assert.match(chaseCode,/window\.scrollTo\(\{top:0/);
  assert.match(floatingCss,/\.chase-launcher\{right:18px;bottom:18px/);
  assert.match(floatingCss,/#music-player-launcher\{right:18px!important;bottom:72px!important/);
  assert.match(floatingCss,/\.onedock-back-to-top\{position:fixed;left:18px/);
  assert.match(floatingCss,/\.chase-launcher\{right:18px;bottom:18px/);
  assert.match(floatingCss,/html body button\.onedock-back-to-top\[hidden\]\{display:none!important/);
  assert.ok(floatingCss.includes(".chase-close:focus-visible"));
  assert.ok(floatingCss.includes("background:#155fc4!important"));
  assert.ok(floatingCss.includes("height:min(540px,calc(100dvh - 160px))"));
  assert.ok(floatingCss.includes(".chase-welcome-image{max-height:118px"));

});
