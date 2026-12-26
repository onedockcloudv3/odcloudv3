import {createHash,randomBytes} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {openSecret,sealSecret} from "./account-crypto.ts";

type IntegrationOptions={pool:Pool;origin:string;key:Buffer};
const clean=(v:unknown,max=200)=>typeof v==="string"?v.trim().slice(0,max):"";
const configured=(name:string)=>Boolean(process.env[name]?.trim());

export function integrationStatus(){
 return {
  email:{configured:configured("RESEND_API_KEY")&&configured("ACCOUNT_EMAIL_FROM"),provider:"Resend"},
  dvla:{configured:configured("DVLA_API_KEY"),provider:"DVLA Vehicle Enquiry API"},
  banking:{configured:configured("TRUELAYER_CLIENT_ID")&&configured("TRUELAYER_CLIENT_SECRET"),provider:"TrueLayer"},
  reports:{scheduler:"daily at 08:00 UTC",emailRequiresResend:true},automation:{scheduler:"every minute",emailRequiresResend:true}
 };
}
function encrypt(value:unknown,key:Buffer,owner:string){return sealSecret(Buffer.from(JSON.stringify(value)),key,owner);}
function decrypt(value:string,key:Buffer,owner:string){return JSON.parse(openSecret(value,key,owner).toString("utf8")) as Record<string,unknown>;}
async function readBody(req:import("node:http").IncomingMessage){
 const chunks:Buffer[]=[];let size=0;
 for await(const part of req){size+=part.length;if(size>16384)throw Object.assign(new Error("Request too large."),{status:413});chunks.push(Buffer.from(part));}
 try{const v=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(v&&typeof v==="object"&&!Array.isArray(v))return v as Record<string,unknown>;}catch{}
 throw Object.assign(new Error("Invalid JSON body."),{status:400});
}
function json(res:import("node:http").ServerResponse,status:number,value:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","private, no-store");res.end(JSON.stringify(value));}

export async function handleLifeIntegration(req:import("node:http").IncomingMessage,res:import("node:http").ServerResponse,action:string,owner:string,options:IntegrationOptions){
 try{
  if(action==="integrations/status"&&req.method==="GET"){json(res,200,{integrations:integrationStatus()});return;}
  if(action==="integrations/settings"&&req.method==="GET"){
   const {rows:[row]}=await options.pool.query<{encrypted_data:string|null}>("SELECT encrypted_data FROM life_integration_settings WHERE owner_id=$1",[owner]);
   const data=row?.encrypted_data?decrypt(row.encrypted_data,options.key,owner):{};
   json(res,200,{settings:{emailReminders:data.emailReminders===true,browserReminders:data.browserReminders===true,notifyBills:data.notifyBills!==false,notifyRenewals:data.notifyRenewals!==false,notifyTasks:data.notifyTasks!==false,notifyDates:data.notifyDates!==false,reminderLeadDays:[0,1,3,7,14,30].includes(Number(data.reminderLeadDays))?Number(data.reminderLeadDays):1,quietHoursStart:typeof data.quietHoursStart==="string"?data.quietHoursStart:"22:00",quietHoursEnd:typeof data.quietHoursEnd==="string"?data.quietHoursEnd:"07:00",emailReports:data.emailReports===true,reportFrequency:data.reportFrequency==="weekly"?"weekly":"monthly",reportTime:"08:00",bankSyncEnabled:data.bankSyncEnabled===true}});return;
  }
  if(action==="integrations/settings"&&req.method==="PUT"){
   if(req.headers.origin!==options.origin){json(res,403,{error:"Same-origin request required."});return;}
   const b=await readBody(req),lead=Number(b.reminderLeadDays??1),validTime=(v:unknown)=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v),value={emailReminders:b.emailReminders===true,browserReminders:b.browserReminders===true,notifyBills:b.notifyBills!==false,notifyRenewals:b.notifyRenewals!==false,notifyTasks:b.notifyTasks!==false,notifyDates:b.notifyDates!==false,reminderLeadDays:[0,1,3,7,14,30].includes(lead)?lead:1,quietHoursStart:validTime(b.quietHoursStart)?b.quietHoursStart:"22:00",quietHoursEnd:validTime(b.quietHoursEnd)?b.quietHoursEnd:"07:00",emailReports:b.emailReports===true,reportFrequency:b.reportFrequency==="weekly"?"weekly":"monthly",bankSyncEnabled:b.bankSyncEnabled===true};
   await options.pool.query("INSERT INTO life_integration_settings(owner_id,encrypted_data) VALUES($1,$2) ON CONFLICT(owner_id) DO UPDATE SET encrypted_data=EXCLUDED.encrypted_data,updated_at=now()",[owner,encrypt(value,options.key,owner)]);
   json(res,200,{saved:true,settings:value,providers:integrationStatus()});return;
  }
  if(action==="integrations/vehicle-check"&&req.method==="POST"){
   if(req.headers.origin!==options.origin){json(res,403,{error:"Same-origin request required."});return;}
   const registration=clean((await readBody(req)).registration,12).replace(/\s+/g,"").toUpperCase();
   if(!/^[A-Z0-9]{2,8}$/.test(registration)){json(res,400,{error:"Enter a valid UK vehicle registration."});return;}
   const apiKey=process.env.DVLA_API_KEY?.trim();
   if(!apiKey){json(res,503,{error:"DVLA lookup is not configured yet. Add DVLA_API_KEY to enable live MOT and tax checks.",code:"credentials_required"});return;}
   const response=await fetch("https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles",{method:"POST",headers:{"x-api-key":apiKey,"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({registrationNumber:registration}),signal:AbortSignal.timeout(10000)});
   const body=await response.json().catch(()=>null);
   if(!response.ok){json(res,response.status===404?404:502,{error:response.status===404?"Vehicle not found.":"DVLA lookup failed.",providerStatus:response.status});return;}
   json(res,200,{vehicle:body,checkedAt:new Date().toISOString(),source:"DVLA"});return;
  }
  if(action==="integrations/bank/connect"&&req.method==="POST"){
   if(req.headers.origin!==options.origin){json(res,403,{error:"Same-origin request required."});return;}
   const id=process.env.TRUELAYER_CLIENT_ID?.trim(),secret=process.env.TRUELAYER_CLIENT_SECRET?.trim();
   if(!id||!secret){json(res,503,{error:"TrueLayer is not configured yet. Add TRUELAYER_CLIENT_ID and TRUELAYER_CLIENT_SECRET to enable bank connections.",code:"credentials_required"});return;}
   const state=randomBytes(32).toString("hex"),redirect=process.env.TRUELAYER_REDIRECT_URI?.trim()||options.origin+"/api/life/integrations/bank/callback";
   await options.pool.query("INSERT INTO life_bank_connections(owner_id,state_hash,status,updated_at) VALUES($1,$2,'pending',now()) ON CONFLICT(owner_id) DO UPDATE SET state_hash=EXCLUDED.state_hash,status='pending',updated_at=now()",[owner,createHash("sha256").update(state).digest("hex")]);
   const params=new URLSearchParams({response_type:"code",client_id:id,redirect_uri:redirect,scope:"info accounts balance transactions offline_access",state,providers:"uk-ob-all uk-oauth-all"});
   json(res,200,{url:"https://auth.truelayer.com/?"+params.toString()});return;
  }
  if(action==="integrations/bank/status"&&req.method==="GET"){
   const {rows:[row]}=await options.pool.query<{status:string|null;updated_at:Date|null}>("SELECT status,updated_at FROM life_bank_connections WHERE owner_id=$1",[owner]);
   json(res,200,{connected:row?.status==="connected",status:row?.status??"not_connected",updatedAt:row?.updated_at??null,provider:"TrueLayer"});return;
  }
  if(action==="integrations/bank/callback"&&req.method==="GET"){
   const url=new URL(req.url??"/",options.origin),code=url.searchParams.get("code")??"",state=url.searchParams.get("state")??"";
   const {rows:[row]}=await options.pool.query<{state_hash:string}>("SELECT state_hash FROM life_bank_connections WHERE owner_id=$1 AND status='pending'",[owner]);
   if(!row||!code||createHash("sha256").update(state).digest("hex")!==row.state_hash){json(res,400,{error:"Invalid or expired bank authorisation state."});return;}
   const redirect=process.env.TRUELAYER_REDIRECT_URI?.trim()||options.origin+"/api/life/integrations/bank/callback";
   const token=await fetch("https://auth.truelayer.com/connect/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",client_id:process.env.TRUELAYER_CLIENT_ID!,client_secret:process.env.TRUELAYER_CLIENT_SECRET!,redirect_uri:redirect,code}),signal:AbortSignal.timeout(12000)});
   const payload=await token.json().catch(()=>null);
   if(!token.ok||typeof payload?.access_token!=="string"){json(res,502,{error:"TrueLayer token exchange failed."});return;}
   await options.pool.query("UPDATE life_bank_connections SET encrypted_tokens=$2,status='connected',state_hash=NULL,updated_at=now() WHERE owner_id=$1",[owner,encrypt({accessToken:payload.access_token,refreshToken:payload.refresh_token??"",expiresAt:Date.now()+Number(payload.expires_in??3600)*1000},options.key,owner)]);
   json(res,200,{connected:true,message:"Bank connected. Transaction sync can now be enabled."});return;
  }
  if(action==="integrations/bank/sync"&&req.method==="POST"){
   const {rows:[row]}=await options.pool.query<{encrypted_tokens:string}>("SELECT encrypted_tokens FROM life_bank_connections WHERE owner_id=$1 AND status='connected'",[owner]);
   if(!row){json(res,409,{error:"Connect a bank account first."});return;}
   const tokens=decrypt(row.encrypted_tokens,options.key,owner),access=clean(tokens.accessToken,4096);
   const response=await fetch("https://api.truelayer.com/data/v1/accounts",{headers:{Authorization:"Bearer "+access},signal:AbortSignal.timeout(10000)});
   if(!response.ok){json(res,502,{error:"TrueLayer account retrieval failed. Reconnect the bank if authorisation has expired."});return;}
   const accounts=await response.json() as {results?:Array<{account_id:string}>};
   let imported=0;
   for(const account of accounts.results??[]){
    const tx=await fetch("https://api.truelayer.com/data/v1/accounts/"+encodeURIComponent(account.account_id)+"/transactions?from="+encodeURIComponent(new Date(Date.now()-90*86400000).toISOString().slice(0,10)),{headers:{Authorization:"Bearer "+access},signal:AbortSignal.timeout(10000)});
    if(!tx.ok)continue;
    const payload=await tx.json() as {results?:Array<Record<string,unknown>>};
    for(const item of payload.results??[]){
     const id=clean(item.transaction_id,160);if(!id)continue;
     await options.pool.query("INSERT INTO life_bank_transactions(owner_id,provider_transaction_id,encrypted_data) VALUES($1,$2,$3) ON CONFLICT(owner_id,provider_transaction_id) DO NOTHING",[owner,id,encrypt(item,options.key,owner)]);
     imported++;
    }
   }
   json(res,200,{synced:true,transactionsSeen:imported,periodDays:90});return;
  }
  if(action==="integrations/bank/transactions"&&req.method==="GET"){
   const {rows}=await options.pool.query<{id:string;encrypted_data:string;created_at:Date}>("SELECT id,encrypted_data,created_at FROM life_bank_transactions WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 500",[owner]);
   json(res,200,{transactions:rows.map(row=>({id:row.id,...decrypt(row.encrypted_data,options.key,owner)}))});return;
  }
  json(res,404,{error:"Life integration endpoint not found."});
 }catch(error){const status=typeof error==="object"&&error!==null&&"status" in error&&typeof error.status==="number"?error.status:500;if(status>=500)console.error("Life integration request failed",error);json(res,status,{error:status>=500?"Integration request failed.":error instanceof Error?error.message:"Request failed."});}
}

