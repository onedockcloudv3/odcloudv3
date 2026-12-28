"use strict";
(()=> {
 const endpoint="/api/account/student-workspace";
 async function load(tool, fallback) {
  let local=fallback;
  try { const raw=localStorage.getItem("onedock.student."+tool); if(raw!==null)local=JSON.parse(raw); } catch {}
  try {
   const response=await fetch(endpoint+"?tool="+encodeURIComponent(tool),{credentials:"same-origin",cache:"no-store"});
   if(response.status===401)throw new Error("Sign in to sync your student workspace.");
   if(!response.ok)throw new Error("Account sync is unavailable.");
   const payload=await response.json();
   if(payload.data!==null&&payload.data!==undefined){local=payload.data;try{localStorage.setItem("onedock.student."+tool,JSON.stringify(local))}catch{}}
   else if(local!==null&&local!==undefined){await save(tool,local);}
   return {data:local,synced:true};
  } catch(error) { return {data:local,synced:false,error:error.message}; }
 }
 async function save(tool,data) {
  try { localStorage.setItem("onedock.student."+tool,JSON.stringify(data)); } catch {}
  const response=await fetch(endpoint+"?tool="+encodeURIComponent(tool),{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({data})});
  if(response.status===401)throw new Error("Sign in to sync your student workspace.");
  if(!response.ok){const payload=await response.json().catch(()=>({}));throw new Error(payload.error||"Could not sync student workspace.");}
  return true;
 }
 window.OneDockStudentStore={load,save};
})();