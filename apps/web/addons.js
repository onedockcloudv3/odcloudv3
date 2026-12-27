const products=[
{id:"home",name:"OneDock Home",group:"OneDock Life",icon:"⌂",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"Your household command centre for the practical details of running a home.",features:["Property and room records","Appliances, serial numbers and warranties","Maintenance history and due dates","Household bills and provider details","Home inventory and item values","Household tasks and useful contacts"],href:"/life/home",purchase:true,checkout:"life-home"},
{id:"pets",name:"OneDock Pets",group:"OneDock Life",icon:"♡",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"A dedicated space for your pets’ profiles, care details and important records.",features:["Pet profiles and identifying details","Microchip and breed information","Veterinary practice and contact details","Insurance provider and policy details","Private care notes"],href:"/life/pets",purchase:true,checkout:"life-pets"},
{id:"estate",name:"OneDock Estate",group:"OneDock Life",icon:"▤",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"Organise estate documents, wishes and trusted contacts.",features:["Estate and asset document register","Will and estate planning checklist","Nominated contacts and access instructions","Private legacy messages and records"],href:"/life/estate",purchase:true,checkout:"life-estate"},
{id:"motor",name:"OneDock Motor",group:"OneDock Life",icon:"◇",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"Keep vehicle documents, servicing and renewal dates together.",features:["Vehicle profiles and mileage logs","MOT, tax and insurance reminders","Service and repair history","Receipts and ownership documents"],href:"/life/motor",purchase:true,checkout:"life-motor"},
{id:"finance",name:"OneDock Finance",group:"OneDock Life",icon:"£",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"Understand household budgets, bills and personal spending.",features:["Monthly budgets and spending categories","Bills and subscription tracker","Savings goals and progress","Financial document organiser"],href:"/life/finance",purchase:true,checkout:"life-finance"},
{id:"travel",name:"OneDock Travel",group:"OneDock Life",icon:"✈",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"Keep trip plans, bookings and travel documents together.",features:["Itineraries and booking confirmations","Travel document wallet","Packing lists and trip checklists","Emergency contacts"],href:"/life/travel",purchase:true,checkout:"life-travel"},
{id:"heritage",name:"OneDock Heritage",group:"OneDock Life",icon:"⌘",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"Preserve family stories, photographs and genealogy research.",features:["Family profiles and relationships","Historical documents and photographs","Family stories and memories","Events, milestones and research sources"],href:"/life/heritage",purchase:true,checkout:"life-heritage"},
{id:"kitchen",name:"OneDock Kitchen",group:"OneDock Life",icon:"♨",price:"$1.99",annualPrice:"$19.99",status:"Available workspace",description:"Collect recipes, plan meals and organise shopping.",features:["Personal digital recipe book","Weekly meal planner","Shopping lists and pantry notes","Family recipe collections"],href:"/life/kitchen",purchase:true,checkout:"life-kitchen"},

{id:"sign",name:"OneDock Sign",group:"Productivity",icon:"✍",price:"$3.99",status:"Purchase available",description:"Prepare, send and manage documents for electronic signature.",features:["Signature requests and signer tracking","Reusable document templates","Parallel and sequential signing","Witness fields and signer roles","Audit trail and completion certificates","Automatic signing reminders","OneDock Drive integration"],href:"/sign",trial:"3-day free trial",purchase:true},
{id:"vault-shield",name:"Vault Shield",group:"Security",icon:"🔐",price:"$1.99",status:"Purchase available",description:"Extend OneDock Vault with advanced organisation, recovery and document tools.",features:["Encrypted folders and secure records","Favourites and quick access","Recycle bin and restore tools","Document OCR scanning","Document expiry reminders"],href:"/vault",purchase:true},
{id:"pos-plus",name:"OneDock POS+",group:"Business",icon:"▦",price:"$19.99",annualPrice:"$199.99",status:"Purchase available",description:"A complete point-of-sale and retail management workspace for growing businesses, with account-level licensing and flexible plans.",features:["Fast point-of-sale checkout","Product catalogue and barcode scanning","Inventory, stock adjustments and alerts","Customers, suppliers and purchase orders","Returns, refunds and discounts","Cash register and shift management","Staff access and permissions","Sales, tax and profit reporting","Multi-location tools on Business plan","One subscription per business account"],href:"/pos",trial:"14-day free trial",purchase:true}
];
const grid=document.getElementById("addons-grid"),catalogue=document.getElementById("addons-catalogue"),detail=document.getElementById("addon-detail"),breadcrumb=document.getElementById("addons-breadcrumb");
const slug=location.pathname.startsWith("/addons/")?location.pathname.split("/")[2]:"";
function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;}
function card(p){const a=el("a","addon-catalogue-card");a.href="/addons/"+p.id;const top=el("div","addon-card-top");top.append(el("span","addon-card-icon",p.icon),el("span","addon-card-group",p.group));a.append(top,el("h3","",p.name),el("p","addon-card-description",p.description));const bottom=el("div","addon-card-bottom");bottom.append(el("strong","addon-card-price",p.price+" / month"+(p.annualPrice?" · "+p.annualPrice+" / year":"")),el("span","addon-card-link","View add-on →"));a.append(bottom);return a;}
function renderDetail(p){
document.title=p.name+" | OneDock Add-ons";
document.getElementById("addons-title").textContent=p.name;
document.getElementById("addons-intro").textContent=p.description;
catalogue.hidden=true;breadcrumb.hidden=false;detail.hidden=false;
const head=el("div","addon-detail-head");head.append(el("span","addon-detail-icon",p.icon));const copy=el("div");copy.append(el("p","addons-eyebrow",p.group.toUpperCase()),el("h2","",p.name),el("p","addon-detail-description",p.description));head.append(copy);detail.append(head);
const status=el("p","addon-detail-status",p.status);detail.append(status);
detail.append(el("h3","addon-detail-subheading","What's included"));const list=el("ul","addon-detail-features");for(const f of p.features)list.append(el("li","",f));detail.append(list);
const purchase=el("section","addon-purchase-panel");purchase.append(el("p","addons-eyebrow","PRICING"),el("h3","","Choose your billing term"),el("p","addon-detail-price",p.price+" / month"+(p.annualPrice?" · "+p.annualPrice+" / year":"")));
if(p.trial)purchase.append(el("p","addon-trial",p.trial+" · Payment method collected at checkout."));
if(p.purchase&&p.id==="sign"){const button=el("button","addon-buy-button","Start 3-day free trial");button.type="button";button.id="sign-addon-start";purchase.append(button);purchase.append(el("p","addon-status","Checking checkout availability…"));const open=el("a","addon-detail-open","Open OneDock Sign →");open.href="/sign";open.hidden=true;purchase.append(open);const manage=el("button","addon-buy-secondary","Manage subscription");manage.type="button";manage.id="sign-addon-manage";manage.hidden=true;purchase.append(manage);}
else if(p.purchase&&p.id==="pos-plus"){
 purchase.append(el("p","addon-purchase-note","One subscription covers your business account. Start with a 14-day free trial; choose monthly or annual billing."));
 const tiers=[["starter","Starter","$19.99 / month","$199.99 / year","For independent shops and sole traders."],["professional","Professional","$39.99 / month","$399.99 / year","For established retailers and growing teams."],["business","Business","$79.99 / month","$799.99 / year","For multi-location businesses and advanced operations."]];
 const grid=el("div","pos-plus-plan-grid");
 for(const [id,name,monthly,annual,desc] of tiers){
  const panel=el("article","pos-plus-plan-card"+(id==="professional"?" is-featured":""));
  if(id==="professional")panel.append(el("span","pos-plus-plan-badge","MOST POPULAR"));
  panel.append(el("h4","",name),el("p","pos-plus-plan-description",desc),el("strong","pos-plus-monthly-price",monthly),el("span","pos-plus-annual-price",annual));
  for(const [period,label] of [["monthly","Choose monthly"],["annual","Choose annual"]]){
   const b=el("button","addon-buy-button pos-plus-buy-button",label);b.type="button";b.dataset.posPlusPlan=id;b.dataset.posPlusPeriod=period;panel.append(b);
  }
  grid.append(panel);
 }
 purchase.append(grid);
 purchase.append(el("p","addon-status","Checking POS+ subscription availability…"));
 const manage=el("button","addon-buy-secondary","Manage POS+ subscription");manage.type="button";manage.id="pos-plus-manage";manage.hidden=true;purchase.append(manage);
}
else if(p.purchase&&p.id==="vault-shield"){purchase.append(el("p","addon-purchase-note","Choose monthly or annual Vault Shield billing from the secure checkout options below."));for(const [period,label] of [["monthly","$1.99 / month"],["annual","$19.99 / year"]]){const b=el("button","addon-buy-button", "Choose "+label);b.type="button";b.dataset.period=period;purchase.append(b);}purchase.append(el("p","addon-status","Checking Vault Shield availability…"));const manage=el("button","addon-buy-secondary","Manage subscription");manage.type="button";manage.id="addon-manage";manage.hidden=true;purchase.append(manage);}
else if(p.purchase&&p.checkout?.startsWith("life-")){const button=el("button","addon-buy-button","Start 3-day free trial");button.type="button";button.dataset.lifeCheckout=p.checkout;purchase.append(button);purchase.append(el("p","addon-status","Checking checkout availability…"));const open=el("a","addon-detail-open","Open workspace →");open.href=p.href;open.hidden=true;purchase.append(open);const manage=el("button","addon-buy-secondary","Manage subscription");manage.type="button";manage.dataset.lifeManage=p.checkout.replace(/-/g,"_");manage.hidden=true;purchase.append(manage);}
else{const link=el("a","addon-buy-button",p.status==="Available workspace"?"Open workspace →":"Back to add-ons");link.href=p.status==="Available workspace"?p.href:"/addons";purchase.append(link);if(p.status!=="Available workspace")purchase.append(el("p","addon-purchase-note","This workspace is not available for purchase yet."));}
detail.append(purchase);
if(p.group==="OneDock Life"){
const bundle=el("section","addon-purchase-panel addon-life-bundle");
bundle.append(el("p","addons-eyebrow","BEST VALUE · ONEDOCK LIFE COMPLETE"),el("h3","","Get all 8 Life add-ons"),el("p","addon-detail-description","One subscription includes Home, Estate, Motor, Pets, Finance, Travel, Heritage and Kitchen."),el("p","addon-detail-price","$9.99 / month · $99.99 / year"));for(const [period,label] of [["monthly","$9.99 / month"],["annual","$99.99 / year"]]){const b=el("button","addon-buy-button","Choose "+label);b.type="button";b.dataset.lifeComplete=period;bundle.append(b);}bundle.append(el("p","addon-status","Checking Life Complete availability…"));const manage=el("button","addon-buy-secondary","Manage Life Complete");manage.type="button";manage.id="life-complete-manage";manage.hidden=true;bundle.append(manage);
detail.append(bundle);
}
}
if(slug){const p=products.find(x=>x.id===slug);if(p)renderDetail(p);else{catalogue.append(el("p","","This add-on could not be found."));}}
else{
const bundle=el("article","addon-life-complete-card");
bundle.append(el("p","addons-eyebrow","BEST VALUE · ONEDOCK LIFE COMPLETE"),el("h3","","Get all 8 Life add-ons"),el("p","addon-card-description","One subscription includes Home, Estate, Motor, Pets, Finance, Travel, Heritage and Kitchen."));
const bottom=el("div","addon-card-bottom");
bottom.append(el("strong","addon-card-price","$9.99 / month · $99.99 / year"));
const actions=el("div","addon-card-actions");
for(const [period,label] of [["monthly","Choose $9.99 / month"],["annual","Choose $99.99 / year"]]){const b=el("button","addon-buy-button",label);b.type="button";b.dataset.lifeComplete=period;actions.append(b);}
bottom.append(actions);bundle.append(bottom);
bundle.append(el("p","addon-status","Checking Life Complete availability…"));
const manage=el("button","addon-buy-secondary","Manage Life Complete");manage.type="button";manage.id="life-complete-manage";manage.hidden=true;bundle.append(manage);
grid.append(bundle);
for(const p of products)grid.append(card(p));
}
const statusEl=document.querySelector(".addon-status");
function setStatus(message,error=false){if(statusEl){statusEl.textContent=message;statusEl.dataset.error=String(error);}}
async function api(action,body){const opts=body===undefined?{credentials:"same-origin",cache:"no-store"}:{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};const r=await fetch("/api/account/"+action,opts);const d=await r.json().catch(()=>({error:"Unreadable server response."}));if(r.status===401){location.replace("/account?next=%2Faddons%2F"+slug);throw new Error("Please sign in.");}if(!r.ok)throw new Error(d.error||"Unable to contact OneDock.");return d;}
async function go(result){let u;try{u=new URL(result?.url);}catch{throw new Error("Secure checkout link was not returned.");}if(u.protocol!=="https:")throw new Error("Checkout link is not secure.");location.assign(u.href);}
const sign=document.getElementById("sign-addon-start");if(sign){sign.disabled=true;(async()=>{try{const state=await api("life-sign-status",{});if(state.active){setStatus("OneDock Sign is active on your account.");sign.hidden=true;const open=document.querySelector(".addon-detail-open");if(open)open.hidden=false;const manage=document.getElementById("sign-addon-manage");if(manage)manage.hidden=false;}else if(state.available){setStatus("Available to eligible members. Start your 3-day free trial.");sign.disabled=false;}else{setStatus("Sign checkout is not currently configured.",true);}}catch(e){setStatus(e.message,true);}})();sign.addEventListener("click",async()=>{sign.disabled=true;setStatus("Preparing secure Stripe checkout…");try{await go(await api("life-sign-checkout",{}));}catch(e){setStatus(e.message,true);sign.disabled=false;}});}
const signManage=document.getElementById("sign-addon-manage");if(signManage)signManage.addEventListener("click",async()=>{try{await go(await api("subscription-change",{service:"life_sign",operation:"manage"}));}catch(e){setStatus(e.message,true);}});
const vaultButtons=[...document.querySelectorAll("[data-period]")];if(vaultButtons.length){for(const b of vaultButtons)b.disabled=true;(async()=>{try{const s=await api("session");if(!s?.user)throw new Error("Please sign in to purchase Vault Shield.");const d=await api("vault-shield");if(d.premium){setStatus("Vault Shield is active on your account.");document.getElementById("addon-manage").hidden=false;return;}for(const b of vaultButtons)b.disabled=!d.periods?.includes(b.dataset.period);setStatus("Choose a billing period to continue.");}catch(e){setStatus(e.message,true);}})();for(const b of vaultButtons)b.addEventListener("click",async()=>{b.disabled=true;try{await go(await api("vault-shield-checkout",{period:b.dataset.period}));}catch(e){setStatus(e.message,true);b.disabled=false;}});document.getElementById("addon-manage")?.addEventListener("click",async()=>{try{await go(await api("subscription-change",{service:"vault_shield",operation:"manage"}));}catch(e){setStatus(e.message,true);}});}

