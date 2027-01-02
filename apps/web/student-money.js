"use strict";
(()=>{
  const KEY="onedock.studentMoney.v1";
  const form=document.getElementById("money-form");
  const entriesEl=document.getElementById("entries");
  const statsEl=document.getElementById("stats");
  const category=document.getElementById("category");
  const budgetForm=document.getElementById("budget-form");
  const budgetInput=document.getElementById("budget-input");
  const budgetStatus=document.getElementById("budget-status");
  const cats={income:["Student finance","Wages","Family","Other"],expense:["Rent","Bills","Groceries","Transport","Study","Going out","Other"]};
  function load(){try{const v=JSON.parse(localStorage.getItem(KEY)||"{}");return {budget:Number(v.budget)||0,entries:Array.isArray(v.entries)?v.entries:[]};}catch{return {budget:0,entries:[]}}}
  function save(data){localStorage.setItem(KEY,JSON.stringify(data))}
  let data=load();
  function fillCats(){const type=form.elements.type.value;category.replaceChildren(...cats[type].map(c=>{const o=document.createElement("option");o.value=c;o.textContent=c;return o;}))}
  function money(n){return "£"+Number(n||0).toFixed(2)}
  function render(){
    const now=new Date();const ym=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0");
    const month=data.entries.filter(e=>String(e.date||"").startsWith(ym));
    const income=month.filter(e=>e.type==="income").reduce((s,e)=>s+Number(e.amount),0);
    const spent=month.filter(e=>e.type==="expense").reduce((s,e)=>s+Number(e.amount),0);
    const left=income-spent;
    const budgetLeft=data.budget?data.budget-spent:null;
    statsEl.innerHTML=[
      ["Income",money(income)],["Spent",money(spent)],["Left",money(left)],["Budget left",budgetLeft===null?"—":money(budgetLeft)]
    ].map(([l,v])=>'<article class="stat"><strong>'+v+'</strong><span>'+l+' this month</span></article>').join("");
    const rows=[...data.entries].reverse().slice(0,20);
    entriesEl.innerHTML=rows.length?rows.map(e=>'<div class="row"><div><strong>'+(e.type==="income"?"+":"−")+money(e.amount)+'</strong> <small>'+e.category+(e.note?" · "+e.note:"")+'</small></div><button type="button" data-del="'+e.id+'" aria-label="Delete">Delete</button></div>').join(""):'<p class="empty">No entries yet. Add income or an expense to get started.</p>';
    budgetInput.value=data.budget||"";
    budgetStatus.textContent=data.budget?"Budget set to "+money(data.budget)+".":"No monthly budget set.";
  }
  form.elements.type.addEventListener("change",fillCats);
  fillCats();
  form.addEventListener("submit",e=>{
    e.preventDefault();
    const amount=Number(form.elements.amount.value);
    if(!(amount>0))return;
    const now=new Date();
    data.entries.push({id:"m_"+Date.now().toString(36),type:form.elements.type.value,category:category.value,amount,note:String(form.elements.note.value||"").trim(),date:now.toISOString().slice(0,10)});
    save(data);form.reset();fillCats();render();
  });
  entriesEl.addEventListener("click",e=>{
    const btn=e.target.closest("[data-del]");if(!btn)return;
    data.entries=data.entries.filter(x=>x.id!==btn.dataset.del);save(data);render();
  });
  budgetForm.addEventListener("submit",e=>{
    e.preventDefault();data.budget=Math.max(0,Number(budgetInput.value)||0);save(data);render();
  });
  render();
})();
