const status=document.getElementById("pd-subscription-status");
const trial=document.getElementById("pd-start-trial");
const note=document.getElementById("pd-trial-note");
const date=value=>value?new Date(value).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}):"";
async function request(path,options={}){
 const response=await fetch("/api/account/"+path,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"Request failed ("+response.status+").");
 return data;
}
function render(data){
 const active=data.plan==="premium";
 const isTrial=data.status==="trialing"&&active;
 status.replaceChildren();
 const title=document.createElement("strong");
 title.textContent=isTrial?"PulseDeck Premium trial active":active?"PulseDeck Premium active":"PulseDeck Standard";
 const detail=document.createElement("span");
 detail.textContent=isTrial?"Your 14-day trial ends "+date(data.endsAt)+".":active?"Premium access is active on your OneDock account.":data.trialUsed?"Your trial has ended. Premium access is not currently active.":"Premium is not currently active on this account.";
 status.append(title,detail);
 trial.disabled=active||!data.canStartTrial;
 monthlyButton.disabled=active;annualButton.disabled=active;
 if(active)checkoutNote.textContent="Premium is already active on this OneDock account.";
 trial.textContent=active?"Premium unlocked":data.canStartTrial?"Start my 14-day free trial":data.trialUsed?"Trial already used":"Verify your OneDock account";
 note.textContent=data.source==="admin"?"Premium access was granted by a OneDock administrator.":isTrial?"Trial ends "+date(data.endsAt)+".":data.trialUsed?"This OneDock account has already used its PulseDeck trial.":"A verified OneDock account can start one 14-day trial.";
}
async function refresh(){
 try{render(await request("pulsedeck-subscription"));}
 catch(error){status.replaceChildren(Object.assign(document.createElement("strong"),{textContent:"Sign in required"}),Object.assign(document.createElement("span"),{textContent:error.message+" Sign in to OneDock, then refresh this page."}));trial.disabled=true;trial.textContent="Sign in to start trial";note.textContent="Your subscription is linked to your OneDock account.";}
}
trial.addEventListener("click",async()=>{
 trial.disabled=true;trial.textContent="Activating trial…";note.textContent="Starting your 14-day Premium trial.";
 try{const result=await request("pulsedeck-trial-start",{method:"POST",body:"{}"});note.textContent="Your trial is active until "+date(result.endsAt)+".";await refresh();}
 catch(error){note.textContent=error.message;await refresh();}
});
void refresh();

const monthlyButton=document.getElementById("pd-checkout-monthly");
const annualButton=document.getElementById("pd-checkout-annual");
const checkoutNote=document.getElementById("pd-checkout-note");
async function beginCheckout(period,button){
 const other=period==="monthly"?annualButton:monthlyButton;
 monthlyButton.disabled=true;annualButton.disabled=true;
 const original=button.textContent;button.textContent="Opening secure checkout…";
 checkoutNote.textContent="Preparing your secure Stripe Checkout session.";
 try{
  const result=await request("pulsedeck-checkout",{method:"POST",body:JSON.stringify({period})});
  if(!result.url||!/^https:\/\//.test(result.url))throw new Error("Stripe did not return a valid checkout URL.");
  window.location.assign(result.url);
 }catch(error){
  checkoutNote.textContent=error.message;
  monthlyButton.disabled=false;annualButton.disabled=false;button.textContent=original;
 }
}
monthlyButton.addEventListener("click",()=>void beginCheckout("monthly",monthlyButton));
annualButton.addEventListener("click",()=>void beginCheckout("annual",annualButton));
const params=new URLSearchParams(window.location.search);
if(params.get("billing")==="success")checkoutNote.textContent="Payment submitted. OneDock is confirming your PulseDeck Premium subscription.";
if(params.get("billing")==="cancelled")checkoutNote.textContent="Checkout was cancelled. Your PulseDeck subscription has not changed.";
