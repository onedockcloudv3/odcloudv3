(()=>{"use strict";
const KEY="onedock-display-currency";
const symbols={USD:"$",GBP:"£",EUR:"€"};
const names={USD:"US Dollar",GBP:"British Pound",EUR:"Euro"};
let selected="USD",rates={USD:1},ready=false;
const moneyPattern=/([$£€])\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/g;
const sourceCode={"$":"USD","£":"GBP","€":"EUR"};
const format=(value,currency)=>new Intl.NumberFormat(undefined,{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
function convertText(original){
 return original.replace(moneyPattern,(whole,symbol,raw)=>{
  const from=sourceCode[symbol],amount=Number(raw.replace(/,/g,""));
  if(!Number.isFinite(amount)||from===selected)return whole;
  if(!ready)return whole;
  const usd=from==="USD"?amount:amount/rates[from];
  const result=usd*rates[selected];
  return format(result,selected);
 });
}
function convertNode(node){
 if(node.nodeType!==Node.TEXT_NODE||!node.parentElement)return;
 const parent=node.parentElement;
 if(parent.closest("script,style,textarea,input,select,option,[contenteditable=true],[data-currency-skip]"))return;
 if(!node.nodeValue||!moneyPattern.test(node.nodeValue)){moneyPattern.lastIndex=0;return;}
 moneyPattern.lastIndex=0;
 if(!node.__odCurrencyOriginal)Object.defineProperty(node,"__odCurrencyOriginal",{value:node.nodeValue,writable:true,configurable:true});
 const next=convertText(node.__odCurrencyOriginal);
 if(node.nodeValue!==next)node.nodeValue=next;
}
function apply(root=document.body){
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
 nodes.forEach(convertNode);
 document.querySelectorAll("[data-od-currency]").forEach(select=>{if(select.value!==selected)select.value=selected;});
 document.documentElement.dataset.currency=selected;
}
function update(value){
 if(!symbols[value])return;
 selected=value;
 try{localStorage.setItem(KEY,value);}catch{}
 apply();
 document.dispatchEvent(new CustomEvent("onedock:currency-change",{detail:{currency:selected,rates:{...rates}}}));
}
async function loadRates(){
 try{
  const response=await fetch("/api/currency-rates",{cache:"no-store"});
  if(!response.ok)throw Error("Exchange rates unavailable");
  const data=await response.json();
  if(!data?.rates?.GBP||!data?.rates?.EUR)throw Error("Incomplete exchange rates");
  rates={USD:1,GBP:Number(data.rates.GBP),EUR:Number(data.rates.EUR)};
  ready=true;apply();
 }catch(error){
  document.querySelectorAll("[data-currency-status]").forEach(el=>{el.textContent="Live conversion unavailable; prices remain in their listed currency.";});
 }
}
function mount(){
 try{const saved=localStorage.getItem(KEY);if(symbols[saved])selected=saved;}catch{}
 document.addEventListener("change",event=>{
  const select=event.target;
  if(select instanceof HTMLSelectElement&&select.matches("[data-od-currency]"))update(select.value);
 });
 window.addEventListener("storage",event=>{
  if(event.key!==KEY||!symbols[event.newValue])return;
  selected=event.newValue;
  apply();
  document.dispatchEvent(new CustomEvent("onedock:currency-change",{detail:{currency:selected,rates:{...rates}}}));
 });
 apply();void loadRates();
 const observer=new MutationObserver(records=>{
  for(const record of records){
   if(record.type==="characterData")convertNode(record.target);
   for(const node of record.addedNodes||[])if(node.nodeType===Node.TEXT_NODE)convertNode(node);else if(node.nodeType===Node.ELEMENT_NODE)apply(node);
  }
 });
 observer.observe(document.body,{subtree:true,childList:true,characterData:true});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();