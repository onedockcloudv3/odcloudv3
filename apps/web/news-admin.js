const $=id=>document.getElementById(id);
const api=async(path,body)=>{const r=await fetch("/api/account/admin/"+path,body===undefined?{cache:"no-store"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw new Error(data.error||"Request failed.");return data;};
const section=$("news-management"),tab=document.querySelector('[data-view="news"]');
const status=$("news-admin-status"),form=$("news-article-form"),list=$("news-admin-list");
let articles=[];
function el(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
function field(name){return form.elements.namedItem(name);}
function showNews(){document.querySelectorAll("#console > section").forEach(s=>s.hidden=s!==section);document.querySelectorAll("[data-view]").forEach(t=>t.setAttribute("aria-pressed",String(t===tab)));section.hidden=false;}
document.addEventListener("click",event=>{const target=event.target.closest("[data-view]");if(!target)return;if(target===tab){event.preventDefault();event.stopImmediatePropagation();showNews();void load();}else section.hidden=true;},true);
$("admin-refresh").addEventListener("click",event=>{if(section.hidden)return;event.preventDefault();event.stopImmediatePropagation();void load();},true);
async function load(){
 status.textContent="Loading articles…";
 try{const data=await api("news");articles=data.articles;draw();status.textContent=articles.length+" articles";}catch(e){status.textContent=e.message;}
}
function draw(){
 list.replaceChildren();
 for(const article of articles){
  const row=el("li"),info=el("div"),heading=el("strong",article.title),detail=el("small",(article.status==="published"?"Published":"Draft")+" · Updated "+new Date(article.updated_at).toLocaleString());
  info.append(heading,detail);
  const actions=el("div");actions.className="controls";
  const edit=el("button","Edit");edit.type="button";edit.onclick=()=>{field("id").value=article.id;field("title").value=article.title;field("summary").value=article.summary;field("body").value=article.body;field("status").value=article.status;form.scrollIntoView({behavior:"smooth",block:"start"});};
  const remove=el("button","Delete");remove.type="button";remove.className="danger";remove.onclick=async()=>{if(!confirm("Permanently delete “"+article.title+"”?"))return;try{await api("action",{action:"news-delete",id:article.id});status.textContent="Article deleted.";if(field("id").value===article.id)form.reset();await load();}catch(e){status.textContent=e.message;}};
  actions.append(edit,remove);row.append(info,actions);list.append(row);
 }
 if(!articles.length)list.append(el("li","No articles yet."));
}
form.addEventListener("submit",async event=>{
 event.preventDefault();const data=Object.fromEntries(new FormData(form));
 const save=form.querySelector('[type="submit"]');save.disabled=true;status.textContent="Saving…";
 try{await api("action",{action:"news-save",...data});status.textContent="Article saved.";form.reset();await load();}
 catch(e){status.textContent=e.message;}finally{save.disabled=false;}
});
$("news-new").onclick=()=>{form.reset();field("id").value="";field("status").value="draft";field("title").focus();};
async function init(){
 try{const grant=await api("capabilities");if(!grant.owner&&!grant.views.includes("news")){tab.hidden=true;return;}tab.hidden=false;}
 catch{tab.hidden=true;}
}
void init();
