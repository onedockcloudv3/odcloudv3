/* OneDock main menu: one slide-in drawer from the left on every page.
 *
 * - The server renders <aside id="od-drawer"> (see apps/api/site-drawer.ts) and a header toggle.
 * - Each page's legacy side menu (Drive views, Photos albums, Vault categories, Sign tabs...) stays in the
 *   DOM, hidden, because page scripts drive it. This controller mirrors its entries into a vertical
 *   submenu inside the drawer and forwards clicks to the original control.
 */
(()=>{
  "use strict";
  const SOURCES=[
    ".drive-dedicated-nav",
    ".music-dedicated-nav",
    "#photos-navigation",
    "[data-life-navigation]",
    ".vault-sidebar",
    ".sign-tabs"
  ];
  const SKIP="button.folder-tree-toggle,.workspace-mobile-menu-toggle,.music-mobile-menu-toggle,.folder-tree,.pagination,[data-od-skip]";

  const boot=()=>{
    const drawer=document.getElementById("od-drawer");
    const toggle=document.querySelector(".od-menu-toggle");
    const scrim=document.querySelector("[data-od-scrim]");
    if(!drawer||!toggle)return;
    const root=document.body;
    root.classList.add("od-has-drawer");
    if(drawer.dataset.workspace==="true")root.classList.add("zunko-workspace");
    const closeButton=drawer.querySelector(".od-drawer-close");
    const icon=(open)=>open
      ?'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg><span>Close</span>'
      :'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Menu</span>';

    let open=false,returnFocus=null;
    const setOpen=(value,{restoreFocus=true}={})=>{
      value=Boolean(value);
      if(value===open)return;
      open=value;
      if(open){
        returnFocus=document.activeElement instanceof HTMLElement?document.activeElement:toggle;
        drawer.inert=false;drawer.removeAttribute("aria-hidden");
        if(scrim)scrim.hidden=false;
        // Let the browser paint the closed state once so the slide-in transition runs.
        requestAnimationFrame(()=>requestAnimationFrame(()=>{if(open){root.classList.add("od-drawer-open");(drawer.querySelector("[aria-current='page']")||closeButton)?.focus({preventScroll:true});}}));
      }else{
        root.classList.remove("od-drawer-open");
        drawer.setAttribute("aria-hidden","true");drawer.inert=true;
        if(scrim)scrim.hidden=true;
        if(restoreFocus)(returnFocus&&returnFocus.isConnected?returnFocus:toggle).focus({preventScroll:true});
      }
      toggle.setAttribute("aria-expanded",String(open));
      toggle.setAttribute("aria-label",open?"Close menu":"Open menu");
      toggle.title=open?"Close menu":"Open menu";
      toggle.innerHTML=icon(open);
    };
    window.OneDockMenu={open:()=>setOpen(true),close:()=>setOpen(false),toggle:()=>setOpen(!open),get isOpen(){return open;}};

    // Close the global drawer before page-level click handlers can prevent navigation.
    // Music uses client-side routing, so waiting for an unprevented anchor click left it open.
    // Listen at document level in capture so we close even if a later handler stops propagation.
    document.addEventListener("click",event=>{
      if(!open)return;
      const target=event.target instanceof Element?event.target:null;
      if(!target)return;
      // Only care about clicks inside the drawer or on nav links that leave the page.
      const inDrawer=drawer.contains(target);
      const link=target.closest("a[href],.od-proxy");
      if(!link)return;
      if(!inDrawer && !link.closest(".od-drawer,.zunko-site-header,.od-mobile-workspace-nav"))return;
      if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      // Don't close if the link is the current page (no navigation).
      try{const dest=new URL(link.href,location.href);if(dest.pathname===location.pathname&&dest.search===location.search)return;}catch{}
      setOpen(false,{restoreFocus:false});
    },true);
    toggle.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();setOpen(!open);});
    closeButton?.addEventListener("click",event=>{event.preventDefault();setOpen(false);});
    scrim?.addEventListener("click",()=>setOpen(false));
    document.addEventListener("keydown",event=>{
      if(!open)return;
      if(event.key==="Escape"&&!document.querySelector("dialog[open]")){event.preventDefault();setOpen(false);return;}
      if(event.key==="Tab"){
        const focusable=[toggle,...drawer.querySelectorAll("a[href],button:not([disabled])")].filter(el=>el.getClientRects().length&&!el.closest("[hidden]"));
        if(!focusable.length)return;
        const first=focusable[0],last=focusable[focusable.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    });
    // Close after navigating. Links that the page handles itself (proxied controls) close the drawer too.
    drawer.addEventListener("click",event=>{
      const a=event.target.closest("a[href]");
      if(a&&!event.defaultPrevented&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)setOpen(false,{restoreFocus:false});
    });
    window.addEventListener("pageshow",event=>{if(event.persisted)setOpen(false,{restoreFocus:false});});
    window.addEventListener("resize",()=>{});

    /* ---------- vertical submenus ---------- */
    const setExpanded=(item,value)=>{
      const button=item.querySelector(":scope > .od-row > .od-expand");
      const list=item.querySelector(":scope > .od-sub");
      if(!button||!list)return;
      button.setAttribute("aria-expanded",String(value));
      list.hidden=!value;
      item.classList.toggle("is-open",value);
    };
    drawer.addEventListener("click",event=>{
      const button=event.target.closest(".od-expand");
      if(!button)return;
      event.preventDefault();
      const item=button.closest(".od-item");
      setExpanded(item,button.getAttribute("aria-expanded")!=="true");
    });

    /* ---------- mirror each page's own side menu ---------- */
    const section=drawer.querySelector("[data-od-page-section]");
    let subList=null,subSignature="";
    const items=[...drawer.querySelectorAll(".od-item[data-od-app]")];
    // Decorate the server-rendered drawer independently of the legacy navigation rail.
    const drawerIconPaths={
      Home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
      Drive:'<path d="M3 17V7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
      'Office Suite':'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/>',
      Sign:'<path d="m4 20 4-.8L19 8a2.8 2.8 0 0 0-4-4L4 15zM13.5 5.5l5 5"/>',
      'Backup & Sync':'<path d="M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 7M4 12l2 7a8 8 0 0 0 13-3"/>',
      Photos:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
      Connect:'<circle cx="8" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><path d="M2 20a6 6 0 0 1 12 0M12 20a5 5 0 0 1 10 0"/>',
      Music:'<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/>',
      Videos:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
      'DJ Studio':'<path d="M4 14v-4a8 8 0 0 1 16 0v4"/><rect x="3" y="13" width="4" height="7" rx="2"/><rect x="17" y="13" width="4" height="7" rx="2"/>',
      Life:'<path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11z"/>',
      Tools:'<path d="M14 6a5 5 0 0 0-6 6L3 17l4 4 5-5a5 5 0 0 0 6-6l-3 3-4-4z"/>',
      Convert:'<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
      Transfer:'<path d="M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4"/>',
      Radio:'<path d="M3 10h18v10H3zM3 10l15-7"/><circle cx="8" cy="15" r="2"/>',
      Vault:'<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
      Store:'<path d="M3 9h18l-1.5 12h-15L3 9Z"/><path d="M7 9V6a5 5 0 0 1 10 0v3M8 13v.01M16 13v.01"/>' ,
      'Add-ons':'<path d="M12 2v20M2 12h20"/><circle cx="12" cy="12" r="9"/>',
      Business:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
      Family:'<circle cx="9" cy="7" r="3"/><circle cx="17" cy="8" r="2.5"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M17 14a5 5 0 0 1 5 5v2"/>',
      Download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
      Activity:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
      CircleHelp:'<circle cx="12" cy="12" r="10"/><path d="M9.5 9a2.5 2.5 0 1 1 4.4 1.6c-1.2 1.1-1.9 1.4-1.9 3M12 17h.01"/>'
    };
    drawer.querySelectorAll('.od-link[data-nav-icon]').forEach(link=>{
      if(link.querySelector('.od-nav-icon'))return;
      const key=link.dataset.navIcon;
      const path=drawerIconPaths[key]||'<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 12h8M12 8v8"/>';
      const raw=link.textContent.trim();
      const parts=raw.split(" · ");
      const label=parts.shift()||raw;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('class','od-nav-icon');svg.setAttribute('viewBox','0 0 24 24');
      svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');
      svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');svg.innerHTML=path;
      const text=document.createElement('span');text.className='od-link-text';text.textContent=label;
      link.replaceChildren(svg,text);
      if(parts.length){const badge=document.createElement('span');badge.className='od-link-badge';badge.textContent=parts.join(' · ');link.append(badge);}
    });
    const currentItem=()=>
      items.find(item=>item.querySelector(":scope > .od-row > .od-link[aria-current='page']"))||
      items.find(item=>item.querySelector(".od-sub .od-link[aria-current='page']"))||null;

    const labelOf=el=>(el.getAttribute("aria-label")&&el.matches("[data-life-link]")?el.getAttribute("aria-label"):el.textContent).replace(/\s+/g," ").trim();
    const collect=()=>{
      const out=[];
      for(const selector of SOURCES){
        for(const source of document.querySelectorAll(selector)){
          // Music and Radio have their own dedicated navigation. Do not mirror Drive's
          // generic file menu into the Music drawer or mix the two navigation trees.
          if((location.pathname==="/music"||location.pathname==="/radio")&&source.matches(".drive-dedicated-nav"))continue;
          // The Radio page's side menu only repeats the main menu.
          if(source.closest(".radio-app-shell"))continue;
          const walk=node=>{
            for(const el of node.children){
              if(el.matches(SKIP))continue;
              if(el.matches(".secondary-nav-label,.life-sidebar-heading")){
                const text=labelOf(el);if(text)out.push({kind:"label",text});continue;
              }
              if(el.matches("a[href],button")){
                const text=labelOf(el);
                if(!text)continue;
                out.push({kind:"action",el,text,
                  href:el.matches("a[href]")?el.getAttribute("href"):"",
                  hidden:el.hidden||Boolean(el.closest("[hidden]")&&!source.contains(el.closest("[hidden]"))),
                  current:el.getAttribute("aria-current")==="page"||el.getAttribute("aria-pressed")==="true"||el.classList.contains("active")||el.classList.contains("is-active")});
                continue;
              }
              walk(el);
            }
          };
          walk(source);
        }
      }
      return out;
    };

    const staticHrefs=()=>new Set([...drawer.querySelectorAll(".od-link:not(.od-proxy)")].map(a=>a.getAttribute("href")));

    const render=()=>{
      const entries=collect();
      const known=staticHrefs();
      // Drop entries the main menu already lists (e.g. Life pages, the Drive / Music / Photos app links).
      const fresh=entries.filter(e=>e.kind==="label"||e.hidden||!e.href||!known.has(e.href));
      const visible=fresh.filter(e=>e.kind==="label"||!e.hidden);
      // Remove labels that no longer head any visible action.
      const cleaned=visible.filter((e,i)=>e.kind!=="label"||visible.slice(i+1).find(next=>next.kind==="action"||next.kind==="label")?.kind==="action");
      const signature=cleaned.map(e=>e.kind+"|"+e.text+"|"+(e.href||"")+"|"+(e.current?1:0)).join("\n");
      if(signature===subSignature)return;
      subSignature=signature;
      subList?.closest(".od-page-sub-host")?.remove();
      section.hidden=true;section.replaceChildren();subList=null;
      if(!cleaned.some(e=>e.kind==="action"))return;

      const list=document.createElement("ul");
      list.className="od-sub od-page-sub";
      list.setAttribute("aria-label","On this page");
      for(const entry of cleaned){
        const li=document.createElement("li");
        if(entry.kind==="label"){li.className="od-sub-label";li.textContent=entry.text;list.append(li);continue;}
        const proxy=document.createElement(entry.href?"a":"button");
        proxy.className="od-link od-proxy";
        if(entry.href)proxy.href=entry.href;else proxy.type="button";
        proxy.textContent=entry.text.replace(/^[^\p{L}\p{N}]+/u,"")||entry.text;
        if(entry.current)proxy.setAttribute("aria-current","page");
        proxy.addEventListener("click",event=>{
          // Let the page's own script handle the action (folder views, photo filters, vault categories...).
          event.preventDefault();
          entry.el.click();
          setOpen(false,{restoreFocus:false});
        });
        li.append(proxy);list.append(li);
      }
      subList=list;
      const host=currentItem();
      if(host){
        let existing=host.querySelector(":scope > .od-sub");
        if(existing&&existing.hasAttribute("data-od-static")){
          // Static children (Office, Life...): put the page's own tools in a second list below them.
          const wrapper=document.createElement("div");wrapper.className="od-page-sub-host";wrapper.append(list);existing.after(wrapper);
        }else{
          const wrapper=document.createElement("div");wrapper.className="od-page-sub-host";wrapper.append(list);
          host.classList.add("od-has-sub","is-open");
          let button=host.querySelector(":scope > .od-row > .od-expand");
          if(!button){
            button=document.createElement("button");button.type="button";button.className="od-expand";
            button.setAttribute("aria-expanded","true");button.setAttribute("aria-label","Page menu");
            button.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
            host.querySelector(":scope > .od-row").append(button);
            button.addEventListener("click",()=>{const hidden=wrapper.hidden=!wrapper.hidden;button.setAttribute("aria-expanded",String(!hidden));host.classList.toggle("is-open",!hidden);});
          }
          host.append(wrapper);
        }
      }else{
        const title=document.createElement("div");title.className="od-section-title";title.textContent="On this page";
        const wrapper=document.createElement("div");wrapper.className="od-page-sub-host";wrapper.append(list);
        section.append(title,wrapper);section.hidden=false;
      }
    };

    let timer=0;
    const schedule=()=>{clearTimeout(timer);timer=setTimeout(render,60);};
    render();
    const observer=new MutationObserver(schedule);
    const watch=()=>{
      for(const selector of SOURCES)for(const source of document.querySelectorAll(selector))
        observer.observe(source,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","aria-current","aria-pressed","class","href"],characterData:true});
    };
    watch();
    // Sections that unlock later (e.g. the Vault) toggle `hidden` on an ancestor of the menu.
    new MutationObserver(schedule).observe(document.body,{subtree:true,attributes:true,attributeFilter:["hidden"]});
    // Page scripts sometimes build their menu after load.
    window.addEventListener("load",()=>{render();watch();},{once:true});
    setTimeout(()=>{render();watch();},1200);
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else boot();
})();