export function startLifeReportJobs(pool:Pool,key:Buffer){
 let running=false;
 const run=async()=>{
  if(running||!process.env.RESEND_API_KEY?.trim()||!process.env.ACCOUNT_EMAIL_FROM?.trim())return;
  const now=new Date();if(now.getUTCHours()!==8)return;
  running=true;
  try{
   const {rows}=await pool.query<{owner_id:string;email:string;encrypted_data:string;last_report_at:Date|null}>(
    "SELECT s.owner_id,u.email,s.encrypted_data,s.last_report_at FROM life_integration_settings s JOIN users u ON u.id=s.owner_id WHERE s.last_report_at IS NULL OR s.last_report_at < date_trunc('day',now())"
   );
   for(const row of rows){
    try{
     const prefs=decrypt(row.encrypted_data,key,row.owner_id);
     const weekly=prefs.reportFrequency==="weekly",day=now.getUTCDay(),date=now.getUTCDate();
     if(prefs.emailReports!==true)continue;
     if(weekly&&day!==1)continue;if(!weekly&&date!==1)continue;
     const [{rows:[counts]}]=await Promise.all([pool.query(
      "SELECT (SELECT count(*)::int FROM life_premium_records WHERE owner_id=$1 AND feature='vehicles') AS vehicles,(SELECT count(*)::int FROM life_premium_records WHERE owner_id=$1 AND feature='finance') AS finance,(SELECT count(*)::int FROM life_tasks WHERE owner_id=$1) AS tasks,(SELECT count(*)::int FROM life_bills WHERE owner_id=$1) AS bills,(SELECT count(*)::int FROM life_renewals WHERE owner_id=$1) AS renewals",
      [row.owner_id])]);
     const subject="Your OneDock Life "+(weekly?"weekly":"monthly")+" report";
     const textBody="Your OneDock Life summary\\n\\nVehicles: "+counts.vehicles+"\\nFinance records: "+counts.finance+"\\nTasks: "+counts.tasks+"\\nBills: "+counts.bills+"\\nRenewals: "+counts.renewals+"\\n\\nOpen your Life dashboard: "+process.env.APP_URL+"/life";
     const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY.trim(),"Content-Type":"application/json"},body:JSON.stringify({from:process.env.ACCOUNT_EMAIL_FROM.trim(),to:[row.email],subject,text:textBody}),signal:AbortSignal.timeout(10000)});
     if(!response.ok)continue;
     await response.body?.cancel().catch(()=>{});
     await pool.query("UPDATE life_integration_settings SET last_report_at=now(),updated_at=now() WHERE owner_id=$1",[row.owner_id]);
    }catch(error){console.error("OneDock Life report delivery failed.",error);}
   }
  }catch(error){console.error("OneDock Life report job failed.",error);}
  finally{running=false;}
 };
 void run();setInterval(run,30*60*1000).unref();
}


