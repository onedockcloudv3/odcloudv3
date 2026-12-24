const root=document.querySelector("[data-news-list]");
const escapeText=value=>String(value??"");
function card(article){
 const item=document.createElement("article");item.className="news-card";
 const meta=document.createElement("div");meta.className="news-card-meta";
 const tag=document.createElement("span");tag.className="news-tag";tag.textContent="Coming soon";
 const date=document.createElement("time");date.textContent=article.published_at?new Date(article.published_at).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"}):"OneDock update";
 meta.append(tag,date);
 const title=document.createElement("h3");title.textContent=escapeText(article.title);
 const summary=document.createElement("p");summary.textContent=escapeText(article.summary);
 const body=document.createElement("p");body.className="news-card-body";body.textContent=escapeText(article.body);
 item.append(meta,title,summary,body);return item;
}
async function loadNews(){
 if(!root)return;
 try{
  const response=await fetch("/api/news",{cache:"no-store"});
  if(!response.ok)throw new Error("News is temporarily unavailable.");
  const data=await response.json();
  const feature=document.createElement("article");
  feature.className="news-card";
  const meta=document.createElement("div");meta.className="news-card-meta";
  const tag=document.createElement("span");tag.className="news-tag";tag.textContent="New · Free feature";
  const date=document.createElement("time");date.dateTime="2026-12-23";date.textContent="23 December 2026";
  meta.append(tag,date);
  const title=document.createElement("h3");title.textContent="Introducing OneDock DJ — a free DJ mixing studio";
  const summary=document.createElement("p");summary.textContent="Turn your music into a party with OneDock DJ, a new free feature in OneDock.";
  const body=document.createElement("p");body.className="news-card-body";body.textContent="Mix tracks from your OneDock Music and Drive library or load audio files from your device. Use two virtual decks, a crossfader, channel controls, quick effects, sampler buttons, hot cues and beat tools. Smart AutoMix can match BPM and blend tracks, with continuous crate mixing that loads the next song onto the free deck as the mix progresses. OneDock DJ is available at no extra cost.";
  const link=document.createElement("a");link.href="/dj";link.textContent="Open OneDock DJ →";link.style.display="inline-flex";link.style.marginTop="14px";link.style.color="var(--z-primary,#155bb0)";link.style.fontWeight="750";
  feature.append(meta,title,summary,body,link);
  root.replaceChildren(feature,...data.articles.map(card));
  if(!data.articles.length){const empty=document.createElement("p");empty.className="news-empty";empty.textContent="More OneDock announcements are coming soon.";root.append(empty);}
 }catch{root.textContent="News is temporarily unavailable. Please try again shortly.";}
}
void loadNews();
