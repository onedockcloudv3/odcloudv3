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