export function startLifeReminderJobs(pool:Pool,key:Buffer){
 let running=false;
 const run=async()=>{
  if(running||!process.env.RESEND_API_KEY?.trim()||!process.env.ACCOUNT_EMAIL_FROM?.trim())return;
  const now=new Date();if(now.getUTCHours()!==8)return;
  running=true;
  try{
   const {rows}=await pool.query<{owner_id:string;email:string;encrypted_data:string;last_reminder_at:Date|null}>(
    "SELECT s.owner_id,u.email,s.encrypted_data,s.last_reminder_at FROM life_integration_settings s JOIN users u ON u.id=s.owner_id WHERE s.encrypted_data IS NOT NULL AND (s.last_reminder_at IS NULL OR s.last_reminder_at < date_trunc('day',now()))"
   );
   for(const row of rows){
    try{
     const prefs=decrypt(row.encrypted_data,key,row.owner_id);
     if(prefs.emailReminders!==true)continue;
     const lead=Math.max(0,Math.min(30,Number(prefs.reminderLeadDays??1)));
     const today=new Date();today.setUTCHours(0,0,0,0);
     const items:Array<{title:string;kind:string;date:string;detail:string;extra:string}>=[];
     const allowed=(key:string)=>prefs[key]!==false;
     const nextOccurrence=(value:string,frequency:string)=>{if(!value)return "";let date=new Date(value+"T00:00:00.000Z"),guard=0;while(date<today&&guard++<600){if(frequency==="daily")date.setUTCDate(date.getUTCDate()+1);else if(frequency==="weekly")date.setUTCDate(date.getUTCDate()+7);else if(frequency==="fortnightly")date.setUTCDate(date.getUTCDate()+14);else if(frequency==="monthly")date.setUTCMonth(date.getUTCMonth()+1);else if(frequency==="quarterly")date.setUTCMonth(date.getUTCMonth()+3);else if(frequency==="annually"||frequency==="yearly")date.setUTCFullYear(date.getUTCFullYear()+1);else break;}return date.toISOString().slice(0,10);};
     const add=(kind:string,title:string,dateValue:string,detail:string)=>{
      if(!dateValue)return;
      const date=new Date(dateValue+"T00:00:00.000Z");if(Number.isNaN(date.getTime()))return;
      const days=Math.floor((date.getTime()-today.getTime())/86400000);
      if(days<=lead&&days>=-7)items.push({kind,title,date:dateValue,detail:days<0?"Overdue by "+Math.abs(days)+" day(s)":days===0?"Due today":"Due in "+days+" day(s)",extra:detail}); 
     };
     if(allowed("notifyTasks")){
      const {rows:records}=await pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_tasks WHERE owner_id=$1",[row.owner_id]);
      for(const record of records){const v=decrypt(record.encrypted_data,key,row.owner_id);if(v.status!=="done"){const frequency=clean(v.recurrence,20);const due=frequency&&frequency!=="none"?nextOccurrence(clean(v.dueDate,10),frequency):clean(v.dueDate,10);add("Task",clean(v.title,160),due,"");}}
     }
     if(allowed("notifyBills")){
      const {rows:records}=await pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_bills WHERE owner_id=$1",[row.owner_id]);
      for(const record of records){const v=decrypt(record.encrypted_data,key,row.owner_id);if(v.status!=="paid"){const frequency=clean(v.frequency,20);const due=["weekly","fortnightly","monthly","quarterly","annually"].includes(frequency)?nextOccurrence(clean(v.dueDate,10),frequency):clean(v.dueDate,10);add("Bill",clean(v.billName,120),due,[clean(v.payee,120),clean(v.amount,24),clean(v.currency,3)].filter(Boolean).join(" · "));}}
     }
     if(allowed("notifyRenewals")){
      const {rows:records}=await pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_renewals WHERE owner_id=$1",[row.owner_id]);
      for(const record of records){const v=decrypt(record.encrypted_data,key,row.owner_id);if(v.expiryDate){const expiry=new Date(v.expiryDate+"T00:00:00.000Z");expiry.setUTCDate(expiry.getUTCDate()-Math.max(0,Number(v.reminderDays??30)));add("Renewal",clean(v.name,120),expiry.toISOString().slice(0,10),"Expiry: "+v.expiryDate);}}
     }
     if(allowed("notifyDates")){
      const {rows:records}=await pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_important_dates WHERE owner_id=$1",[row.owner_id]);
      for(const record of records){const v=decrypt(record.encrypted_data,key,row.owner_id),frequency=clean(v.recurrence,20),date=frequency&&frequency!=="none"?nextOccurrence(clean(v.date,10),frequency):clean(v.date,10);add(v.type==="appointment"?"Appointment":"Important date",clean(v.title,120),date,"");}
     }
     if(!items.length)continue;
     items.sort((a,b)=>a.date.localeCompare(b.date));
     const lines=items.slice(0,40).map(item=>item.kind+": "+item.title+" — "+item.detail+" ("+item.date+")"+(item.extra?" · "+item.extra:""));
     const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY.trim(),"Content-Type":"application/json"},body:JSON.stringify({from:process.env.ACCOUNT_EMAIL_FROM.trim(),to:[row.email],subject:"Your OneDock Life reminders",text:"Here are your upcoming Life reminders.\n\n"+lines.join("\n")+"\n\nReview your reminders: "+(process.env.APP_URL||"https://onedock.cloud")+"/life/reminders\\n\\nManage notification preferences: "+(process.env.APP_URL||"https://onedock.cloud")+"/life/reminders"}),signal:AbortSignal.timeout(10000)});
     if(!response.ok){console.error("OneDock Life reminder email failed",response.status);continue;}
     await response.body?.cancel().catch(()=>{});
     await pool.query("UPDATE life_integration_settings SET last_reminder_at=now(),updated_at=now() WHERE owner_id=$1",[row.owner_id]);
    }catch(error){console.error("OneDock Life reminder delivery failed.",error);}
   }
  }catch(error){console.error("OneDock Life reminder job failed.",error);}
  finally{running=false;}
 };
 void run();setInterval(run,30*60*1000).unref();
}

