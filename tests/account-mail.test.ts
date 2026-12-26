import assert from "node:assert/strict";
import {test} from "node:test";
import {accountConfig} from "../apps/api/account-config.ts";
import {MailDeliveryError} from "../apps/api/accounts.ts";

test("Resend sender restrictions are classified without exposing provider messages", async t => {
  const account = accountConfig({
    ACCOUNTS_ENABLED: "true",
    APP_URL: "https://zunko.example",
    ACCOUNT_ENCRYPTION_KEY: "ab".repeat(32),
    RESEND_API_KEY: "test-key",
    ACCOUNT_EMAIL_FROM: "Zunko <accounts@example.com>",
    DATABASE_URL: "postgres://localhost/zunko",
  })!;
  t.after(() => account.pool.end());
  const rejected = (body: string, status = 403) => t.mock.method(globalThis, "fetch",
    async () => new Response(JSON.stringify({name: "validation_error", message: body}), {status}));

  const cases = [
    ["You can only send testing emails to your own email address (private@example.net)", 403, "test_sender_restriction"],
    ["The example.com domain is not verified.", 403, "sender_domain_unverified"],
    ["API key is invalid.", 401, "invalid_api_key"],
  ] as const;
  for (const [body, status, reason] of cases) {
    const fetchMock = rejected(body, status);
    try {
      await assert.rejects(account.sendLink("private@example.net", "verify", "https://zunko.example/account#token"),
        error => error instanceof MailDeliveryError && error.status === status && error.reason === reason &&
          !error.message.includes("private@example.net"));
    } finally {
      fetchMock.mock.restore();
    }
  }
});

import {brandedEmail, recipientHash} from "../apps/api/email.ts";
import {createZunkoServer} from "../apps/api/server.ts";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import type {Pool} from "pg";

test("branded mail escapes names, preserves action fragments and confirms unsubscribe before writing", async t => {
  const key = Buffer.alloc(32, 9);
  const writes: string[] = [];
  const pool = {query: async (sql:string, values:string[]) => {
    if(sql.includes("FROM frontend_navigation"))return {rows:[{items:null,revision:0}]};
    if(sql.includes("FROM feature_flags")||sql.includes("FROM site_presentation"))return {rows:[]};
    writes.push(values[0]);
  }} as unknown as Pool;
  const server = createZunkoServer({key,pool,origin:"https://example.com",sendLink:async()=>{}});
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.close();});
  const origin = "http://127.0.0.1:"+(server.address() as AddressInfo).port;
  const link = origin+"/account?next=%2Fadmin#reset=abc";
  const mail = brandedEmail(origin,key,"Test@example.com","Invitation","<b>Team & Co</b>","View",link);
  assert.ok(mail.html.includes("&lt;b&gt;Team &amp; Co&lt;/b&gt;"));
  assert.ok(mail.html.includes('href="'+link+'"'));
  assert.ok(mail.html.includes('href="'+origin+'/"'));
  assert.ok(mail.html.includes('src="'+origin+'/onedock-logo.svg"'));
  assert.ok(mail.html.includes('href="'+origin+'/terms"'));
  assert.ok(mail.text.includes(link));
  const url = mail.text.match(/Unsubscribe:\s*(http:\S+)/)![1];
  assert.ok(mail.html.includes('href="'+url+'"'));
  assert.ok(!url.includes("example.com"));
  for(const path of ["/","/terms","/zunko-light.webp"]){
    const response = await fetch(origin+path);
    assert.equal(response.status,200);
    await response.body?.cancel();
  }
  assert.match(await (await fetch(url)).text(), /form method="post"/);
  assert.equal((await fetch(url+"0",{method:"POST"})).status,400);
  assert.deepEqual(writes,[]);
  assert.equal((await fetch(url,{method:"POST"})).status,200);
  assert.deepEqual(writes,[recipientHash("test@example.com")]);
});

test("unsubscribed recipients still receive security mail but no transfer notices", async t => {
  const account = accountConfig({
    ACCOUNTS_ENABLED:"true", APP_URL:"https://zunko.example", ACCOUNT_ENCRYPTION_KEY:"ab".repeat(32),
    RESEND_API_KEY:"test", ACCOUNT_EMAIL_FROM:"accounts@example.com", DATABASE_URL:"postgres://localhost/zunko",
  })!;
  t.after(()=>account.pool.end());
  t.mock.method(account.pool,"query",async()=>({rowCount:1}));
  const deliveries: string[]=[];
  t.mock.method(globalThis,"fetch",async (_url:string, options:RequestInit)=>{
    deliveries.push(JSON.parse(String(options.body)).html);
    return new Response("{}");
  });
  await assert.rejects(account.sendLink("test@example.com","transfer","https://zunko.example/share#abc"),MailDeliveryError);
  for(const purpose of ["verify","reset","change-email"] as const){
    await account.sendLink("test@example.com",purpose,"https://zunko.example/account#"+purpose+"=token");
  }
  assert.equal(deliveries.length,3);
  for(const html of deliveries)assert.match(html,/Unsubscribe/);
});
