import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../apps/web/account.js",import.meta.url),"utf8");
const checkout=source.slice(source.indexOf("function storageCheckoutUrl("));
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.textContent="";}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
}
function harness(search, records=[], approve=true){
  const content=new Element("main"),heading=new Element("h1"),description=new Element("p"),calls=[],redirects=[],notices=[];
  const document={body:{classList:{add(){}}},createElement:tag=>new Element(tag)};
  const location={search,assign:url=>redirects.push(url)};
  const request=async(action,body)=>{calls.push([action,body]);if(action==="billing")return {currency:"USD",plans:[{id:"plus",name:"Plus",bytes:100*1024**3,monthly:299,annual:2990,periods:["monthly","annual"]}]};if(action==="subscriptions")return {subscriptions:records};if(action==="subscription-change"&&body.operation==="preview")return {currency:"usd",amountDue:125,downgrade:false};if(action==="billing-checkout"||action==="subscription-change")return {url:"https://checkout.stripe.com/test"};throw Error(action);};
  const screen=(title,detail)=>{heading.textContent=title;description.textContent=detail;content.replaceChildren();};
  const fn=new Function("document","location","request","screen","notice","content","heading","description","premiumLogo","confirm",checkout+"\nreturn showStorageCheckout;");
  const show=fn(document,location,request,screen,(...v)=>notices.push(v),content,heading,description,()=>{},()=>approve);
  const flatten=()=>{const visit=e=>[e,...e.children.flatMap(visit)];return visit(content);};
  const btn=label=>flatten().find(e=>e.tag==="button"&&e.textContent===label);
  return {show,flatten,btn,calls,redirects,notices,heading};
}
test("review, cancel, accept saving and submit a server-priced first payment",async()=>{
  const h=harness("?service=drive&plan=plus&period=monthly");await h.show();
  assert.ok(h.flatten().some(e=>e.textContent.includes("100 GB")));
  h.btn("Cancel checkout").onclick();
  assert.ok(h.flatten().some(e=>e.textContent==="Save 10% on your first payment"));
  h.btn("Accept 10% saving").onclick();
  await h.btn("Continue to secure checkout").onclick();
  assert.deepEqual(h.calls.at(-1),["billing-checkout",{plan:"plus",period:"monthly",amount:299,currency:"USD",acceptRenewal:true,review:true,discount:true}]);
  assert.equal(h.redirects[0],"https://checkout.stripe.com/test");
});
test("Stripe cancellation reopens offer and allows declining without payment",async()=>{
  const h=harness("?service=drive&plan=plus&period=annual&billing=cancelled");await h.show();
  assert.ok(h.btn("Accept 10% saving"));
  h.btn("No thanks — return to plans").onclick();
  assert.deepEqual(h.redirects,["/storage"]);
  assert.equal(h.calls.length,2);
});
test("existing subscription uses portal rather than creating a duplicate",async()=>{
  const h=harness("?service=drive&plan=plus&period=monthly",[{service:"drive",source:"stripe",plan:"premium",status:"active"}]);await h.show();
  await h.btn("Review change securely").onclick();
  assert.deepEqual(h.calls.at(-2),["subscription-change",{service:"drive",operation:"preview",plan:"plus",period:"monthly"}]);
  assert.deepEqual(h.calls.at(-1),["subscription-change",{service:"drive",operation:"change",plan:"plus",period:"monthly"}]);
  assert.equal(h.redirects[0],"https://checkout.stripe.com/test");
  assert.ok(!h.calls.some(([action])=>action==="billing-checkout"));
});
test("an already discounted cancelled session retains the saving without stacking",async()=>{
  const h=harness("?service=drive&plan=plus&period=monthly&billing=cancelled&discount=used");await h.show();
  assert.equal(h.btn("Accept 10% saving"),undefined);
  await h.btn("Continue to secure checkout").onclick();
  assert.equal(h.calls.at(-1)[1].discount,true);
});

test("declining a plan change quote does not submit a change",async()=>{const h=harness("?service=drive&plan=plus&period=monthly",[{service:"drive",source:"stripe",plan:"premium",status:"active"}],false);await h.show();await h.btn("Review change securely").onclick();assert.equal(h.calls.at(-1)[1].operation,"preview");assert.equal(h.redirects.length,0);});