document.querySelectorAll("[data-life-checkout]").forEach(button=>{
  const action=button.dataset.lifeCheckout+"-checkout";
  const statusAction=button.dataset.lifeCheckout+"-status";
  const service=button.dataset.lifeCheckout.replace(/-/g,"_");
  button.disabled=true;
  (async()=>{try{const s=await api("session");if(!s?.user)throw new Error("Please sign in to purchase this add-on.");const state=await api(statusAction,{});if(state.active){setStatus("This add-on is active on your account.");button.hidden=true;document.querySelector(".addon-detail-open")?.removeAttribute("hidden");document.querySelector("[data-life-manage]")?.removeAttribute("hidden");}else if(state.available===false){setStatus(state.reason||"Checkout is not currently configured.",true);}else{setStatus("Available. Start a 3-day free trial.");button.disabled=false;}}catch(e){setStatus(e.message,true);}})();
  button.addEventListener("click",async()=>{button.disabled=true;setStatus("Preparing secure Stripe checkout…");try{await go(await api(action,{}));}catch(e){setStatus(e.message,true);button.disabled=false;}});
});
document.querySelectorAll("[data-life-manage]").forEach(manage=>manage.addEventListener("click",async()=>{try{await go(await api("subscription-change",{service:manage.dataset.lifeManage,operation:"manage"}));}catch(e){setStatus(e.message,true);}}));
const completeButtons=[...document.querySelectorAll("[data-life-complete]")];
if(completeButtons.length){for(const b of completeButtons)b.disabled=true;(async()=>{try{const s=await api("session");if(!s?.user)throw new Error("Please sign in to purchase Life Complete.");const state=await api("life-complete-status",{});if(state.active){setStatus("Life Complete is active on your account.");for(const b of completeButtons)b.hidden=true;document.getElementById("life-complete-manage").hidden=false;return;}if(!state.available){setStatus("Life Complete checkout is not currently configured.",true);return;}for(const b of completeButtons)b.disabled=!state.periods?.includes(b.dataset.lifeComplete);setStatus("Choose a billing period to continue.");}catch(e){setStatus(e.message,true);}})();for(const b of completeButtons)b.addEventListener("click",async()=>{b.disabled=true;setStatus("Preparing secure Stripe checkout…");try{await go(await api("life-complete-checkout",{period:b.dataset.lifeComplete}));}catch(e){setStatus(e.message,true);b.disabled=false;}});document.getElementById("life-complete-manage")?.addEventListener("click",async()=>{try{await go(await api("subscription-change",{service:"life_complete",operation:"manage"}));}catch(e){setStatus(e.message,true);}});}


