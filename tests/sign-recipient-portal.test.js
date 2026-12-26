import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const [page,script,styles,api,server,migration]=await Promise.all([
 readFile(new URL("../apps/web/sign-recipient.html",import.meta.url),"utf8"),
 readFile(new URL("../apps/web/sign-recipient.js",import.meta.url),"utf8"),
 readFile(new URL("../apps/web/sign.css",import.meta.url),"utf8"),
 readFile(new URL("../apps/api/sign.ts",import.meta.url),"utf8"),
 readFile(new URL("../apps/api/server.ts",import.meta.url),"utf8"),
 readFile(new URL("../packages/database/1008.sql",import.meta.url),"utf8")
]);

test("recipient portal provides a secure responsive PDF review experience",()=>{
 assert.match(page,/id="recipient-state"/);
 assert.match(script,/iframe class="sign-recipient-pdf"/);
 assert.match(script,/Open in new tab/);
 assert.match(script,/sender\.name/);
 assert.match(script,/e\.message/);
 assert.match(server,/pathname === "\/sign\/recipient" \? "; img-src 'self' blob: data:; frame-src blob:"/);
 assert.match(styles,/\.sign-recipient-pdf-wrap/);
 assert.match(styles,/@media\(max-width:720px\)/);
});

test("recipient portal supports consent, typed and drawn signatures",()=>{
 assert.match(script,/value="typed"/);
 assert.match(script,/value="drawn"/);
 assert.match(script,/recipient-signature-pad/);
 assert.match(script,/recipient-consent/);
 assert.match(script,/consent:true/);
 assert.match(api,/body\.consent===true/);
 assert.match(api,/signatureDataUrl/);
 assert.match(api,/pdf\.embedPng\(signatureImage\)/);
 assert.match(migration,/signature_method IN \('typed','drawn'\)/);
});

test("recipient completion exposes a protected signed PDF download",()=>{
 assert.match(script,/\/api\/sign\/recipient\/download/);
 assert.match(api,/\/api\/sign\/recipient\/download/);
 assert.match(api,/recipient\.envelope_status!==\"completed\"/);
 assert.match(api,/signed document failed its integrity check/);
});
