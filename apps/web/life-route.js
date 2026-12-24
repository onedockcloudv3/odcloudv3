/* Life route isolation; Estate mounts its own private workspace before the route is shown. */
(()=>{
 const routeByPath={"/life":"overview","/life/calendar":"calendar","/life/information":"personal-information","/life/documents":"life-documents","/life/household":"household","/life/contacts":"contacts","/life/emergency":"emergency","/life/bills":"bills","/life/renewals":"renewals","/life/dates":"important-dates","/life/reminders":"reminders","/life/tasks":"tasks","/life/estate":"estate"};
 const path=location.pathname.replace(/\/+$/,"")||"/life";
 const boot=()=>{
  const route=routeByPath[path]||"overview";
  document.documentElement.dataset.lifeRoute=route;
  document.querySelectorAll(".life-content>.life-section").forEach(section=>{const active=section.id===route;section.hidden=!active;section.setAttribute("aria-hidden",String(!active));});
  document.querySelectorAll("[data-life-link]").forEach(link=>{const active=link.dataset.lifeLink===route;if(active){link.setAttribute("aria-current","page");link.classList.add("is-active");}else{link.removeAttribute("aria-current");link.classList.remove("is-active");}});
 };
 if(path==="/life/estate"){
  const script=document.createElement("script");script.type="module";script.src="/life-estate.js";script.onload=boot;script.onerror=()=>{boot();};document.head.append(script);
 }else boot();
})();