// OneDock POS+ account-level subscription controls.
const posPlusButtons=[...document.querySelectorAll("[data-pos-plus-plan][data-pos-plus-period]")];
if(posPlusButtons.length){
 for(const button of posPlusButtons)button.disabled=true;
 const manage=document.getElementById("pos-plus-manage");
 (async()=>{
  try{
   const session=await api("session");
   if(!session?.user)throw new Error("Please sign in to subscribe to OneDock POS+.");
   const state=await api("pos-plus-status",{});
   if(state.active){
    setStatus("POS+ "+(state.plan||"subscription")+" is "+state.status+" on this business account.");
    posPlusButtons.forEach(button=>button.hidden=true);
    if(manage)manage.hidden=false;
    return;
   }
   if(!state.available){setStatus("POS+ checkout is not fully configured yet. Please contact support.",true);return;}
   posPlusButtons.forEach(button=>button.disabled=!state.periods?.includes(button.dataset.posPlusPeriod));
   setStatus("Choose a plan and billing term. Your 14-day trial starts at secure checkout.");
  }catch(error){setStatus(error.message||"Unable to check POS+ availability.",true);}
 })();
 posPlusButtons.forEach(button=>button.addEventListener("click",async()=>{
  button.disabled=true;
  setStatus("Preparing secure POS+ checkout…");
  try{await go(await api("pos-plus-checkout",{plan:button.dataset.posPlusPlan,period:button.dataset.posPlusPeriod}));}
  catch(error){setStatus(error.message||"Unable to start POS+ checkout.",true);button.disabled=false;}
 }));
 manage?.addEventListener("click",async()=>{
  manage.disabled=true;
  try{await go(await api("subscription-change",{service:"pos_plus",operation:"manage"}));}
  catch(error){setStatus(error.message||"Unable to open subscription management.",true);manage.disabled=false;}
 });
}
