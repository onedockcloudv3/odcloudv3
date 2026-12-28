"use strict";
(async()=>{
 const primary=document.getElementById("student-primary-action");
 const secondary=document.getElementById("student-secondary-action");
 const note=document.getElementById("student-account-note");
 if(!primary||!secondary)return;
 try{
  const response=await fetch("/api/account/session",{credentials:"same-origin",cache:"no-store"});
  if(!response.ok)return;
  const data=await response.json();
  if(!data.user)return;
  primary.href="/student/portal";
  primary.textContent="Open Student Hub →";
  secondary.href="/account";
  secondary.textContent="Account settings";
  if(note)note.innerHTML="<strong>You’re signed in.</strong> Open your Student Hub to submit student verification and manage your offers. Student verification is only needed to unlock discounted checkout.";
 }catch(error){
  // Keep the public registration and sign-in links available if session lookup is unavailable.
 }
})();
