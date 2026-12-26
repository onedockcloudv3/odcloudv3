function el(tag,text,cls){
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function btn(label,action){
  const b=el("button",label);b.type="button";b.onclick=action;return b;
}
function field(title,input){
  const label=el("label",title);
  label.append(input);
  return label;
}
function input(type="text"){
  const control=el("input");control.type=type;return control;
}
function select(options){
  const list=el("select");
  for(const [value,label] of options)list.add(new Option(label,value));
  return list;
}
const row=(...items)=>{const block=el("div",undefined,"controls");block.append(...items);return block;};
const when=value=>new Date(value).toLocaleString();
const number=value=>Number(value).toLocaleString();
const gib=value=>(Number(value)/1024**3).toLocaleString(undefined,{maximumFractionDigits:2})+" GiB";
const dateValue=control=>control.value?new Date(control.value).toISOString():null;
function card(title){
  const n=el("div",undefined,"admin-card ops-card");n.append(el("h3",title));return n;
}
function submit(label){
  const b=el("button",label);b.type="submit";return b;
}
function announcements(host,data,change){
  host.append(el("h2","Announcements"),el("p","Send to verified, active accounts. Bundle membership is checked at delivery, including trial and group access."));
  const editor=card("New announcement"),form=el("form");
  const title=input(),message=el("textarea"),link=input(),banner=input("checkbox"),mail=input("checkbox");
  const start=input("datetime-local"),end=input("datetime-local");
  const audience=select(data.audiences.map(value=>[value,({all:"All accounts","no-bundle":"No active bundle",premium500:"Premium 500",ultimate3:"Ultimate Plus",ultimate5:"Ultimate Max"})[value]||value[0].toUpperCase()+value.slice(1)]));
  title.required=message.required=true;title.maxLength=100;message.maxLength=1500;message.rows=4;link.maxLength=400;link.placeholder="/home";
  mail.disabled=!data.emailReady;
  const preview=card("Notification preview"),heading=el("strong"),body=el("p"),path=el("small");
  preview.append(heading,body,path);
  const publish=submit("Publish now");
  form.oninput=()=>{
    host.dataset.dirty="true";
    heading.textContent=title.value;body.textContent=message.value;path.textContent=link.value;
    publish.textContent=start.value?"Schedule announcement":"Publish now";
  };
  form.append(field("Title",title),field("Message",message),field("Optional internal link",link),
    row(field("Audience",audience),field("Start · local time",start),field("Expiry · local time",end)),
    row(field("Show a banner until read",banner),field(data.emailReady?"Also send email":"Email unavailable",mail)),
    el("small","Every announcement appears in the notification bell. Leave start blank for immediate delivery. Email excludes unsubscribed recipients."),preview,publish);
  form.onsubmit=event=>{
    event.preventDefault();
    const schedule=start.value?" on "+when(dateValue(start)):" now";
    change({action:"announce",title:title.value,message:message.value,link:link.value,audience:audience.value,start:dateValue(start),end:dateValue(end),banner:banner.checked,sendEmail:mail.checked},
      "Publish “"+title.value+"” to "+audience.selectedOptions[0].text+schedule+"?"+(mail.checked?" This will send email that cannot be recalled.":""));
  };
  editor.append(form);host.append(editor,el("h2","Delivery history"));
  if(!data.items.length)host.append(el("p","No announcements yet."));
  for(const item of data.items){
    const block=card(item.title);
    block.append(el("small",item.status+" · "+item.audience+" · "+when(item.starts_at)+(item.ends_at?" to "+when(item.ends_at):"")),
      el("p",item.message),el("p",item.reads+" read / "+item.recipients+" recipients"+(item.send_email?" · "+item.sent+" emails accepted · "+item.skipped+" skipped · "+item.failed+" failed":"")));
    if(!item.canceled_at&&item.status!=="Expired")block.append(btn("Withdraw",()=>change({action:"cancel-announcement",id:item.id},"Remove this notification and stop pending delivery? Email already sent or in progress cannot be recalled.")));
    host.append(block);
  }
}
function permissions(host,data,change){
  host.append(el("h2","Administrator permissions"),el("p","Owners manage roles, billing, account controls and rollback. Delegated roles can be combined. Changes apply on the next request."),
    el("p","Deployment owners · "+data.owners.join(", ")));
  function form(grant){
    const editor=card(grant?.email||"Grant access");
    const form=el("form"),email=input("email");
    email.value=grant?.email||"";email.disabled=!!grant;email.required=true;
    if(!grant)form.append(field("Verified account email",email));
    const inputs=Object.entries(data.scopes).map(([key,scope])=>{
      const box=input("checkbox");box.checked=grant?.scopes.includes(key)??false;
      form.append(field(scope.label+" · "+scope.views.join(", "),box));return [key,box];
    });
    const update=scopes=>change({action:"permissions",email:email.value,revision:grant?.revision??null,scopes},
      (scopes.length?"Assign "+scopes.map(key=>data.scopes[key].label).join(", ")+" to ":"Revoke all delegated access for ")+email.value+"?");
    const save=submit(grant?"Save roles":"Grant selected roles");
    form.oninput=()=>{host.dataset.dirty="true";save.disabled=!inputs.some(([,box])=>box.checked);};
    save.disabled=true;
    form.onsubmit=e=>{e.preventDefault();update(inputs.filter(([,box])=>box.checked).map(([key])=>key));};
    form.append(save);
    if(grant)form.append(btn("Revoke access",()=>update([])),el("small","Updated "+when(grant.updated_at)+(grant.suspended_at?" · Suspended":"")));
    editor.append(form);return editor;
  }
  host.append(form(null),el("h2","Delegated accounts"));
  for(const grant of data.grants)host.append(form(grant));
  if(!data.grants.length)host.append(el("p","No roles delegated."));
}
function download(name,rows){
  const keys=Object.keys(rows[0]);
  const quote=value=>{
    const s=String(value??"");
    return '"'+(/^[=+@\-\t\r]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
  };
  const csv=[keys,...rows.map(r=>keys.map(k=>r[k]))].map(values=>values.map(quote).join(",")).join("\r\n");
  const a=el("a");a.download="zunko-"+name+".csv";a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function report(title,name,rows){
  const block=card(title);
  if(!rows.length){block.append(el("small","No data recorded."));return block;}
  const keys=Object.keys(rows[0]);
  const wrap=el("div",undefined,"report-table"),table=el("table"),tr=table.createTHead().insertRow();
  for(const key of keys)tr.append(el("th",key.replaceAll("_"," ")));
  const body=table.createTBody();
  for(const record of rows){
    const row=body.insertRow();
    for(const key of keys){
      const value=record[key];
      row.insertCell().textContent=value==null?"—":key==="bytes"?gib(value):/^\d+$/.test(value)?number(value):value;
    }
  }
  wrap.append(table);
  block.append(btn("Download CSV",()=>download(name,rows)),wrap);
  return block;
}
let days=30,area="",page=1;
async function analytics(host,data,api,reload){
  const period=select([7,30,90].map(n=>[n,"Last "+n+" days"]));
  period.value=String(days);period.onchange=()=>{days=Number(period.value);reload();};
  const sum=key=>data.daily.reduce((total,d)=>total+Number(d[key]),0);
  const signups=sum("registered"),summary=data.summary;
  const grid=el("dl",undefined,"admin-grid");
  for(const [title,value] of [
    ["Opened an app · 5 min",number(summary.recent)],["Active accounts",number(summary.active)],["Registrations",number(signups)],
    ["Verified signups",number(sum("verified"))],["New accounts on paid plans",signups?number(summary.converted)+" · "+(100*summary.converted/signups).toFixed(1)+"%":"—"],
    ["Cancellation events",number(sum("cancellations"))],["Storage now",gib(summary.bytes)],["Page opens",number(sum("opens"))]
  ]){
    const entry=el("div");entry.append(el("dt",title),el("dd",value));grid.append(entry);
  }
  host.append(row(el("h2","Analytics and reports"),period),grid,el("p","UTC dates. Active accounts opened a signed-in application page. Page opens and errors are recorded from deployment. Storage snapshots run hourly. Paid adoption counts signups with an active paid Stripe plan."));
  const trend=card("Daily activity"),metric=select([["visitors","Active accounts"],["registered","Registrations"],["opens","Page opens"],["bytes","Storage"],["cancellations","Cancellations"]]);
  const plot=el("div",undefined,"ops-plot"),hint=el("small");
  function chart(){
    const key=metric.value,max=Math.max(1,...data.daily.map(d=>Number(d[key])));
    plot.replaceChildren(...data.daily.map(d=>{
      const bar=el("span"),value=d[key];
      bar.title=d.day+" · "+(value==null?"No sample":key==="bytes"?gib(value):number(value));
      bar.style.height=Math.max(1,100*Number(value)/max)+"%";
      bar.style.opacity=value==null?"0":Number(value)?"1":".25";
      bar.onmouseenter=()=>hint.textContent=bar.title;
      return bar;
    }));
    hint.textContent=data.daily[0].day+" – "+data.daily.at(-1).day;
  }
  metric.onchange=chart;chart();trend.append(metric,plot,hint);host.append(trend);
  const revenue=card("Stripe revenue · last 30 days");
  const check=btn("Load invoice totals",async()=>{
    check.disabled=true;
    try{
      const result=await api("subscription-revenue");
      const totals=Object.entries(result.totals).map(([currency,t])=>({currency,invoices:t.invoices,paid_minor_units:t.paidMinor}));
      revenue.replaceWith(report("Gross subscription payments · 30 days before fees and refunds"+(result.partial?" · Partial results":""),"revenue",totals));
    }catch(e){check.disabled=false;check.textContent="Retry";revenue.append(el("p",e.message));}
  });
  revenue.append(check);
  host.append(revenue,report("Applications","apps",data.apps),report("Daily activity","daily",data.daily),
    report("Current subscriptions · active and trialing","plans",data.plans),report("Usage periods starting in range · top 100","features",data.features),
    report("Failed upload requests and server errors","errors",data.errors));
}
function historyPanel(host,data,api,change,reload){
  const filter=select([["","All settings"],...data.areas.map(key=>[key,key])]);
  filter.value=area;filter.onchange=()=>{area=filter.value;page=1;reload();};
  host.append(row(el("h2","Configuration history"),filter),el("p","Versions start with the first change after deployment. Restore creates a new version. Accounts, permissions, billing transactions and sent notifications are excluded."));
  for(const item of data.items){
    const block=card(item.area+" · v"+item.id+(item.id===item.head?" · Current":""));
    block.append(el("small",item.description+" · "+when(item.saved_at)+" · "+(item.actor||"Baseline")));
    const detail=el("div");
    const compare=btn("Review version",async()=>{
      if(detail.childElementCount){detail.replaceChildren();compare.textContent="Review version";return;}
      compare.disabled=true;
      try{
        const pair=await api("version?id="+encodeURIComponent(item.id));
        const columns=el("div",undefined,"ops-compare");
        for(const key of ["selected","current"]){
          const panel=el("div");
          panel.append(el("strong",key==="selected"?"Selected · v"+pair.id:"Current · v"+pair.head),el("pre",JSON.stringify(pair[key],null,2)));
          columns.append(panel);
        }
        detail.append(columns);
        if(pair.id!==pair.head)detail.append(btn("Restore this version",()=>change({action:"restore-version",id:pair.id,head:pair.head},
          "Restore all "+pair.area+" settings from v"+pair.id+" over v"+pair.head+"? This takes effect immediately.")));
        compare.textContent="Close review";
      }catch(e){detail.append(el("p",e.message));}finally{compare.disabled=false;}
    });
    block.append(compare,detail);host.append(block);
  }
  if(!data.items.length)host.append(el("p","No versions in this view."));
  const prev=btn("Previous",()=>{page--;reload();}),next=btn("Next",()=>{page++;reload();});
  prev.disabled=page===1;next.disabled=!data.hasMore;
  host.append(row(prev,el("span","Page "+page),next));
}
export async function operations(view,api,change,reload,current){
  const query=view==="analytics"?"?days="+days:view==="history"?"?"+new URLSearchParams({area,page}):"";
  const data=await api(view+query);
  if(!current())return;
  const host=document.getElementById(view);
  host.dataset.dirty="false";host.replaceChildren();
  if(view==="announcements")announcements(host,data,change);
  if(view==="permissions")permissions(host,data,change);
  if(view==="analytics")await analytics(host,data,api,reload);
  if(view==="history")historyPanel(host,data,api,change,reload);
}