export function startLifeAutomationJobs(pool:Pool,key:Buffer){
 let running=false;
 const run=async()=>{
  if(running||!process.env.RESEND_API_KEY?.trim()||!process.env.ACCOUNT_EMAIL_FROM?.trim())return;
  running=true;
  let client:PoolClient|undefined;
  try{
   client=await pool.connect();
   const lock=await client.query<{locked:boolean}>("SELECT pg_try_advisory_lock(hashtext('onedock-life-premium-automation')) AS locked");
   if(!lock.rows[0]?.locked)return;
   const now=new Date(),today=now.toISOString().slice(0,10);
   const {rows}=await client.query<{owner_id:string;id:string;email:string;encrypted_data:string}>(
    "SELECT p.owner_id,p.id,u.email,p.encrypted_data FROM life_premium_records p JOIN users u ON u.id=p.owner_id WHERE p.feature='automation' AND u.suspended_at IS NULL ORDER BY p.updated_at LIMIT 500"
   );
   for(const row of rows){
    try{
     const item=decrypt(row.encrypted_data,key,row.owner_id);
     if(item.enabled!=="yes"||!item.nextRun)continue;
     const due=new Date(String(item.nextRun).length===10?String(item.nextRun)+"T00:00:00.000Z":String(item.nextRun));
     if(Number.isNaN(due.getTime())||due>now)continue;
     const entitlement=await client.query<{premium:boolean}>(`SELECT (
      EXISTS(SELECT 1 FROM central_bundle_subscriptions b JOIN central_bundle_entitlements e ON e.plan_key=b.plan_key AND e.application='life' WHERE b.owner_id=$1 AND b.status IN ('active','trialing') AND (b.valid_until IS NULL OR b.valid_until>now()))
      OR EXISTS(SELECT 1 FROM central_trial_grants t WHERE t.owner_id=$1 AND t.revoked_at IS NULL AND t.ends_at>now())
      OR EXISTS(SELECT 1 FROM central_subscription_groups g WHERE g.kind IN ('business','family') AND g.status='active' AND g.valid_until>now() AND (g.owner_id=$1 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit)))
     ) AS premium`,[row.owner_id]);
     if(!entitlement.rows[0]?.premium)continue;
     const action=clean(item.actionType,40),condition=clean(item.condition,40);
     let shouldSend=true,conditionDetail="";
     if(action==="conditional alert"&&condition!=="always"){
      let count=0;
      if(condition==="overdue-tasks"||condition==="tasks-due"){
       const records=await client.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_tasks WHERE owner_id=$1",[row.owner_id]);
       const limit=new Date(now);limit.setUTCDate(limit.getUTCDate()+(condition==="overdue-tasks"?0:7));const edge=limit.toISOString().slice(0,10);
       count=records.rows.map(x=>decrypt(x.encrypted_data,key,row.owner_id)).filter(x=>x.status!=="done"&&x.dueDate&&String(x.dueDate)<=(condition==="overdue-tasks"?today:edge)&&(condition!=="overdue-tasks"||String(x.dueDate)<today)).length;
      }else if(condition==="bills-due"){
       const records=await client.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_bills WHERE owner_id=$1",[row.owner_id]);
       const edge=new Date(now);edge.setUTCDate(edge.getUTCDate()+7);
       count=records.rows.map(x=>decrypt(x.encrypted_data,key,row.owner_id)).filter(x=>x.status!=="paid"&&x.dueDate&&String(x.dueDate)<=edge.toISOString().slice(0,10)).length;
      }else if(condition==="renewals-due"){
       const records=await client.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_renewals WHERE owner_id=$1",[row.owner_id]);
       const edge=new Date(now);edge.setUTCDate(edge.getUTCDate()+30);
       count=records.rows.map(x=>decrypt(x.encrypted_data,key,row.owner_id)).filter(x=>x.expiryDate&&String(x.expiryDate)<=edge.toISOString().slice(0,10)).length;
      }
      shouldSend=count>0;conditionDetail=count+" matching record(s)";
     }
     const feature=clean(item.reportType,30),validFeatures=["assets","insurance","subscriptions","vehicles","finance","automation"];
     let subject=clean(item.title,160)||"OneDock Life workflow",body=clean(item.reminderMessage,500)||subject,attachments:unknown[]=[];
     if(action==="recurring report"){
      const selected=feature==="all"||!validFeatures.includes(feature)?validFeatures:[feature];
      const reportRows:Array<{feature:string;id:string;record:Record<string,unknown>}>=[];
      for(const f of selected){
       const records=await client.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_premium_records WHERE owner_id=$1 AND feature=$2 ORDER BY updated_at DESC",[row.owner_id,f]);
       for(const record of records.rows)reportRows.push({feature:f,id:record.id,record:decrypt(record.encrypted_data,key,row.owner_id)});
      }
      const keys=[...new Set(reportRows.flatMap(x=>Object.keys(x.record)))].sort();
      const quote=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';
      const csv=[["feature","id",...keys].map(quote).join(","),...reportRows.map(x=>[x.feature,x.id,...keys.map(k=>x.record[k])].map(quote).join(","))].join("\r\n");
      const metrics=selected.map(f=>f+": "+reportRows.filter(x=>x.feature===f).length+" records").join("\n");
      subject="Your OneDock Life Premium "+(feature==="all"?"full":"workspace")+" report";
      body="Your scheduled Life Premium report is ready.\n\n"+metrics+"\n\nThe attached CSV contains your selected Premium records.\n\nOpen OneDock Life: "+(process.env.APP_URL||"https://onedock.cloud")+"/life";
      attachments=[{filename:"onedock-life-premium-report-"+today+".csv",content:Buffer.from(csv,"utf8").toString("base64")}];
     }else if(action==="conditional alert"&&!shouldSend){
      // The condition was evaluated successfully and is not currently met.
     }else if(action==="conditional alert"){
      body=(body||"A Life condition has been met.")+"\n\nCondition: "+condition+" ("+conditionDetail+").";
     }
     if(shouldSend){
      const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY.trim(),"Content-Type":"application/json"},body:JSON.stringify({from:process.env.ACCOUNT_EMAIL_FROM.trim(),to:[row.email],subject,text:body,attachments}),signal:AbortSignal.timeout(15000)});
      if(!response.ok){console.error("OneDock Life Premium workflow email failed",response.status);continue;}
      await response.body?.cancel().catch(()=>{});
     }
     const schedule=clean(item.scheduleType,20),next=new Date(due);
     if(schedule==="daily")next.setUTCDate(next.getUTCDate()+1);
     else if(schedule==="weekly")next.setUTCDate(next.getUTCDate()+7);
     else if(schedule==="monthly"||schedule==="quarterly"){const day=next.getUTCDate(),months=schedule==="monthly"?1:3;next.setUTCDate(1);next.setUTCMonth(next.getUTCMonth()+months);const last=new Date(Date.UTC(next.getUTCFullYear(),next.getUTCMonth()+1,0)).getUTCDate();next.setUTCDate(Math.min(day,last));}
     const updated={...item,lastRun:now.toISOString(),lastResult:shouldSend?"sent":"condition not met",enabled:schedule==="once"?"no":"yes",nextRun:schedule==="once"?"":next.toISOString().slice(0,10)};
     await client.query("UPDATE life_premium_records SET encrypted_data=$3,updated_at=now() WHERE owner_id=$1 AND id=$2 AND feature='automation'",[row.owner_id,row.id,encrypt(updated,key,row.owner_id)]);
    }catch(error){console.error("OneDock Life Premium automation execution failed.",error);}
   }
  }catch(error){console.error("OneDock Life Premium automation scheduler failed.",error);}
  finally{if(client){try{await client.query("SELECT pg_advisory_unlock(hashtext('onedock-life-premium-automation'))");}catch{}client.release();}running=false;}
 };
 void run();setInterval(run,60*1000).unref();
}
