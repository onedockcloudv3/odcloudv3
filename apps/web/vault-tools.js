export const VAULT_DOCUMENT_CATEGORIES = Object.freeze([
  Object.freeze({value:"uncategorised",label:"Uncategorised"}),
  Object.freeze({value:"personal",label:"Personal"}),
  Object.freeze({value:"identity",label:"Identity"}),
  Object.freeze({value:"finance",label:"Finance"}),
  Object.freeze({value:"legal",label:"Legal"}),
  Object.freeze({value:"work",label:"Work"}),
  Object.freeze({value:"medical",label:"Medical"}),
  Object.freeze({value:"travel",label:"Travel"}),
  Object.freeze({value:"home",label:"Home"}),
  Object.freeze({value:"other",label:"Other"}),
]);

const field = (key,label,type="text",maxLength) => Object.freeze({key,label,type,...(Number.isInteger(maxLength)?{maxLength}:{})});
const notes = field("notes","Notes","textarea");

export const VAULT_RECORD_TEMPLATES = Object.freeze({
  "bank-account": Object.freeze({label:"Bank account",description:"Store account and banking details.",fields:Object.freeze([
    field("bankName","Bank name"),field("accountHolder","Account holder"),field("accountNumber","Account number"),
    field("sortCode","Sort code"),field("iban","IBAN"),notes,
  ])}),
  "identity-document": Object.freeze({label:"Identity document",description:"Keep passport and identity document details together.",fields:Object.freeze([
    field("documentType","Document type"),field("fullName","Full name"),field("documentNumber","Document number"),
    field("issuingCountry","Issuing country"),field("issueDate","Issue date","date"),field("expiryDate","Expiry date","date"),notes,
  ])}),
  "insurance-policy": Object.freeze({label:"Insurance policy",description:"Record policy information and renewal dates.",fields:Object.freeze([
    field("provider","Provider"),field("policyNumber","Policy number"),field("insuredItem","Insured item"),
    field("startDate","Start date","date"),field("renewalDate","Renewal date","date"),field("contactDetails","Contact details"),notes,
  ])}),
  "vehicle": Object.freeze({label:"Vehicle details",description:"Keep vehicle and related policy details in one secure record.",fields:Object.freeze([
    field("registration","Registration"),field("makeModel","Make and model"),field("vin","VIN"),
    field("insurer","Insurer"),field("policyNumber","Policy number"),field("motExpiry","MOT expiry","date"),notes,
  ])}),
  "emergency-contact": Object.freeze({label:"Emergency contact",description:"Store a trusted contact's details.",fields:Object.freeze([
    field("contactName","Contact name"),field("relationship","Relationship"),field("phone","Phone"),
    field("email","Email"),notes,
  ])}),
  "wifi-network": Object.freeze({label:"Wi-Fi network",description:"Store network access details.",fields:Object.freeze([
    field("networkName","Network name"),field("password","Wi-Fi password","password"),field("routerAddress","Router address"),notes,
  ])}),
  "software-licence": Object.freeze({label:"Software licence",description:"Keep software licence and renewal details.",fields:Object.freeze([
    field("product","Product"),field("accountEmail","Account email"),field("licenceKey","Licence key"),
    field("purchaseDate","Purchase date","date"),field("expiryDate","Expiry date","date"),notes,
  ])}),
  "document-scan": Object.freeze({label:"Scanned document text",description:"Encrypted text extracted locally from a scanned image or PDF.",fields:Object.freeze([
    field("sourceDocument","Source document"),field("extractedText","Extracted text","textarea",16000),
  ])}),
});

export function vaultDocumentCategoryLabel(value) {
  return VAULT_DOCUMENT_CATEGORIES.find(item=>item.value===value)?.label ?? "Uncategorised";
}

export function generateVaultPassword(options={}, fillRandom) {
  const length=Number(options.length ?? 24);
  if(!Number.isInteger(length)||length<12||length>64)throw new RangeError("Password length must be between 12 and 64 characters.");
  const sets=[
    {enabled:options.lowercase!==false,chars:"abcdefghijkmnopqrstuvwxyz"},
    {enabled:options.uppercase!==false,chars:"ABCDEFGHJKLMNPQRSTUVWXYZ"},
    {enabled:options.numbers!==false,chars:"23456789"},
    {enabled:options.symbols!==false,chars:"!@#$%^&*()-_=+[]{}:,.?~"},
  ].filter(item=>item.enabled);
  if(!sets.length)throw new Error("Select at least one character type.");
  const random=fillRandom??(bytes=>{
    if(!globalThis.crypto?.getRandomValues)throw new Error("Secure password generation requires a secure browser context.");
    return globalThis.crypto.getRandomValues(bytes);
  });
  const index=max=>{
    const limit=256-(256%max);
    const bytes=new Uint8Array(1);
    do{random(bytes);}while(bytes[0]>=limit);
    return bytes[0]%max;
  };
  const alphabet=sets.map(item=>item.chars).join("");
  const result=sets.map(item=>item.chars[index(item.chars.length)]);
  while(result.length<length)result.push(alphabet[index(alphabet.length)]);
  for(let i=result.length-1;i>0;i--){const j=index(i+1);[result[i],result[j]]=[result[j],result[i]];}
  return result.join("");
}

export const VAULT_EXPIRY_REMINDER_DAYS = Object.freeze([0,1,7,14,30,60,90]);

function utcDay(value) {
  let year,month,day;
  if(value instanceof Date){
    if(!Number.isFinite(value.getTime()))return null;
    year=value.getFullYear();month=value.getMonth()+1;day=value.getDate();
  }else if(typeof value==="string"){
    const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if(!match)return null;
    year=Number(match[1]);month=Number(match[2]);day=Number(match[3]);
  }else return null;
  const stamp=Date.UTC(year,month-1,day);
  const parsed=new Date(stamp);
  if(parsed.getUTCFullYear()!==year||parsed.getUTCMonth()!==month-1||parsed.getUTCDate()!==day)return null;
  return Math.floor(stamp/86400000);
}

export function vaultExpiryInfo(expiryDate, remindDays=30, today=new Date()) {
  const expiry=utcDay(expiryDate),current=utcDay(today);
  if(expiry===null||current===null)return null;
  const days=expiry-current;
  if(remindDays===0)return {days,status:"none"};
  const reminder=VAULT_EXPIRY_REMINDER_DAYS.includes(remindDays)?remindDays:30;
  return {days,status:days<0?"expired":days<=reminder?"due":"upcoming"};
}
