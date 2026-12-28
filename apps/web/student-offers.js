"use strict";
const status=document.getElementById("student-offer-status");
const checkoutStatus=document.getElementById("student-checkout-status");
const buttons=[...document.querySelectorAll("[data-student-plan]")];
async function request(action,body){
 const response=await fetch("/api/account/"+action,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
 let data={};try{data=await response.json()}catch{}
 if(!response.ok){const error=new Error(data.error||"Unable to connect to your OneDock account.");error.status=response.status;throw error}
 return data;
}
async function initialise(){
 try{
  await request("session");
  const {verification}=await request("student-verification-status");
  if(verification?.status==="approved"){
   status.textContent="Student status approved. You can continue to secure Stripe checkout.";
   status.classList.add("approved");
   buttons.forEach(button=>button.disabled=false);
  }else{
   status.textContent=verification?.status==="pending"?"Your student application is awaiting review. You can compare plans, but discounted checkout unlocks after approval.":"Student verification approval is required before purchasing. Submit your student ID and selfie in the Student Hub.";
  }
 }catch(error){
  if(error.status===401){location.replace("/account?next=%2Fstudent%2Foffers");return}
  status.textContent=error.message||"Student eligibility could not be checked. Please refresh and try again.";
 }
}
buttons.forEach(button=>button.addEventListener("click",async()=>{
 if(button.disabled)return;
 buttons.forEach(item=>item.disabled=true);
 checkoutStatus.hidden=false;checkoutStatus.textContent="Preparing secure Stripe checkout…";
 try{
  const result=await request("student-checkout",{plan:button.dataset.studentPlan});
  if(!result.url||!/^https:\/\//.test(result.url))throw new Error("Stripe checkout could not be started.");
  location.assign(result.url);
 }catch(error){
  checkoutStatus.textContent=error.message||"Checkout is unavailable.";
  buttons.forEach(item=>item.disabled=false);
 }
}));
void initialise();
