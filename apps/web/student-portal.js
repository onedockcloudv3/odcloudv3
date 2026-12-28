"use strict";
const loading=document.getElementById("student-portal-loading");
const errorBox=document.getElementById("student-portal-error");
const content=document.getElementById("student-portal-content");
const signout=document.getElementById("student-signout");
async function accountRequest(action,body){
 const response=await fetch("/api/account/"+action,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
 let data={};try{data=await response.json();}catch{}
 if(!response.ok){const e=new Error(data.error||"Unable to connect to your OneDock account.");e.status=response.status;throw e;}return data;
}
function showError(message){loading.hidden=true;errorBox.hidden=false;errorBox.textContent=message;}
async function initialise(){
 try{
  const {user}=await accountRequest("session");
  document.getElementById("student-name").textContent=user.name||"student";
  document.getElementById("student-email").textContent=user.email;
  document.getElementById("student-security").textContent=user.twoFactorEnabled?"Two-factor authentication enabled":"Keep your account secure with two-factor authentication in Account settings.";
  loading.hidden=true;content.hidden=false;
 }catch(e){
  if(e.status===401){location.replace("/account?next=%2Fstudent%2Fportal");return;}
  showError(e.message||"Student Portal is temporarily unavailable. Please try again.");
 }
}
signout.addEventListener("click",async()=>{
 signout.disabled=true;
 try{await accountRequest("logout",{});location.replace("/student");}
 catch(e){showError(e.message||"Could not sign out. Please retry.");signout.disabled=false;}
});
void initialise();
const verificationState=document.getElementById("student-verification-state");
const verificationWrap=document.getElementById("student-verification-form-wrap");
const verificationForm=document.getElementById("student-verification-form");
const studentUpgrades=document.getElementById("student-upgrades");
const checkoutStatus=document.getElementById("student-checkout-status");
const offerEligibility=document.getElementById("student-offer-eligibility");
function setOfferEligibility(message,className){if(!offerEligibility)return;offerEligibility.textContent=message;if(className)offerEligibility.className=className;}
let studentCheckoutEligible=false;
document.querySelectorAll("[data-student-plan]").forEach(button=>button.disabled=true);
async function loadStudentVerification(){
 try{
  const {verification}=await accountRequest("student-verification-status");
  verificationWrap.hidden=true;
  if(!verification){verificationState.textContent="Not yet verified. You can browse all student offers now; submit your student ID and selfie to unlock discounted checkout.";verificationWrap.hidden=false;verificationWrap.classList.remove("hidden");setOfferEligibility("Verify your student status to unlock these discounted prices at checkout.");return;}
  if(verification.status==="approved"){studentCheckoutEligible=true;verificationState.className="state approved";verificationState.textContent="Student status approved. This account is eligible for student-discount checkout during the approved period.";offerEligibility.className="state approved";setOfferEligibility("Verified student — discounted checkout is available.","state approved");document.querySelectorAll("[data-student-plan]").forEach(button=>button.disabled=false);return;}
  if(verification.status==="pending"){verificationState.className="state";verificationState.textContent="Verification pending review. You can continue using your account and browse offers; discounts unlock after approval.";setOfferEligibility("Your verification is being reviewed. Discounted checkout unlocks after approval.");return;}
  verificationState.className="state rejected";verificationState.textContent="Your last submission was not approved. "+(verification.rejectionReason||"Please submit updated evidence for another review.");verificationWrap.hidden=false;verificationWrap.classList.remove("hidden");verificationForm.elements.institutionEmail.value=verification.institutionEmail||"";
  const details=verification.details||{};
  verificationForm.elements.institutionName.value=details.institutionName||"";
  verificationForm.elements.course.value=details.course||"";
  verificationForm.elements.graduationYear.value=details.graduationYear||"";
  setOfferEligibility("Update your verification evidence to unlock discounted checkout.");
  verificationForm.elements.institutionEmail.value=verification.institutionEmail||"";
 }catch(e){verificationState.textContent=e.message||"Unable to load student verification status.";setOfferEligibility("Student eligibility could not be checked. Please refresh before attempting checkout.");document.querySelectorAll("[data-student-plan]").forEach(button=>button.disabled=true);}
}
verificationForm?.addEventListener("submit",async event=>{
 event.preventDefault();
 const submit=verificationForm.querySelector("button[type=submit]");
 const idFile=verificationForm.elements.studentId.files[0],selfieFile=verificationForm.elements.selfie.files[0];
 if(!idFile||!selfieFile)return;
 if(idFile.size>3*1024*1024||selfieFile.size>3*1024*1024){verificationState.textContent="Each file must be no larger than 3 MB.";return;}
 submit.disabled=true;verificationState.className="state";verificationState.textContent="Uploading securely and submitting for review…";
 const dataUrl=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("Could not read selected file."));reader.readAsDataURL(file);});
 try{
  await accountRequest("student-verification-submit",{
   institutionName:verificationForm.elements.institutionName.value,
   institutionEmail:verificationForm.elements.institutionEmail.value,
   course:verificationForm.elements.course.value,
   graduationYear:Number(verificationForm.elements.graduationYear.value),
   consent:verificationForm.elements.consent.checked,
   studentId:await dataUrl(idFile),selfie:await dataUrl(selfieFile)
  });
  verificationForm.reset();await loadStudentVerification();verificationState.textContent="Your documents have been submitted. Student discounts will be available once your application is approved.";
 }catch(e){verificationState.className="state rejected";verificationState.textContent=e.message||"Submission failed. Please try again.";}
 finally{submit.disabled=false;}
});
void loadStudentVerification();

document.querySelectorAll("[data-student-plan]").forEach(button=>{
 button.addEventListener("click",async()=>{
  if(button.disabled)return;
  document.querySelectorAll("[data-student-plan]").forEach(item=>item.disabled=true);
  if(!checkoutStatus){verificationState.textContent="Student checkout status is unavailable on this page. Please open Student Offers to continue.";return;}checkoutStatus.hidden=false;checkoutStatus.textContent="Preparing secure Stripe checkout…";
  try{
   const result=await accountRequest("student-checkout",{plan:button.dataset.studentPlan});
   if(!result.url||!/^https:\/\//.test(result.url))throw new Error("Checkout could not be started.");
   location.assign(result.url);
  }catch(error){
   checkoutStatus.textContent=error.message||"Student checkout is unavailable.";
   document.querySelectorAll("[data-student-plan]").forEach(item=>item.disabled=!studentCheckoutEligible);
  }
 });
});
