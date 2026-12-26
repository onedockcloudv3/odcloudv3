import type {IncomingMessage, ServerResponse} from "node:http";
import type {Pool} from "pg";
import {openSecret, sealSecret} from "./account-crypto.ts";
import {requestSessionHash} from "./accounts.ts";
import {enforceAccount,sessionPolicy} from "./account-controls.ts";
import {requireService} from "./admin.ts";
import {handleLifeIntegration} from "./life-integrations.ts";
import {handleEstate} from "./estate.ts";
import {handleMotor} from "./motor.ts";
import {handleFinance} from "./finance.ts";
import {handleTravel} from "./travel.ts";
import {handleConnect} from "./connect.ts";
import {handleHeritage} from "./heritage.ts";
import {handleKitchen} from "./kitchen.ts";

type LifeOptions = {pool: Pool; origin: string; key: Buffer};
type LifeProfile = {
  fullName: string;
  preferredName: string;
  dateOfBirth: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  postcode: string;
  country: string;
};

const emptyProfile: LifeProfile = {
  fullName:"", preferredName:"", dateOfBirth:"", phone:"",
  addressLine1:"", addressLine2:"", city:"", postcode:"", country:"",
};
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maxBodyBytes = 12_288;
const validLifeDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;

function respond(res:ServerResponse,status:number,value:unknown) {
  res.statusCode=status;
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","private, no-store");
  res.end(JSON.stringify(value));
}

async function readBody(req:IncomingMessage) {
  if(req.headers["content-type"]?.split(";")[0]!=="application/json")throw Object.assign(new Error("Expected a JSON request."),{status:415});
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>maxBodyBytes)throw Object.assign(new Error("Request is too large."),{status:413});
    chunks.push(Buffer.from(chunk));
  }
  try {
    const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(value&&typeof value==="object"&&!Array.isArray(value))return value as Record<string,unknown>;
  } catch {}
  throw Object.assign(new Error("Invalid request body."),{status:400});
}

function clean(value:unknown,max:number) {
  if(typeof value!=="string")return "";
  return value.trim().normalize("NFC").slice(0,max);
}

function validateProfile(input:Record<string,unknown>):LifeProfile {
  const profile:LifeProfile={
    fullName:clean(input.fullName,100),
    preferredName:clean(input.preferredName,80),
    dateOfBirth:clean(input.dateOfBirth,10),
    phone:clean(input.phone,40),
    addressLine1:clean(input.addressLine1,160),
    addressLine2:clean(input.addressLine2,160),
    city:clean(input.city,100),
    postcode:clean(input.postcode,24),
    country:clean(input.country,80),
  };
  for(const value of Object.values(profile))if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))throw Object.assign(new Error("Remove control characters from your personal information."),{status:400});
  if(profile.dateOfBirth&&!/^\d{4}-\d{2}-\d{2}$/.test(profile.dateOfBirth))throw Object.assign(new Error("Enter a valid date of birth."),{status:400});
  if(profile.dateOfBirth&&Number.isNaN(Date.parse(profile.dateOfBirth+"T00:00:00Z")))throw Object.assign(new Error("Enter a valid date of birth."),{status:400});
  return profile;
}

async function ownerForRequest(pool:Pool,sessionHash:string) {
  if(!sessionHash)return null;
  const {rows:[row]}=await pool.query<{id:string}>(`
    SELECT users.id FROM sessions
    JOIN users ON users.id=sessions.owner_id
    WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL
  `,[sessionHash]);
  return row?.id??null;
}

function encryptProfile(profile:LifeProfile,key:Buffer,owner:string) {
  return sealSecret(Buffer.from(JSON.stringify(profile),"utf8"),key,owner);
}
function decryptProfile(value:string,key:Buffer,owner:string):LifeProfile {
  const parsed=JSON.parse(openSecret(value,key,owner).toString("utf8")) as Record<string,unknown>;
  return {...emptyProfile,...validateProfile(parsed)};
}

export async function handleLifeRequest(req:IncomingMessage,res:ServerResponse,pathname:string,options:LifeOptions) {
  try {
    const actor=await ownerForRequest(options.pool,requestSessionHash(req,options.origin));
    if(!actor){respond(res,401,{error:"Sign in to use OneDock Life."});return;}
    const action=pathname.slice("/api/life/".length);
    const requestUrl=new URL(req.url??"/",options.origin);
    let owner=actor;
    const selectedWorkspace=requestUrl.searchParams.get("workspace")??"";
    if(selectedWorkspace){
      if(!uuidPattern.test(selectedWorkspace)){respond(res,400,{error:"Choose a valid shared Life workspace."});return;}
      const {rows:[share]}=await options.pool.query<{permission:"read"|"write"}>("SELECT permission FROM life_shares WHERE owner_id=$1 AND member_id=$2 AND status='active'",[selectedWorkspace,actor]);
      if(!share){respond(res,403,{error:"You do not have access to that shared Life workspace."});return;}
      const {rows:[entitlement]}=await options.pool.query<{premium:boolean}>(`SELECT (
        EXISTS(SELECT 1 FROM central_bundle_subscriptions b JOIN central_bundle_entitlements e ON e.plan_key=b.plan_key AND e.application='life' WHERE b.owner_id=$1 AND b.status IN ('active','trialing') AND (b.valid_until IS NULL OR b.valid_until>now()))
        OR EXISTS(SELECT 1 FROM central_trial_grants t WHERE t.owner_id=$1 AND t.revoked_at IS NULL AND t.ends_at>now())
        OR EXISTS(SELECT 1 FROM central_subscription_groups g WHERE g.kind IN ('business','family') AND g.status='active' AND g.valid_until>now() AND (g.owner_id=$1 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit))
      ) AS premium`,[selectedWorkspace]);
      if(!entitlement.premium){respond(res,403,{error:"The owner must have an active Life Premium membership to share this workspace."});return;}
      if(req.method!=="GET"&&share.permission!=="write"){respond(res,403,{error:"This shared Life workspace is read-only."});return;}
      owner=selectedWorkspace;
    }
    const policy=await sessionPolicy(options.pool,requestSessionHash(req,options.origin));
    enforceAccount(policy,"life/"+action,req.method,["life"]);
    await requireService(options.pool,["life"]);

    const recordId=new URL(req.url??"/",options.origin).searchParams.get("id")??"";
    const recordUuid=uuidPattern.test(recordId);
    const cleanRecord=(body:Record<string,unknown>,fields:Record<string,number>)=>Object.fromEntries(Object.entries(fields).map(([key,max])=>[key,clean(body[key],max)]));
    const encryptRecord=(value:Record<string,string>)=>sealSecret(Buffer.from(JSON.stringify(value),"utf8"),options.key,owner);
    const decryptRecord=(value:string)=>JSON.parse(openSecret(value,options.key,owner).toString("utf8")) as Record<string,string>;
    const lifePremiumFeatures=["assets","insurance","subscriptions","vehicles","finance","automation"];
    const hasLifePremium=async()=>{
      // Life Premium is a bundle entitlement, but the central application
      // catalogue does not currently expose a "life" row. Resolve the actual
      // bundle membership here so active paid plans, group seats and trial
      // grants are not incorrectly shown as Free.
      const {rows:[row]}=await options.pool.query<{premium:boolean}>(`
        SELECT (
          EXISTS(
            SELECT 1
            FROM central_bundle_subscriptions b
            JOIN central_bundle_entitlements e
              ON e.plan_key=b.plan_key AND e.application='life'
            WHERE b.owner_id=$1
              AND b.status IN ('active','trialing')
              AND (b.valid_until IS NULL OR b.valid_until>now())
          )
          OR EXISTS(
            SELECT 1 FROM central_subscription_groups g
            WHERE g.kind IN ('business','family')
              AND g.status='active' AND g.valid_until>now()
              AND (g.owner_id=$1 OR EXISTS(
                SELECT 1 FROM central_group_members m
                WHERE m.group_id=g.id AND m.user_id=$1
                  AND (SELECT count(*) FROM central_group_members earlier
                       WHERE earlier.group_id=g.id
                         AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit
              ))
          )
          OR EXISTS(
            SELECT 1 FROM central_trial_grants t
            WHERE t.owner_id=$1 AND t.revoked_at IS NULL AND t.ends_at>now()
          )
        ) AS premium
      `,[owner]);
      return row?.premium===true;
    };
    if(action==="shares"){
      if(selectedWorkspace){respond(res,403,{error:"Manage sharing from your own Life workspace."});return;}
      if(req.method==="GET"){
        const [outgoing,incoming]=await Promise.all([
          options.pool.query<{member_id:string;email:string;permission:string;created_at:Date}>("SELECT s.member_id,u.email,s.permission,s.created_at FROM life_shares s JOIN users u ON u.id=s.member_id WHERE s.owner_id=$1 AND s.status='active' ORDER BY s.created_at DESC",[actor]),
          options.pool.query<{owner_id:string;email:string;permission:string;created_at:Date}>("SELECT s.owner_id,u.email,s.permission,s.created_at FROM life_shares s JOIN users u ON u.id=s.owner_id WHERE s.member_id=$1 AND s.status='active' ORDER BY s.created_at DESC",[actor])
        ]);
        respond(res,200,{sharedWith:outgoing.rows,sharedBy:incoming.rows});return;
      }
      if(!(await hasLifePremium())){respond(res,403,{error:"Managing family sharing requires Life Premium."});return;}
      if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}
      if(req.method==="POST"){
        const body=await readBody(req),email=clean(body.email,254).toLowerCase(),permission=body.permission==="write"?"write":"read";
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){respond(res,400,{error:"Enter a valid OneDock account email address."});return;}
        const {rows:[member]}=await options.pool.query<{id:string}>("SELECT id FROM users WHERE lower(email)=lower($1) AND suspended_at IS NULL",[email]);
        if(!member){respond(res,404,{error:"That email does not belong to an active OneDock account yet. They must register before you can share Life with them."});return;}
        if(member.id===actor){respond(res,400,{error:"You cannot share your Life workspace with yourself."});return;}
        await options.pool.query("INSERT INTO life_shares(owner_id,member_id,permission,status) VALUES($1,$2,$3,'active') ON CONFLICT(owner_id,member_id) DO UPDATE SET permission=EXCLUDED.permission,status='active',updated_at=now()",[actor,member.id,permission]);
        respond(res,200,{saved:true,email,permission});return;
      }
      if(req.method==="DELETE"){
        const memberId=requestUrl.searchParams.get("memberId")??"";
        if(!uuidPattern.test(memberId)){respond(res,400,{error:"Choose a valid shared member."});return;}
        await options.pool.query("DELETE FROM life_shares WHERE owner_id=$1 AND member_id=$2",[actor,memberId]);
        respond(res,200,{revoked:true});return;
      }
      respond(res,405,{error:"Method not allowed."});return;
    }
    if(action==="premium-entitlement"&&req.method==="GET"){respond(res,200,{premium:await hasLifePremium()});return;}
    if(action==="motor"){await handleMotor(req,res,action,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action==="finance"){await handleFinance(req,res,action,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action==="travel"){await handleTravel(req,res,action,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action==="connect"){await handleConnect(req,res,action,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action==="heritage"){await handleHeritage(req,res,action,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action==="kitchen"){await handleKitchen(req,res,action,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action.startsWith("inbox/")){respond(res,404,{error:"Not found"});return;}
    if(action==="estate"){await handleEstate(req,res,owner,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action.startsWith("integrations/")){await handleLifeIntegration(req,res,action,owner,{pool:options.pool,origin:options.origin,key:options.key});return;}
    if(action==="home-status"&&req.method==="GET"){const {rows:[row]}=await options.pool.query("SELECT (EXISTS(SELECT 1 FROM life_home_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now())) OR EXISTS(SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()))) AS active,(SELECT status FROM life_home_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1) AS status",[owner]);respond(res,200,{active:row?.active===true,status:row?.status??null});return;}
    if(action==="home-records"){const {rows:[access]}=await options.pool.query("SELECT (EXISTS(SELECT 1 FROM life_home_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now())) OR EXISTS(SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()))) AS active",[owner]);if(!access?.active){respond(res,403,{error:"An active OneDock Home subscription or trial is required."});return;}if(req.method==="GET"){const {rows}=await options.pool.query<{id:string;category:string;encrypted_data:string}>("SELECT id,category,encrypted_data FROM life_home_records WHERE owner_id=$1 ORDER BY category,updated_at DESC",[owner]);respond(res,200,{records:rows.map(row=>({id:row.id,category:row.category,...decryptRecord(row.encrypted_data)}))});return;}if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(req.method==="POST"||req.method==="PUT"){const body=await readBody(req),category=clean(body.category,24),allowed=["property","room","appliance","warranty","maintenance","bill","inventory","task","contact"];if(!allowed.includes(category)){respond(res,400,{error:"Choose a valid Home record category."});return;}const value=cleanRecord(body,{title:160,subtitle:160,location:160,reference:120,date:10,amount:40,provider:160,phone:40,email:254,notes:2500});if(!value.title){respond(res,400,{error:"Enter a name or title for this Home record."});return;}if(value.date&&!validLifeDate(value.date)){respond(res,400,{error:"Enter a valid date."});return;}const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_home_records(owner_id,category,encrypted_data) VALUES($1,$2,$3) RETURNING id",[owner,category,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Choose a valid Home record."});return;}const {rowCount}=await options.pool.query("UPDATE life_home_records SET category=$3,encrypted_data=$4,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,category,encrypted]);if(!rowCount){respond(res,404,{error:"Home record not found."});return;}respond(res,200,{saved:true});return;}if(req.method==="DELETE"){if(!recordUuid){respond(res,400,{error:"Choose a valid Home record."});return;}await options.pool.query("DELETE FROM life_home_records WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}respond(res,405,{error:"Method not allowed."});return;}
    if(action==="pets-status"&&req.method==="GET"){const {rows:[row]}=await options.pool.query("SELECT (EXISTS(SELECT 1 FROM life_pets_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now())) OR EXISTS(SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()))) AS active,(SELECT status FROM life_pets_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1) AS status",[owner]);respond(res,200,{active:row?.active===true,status:row?.status??null});return;}
    if(action==="pets"){const {rows:[access]}=await options.pool.query("SELECT (EXISTS(SELECT 1 FROM life_pets_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now())) OR EXISTS(SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()))) AS active",[owner]);if(!access?.active){respond(res,403,{error:"An active OneDock Pets subscription or trial is required."});return;}if(req.method==="GET"){const {rows}=await options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_pets_records WHERE owner_id=$1 ORDER BY updated_at DESC,created_at DESC",[owner]);respond(res,200,{pets:rows.map(row=>({id:row.id,...decryptRecord(row.encrypted_data)}))});return;}if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(req.method==="POST"||req.method==="PUT"){const body=await readBody(req),value=cleanRecord(body,{name:100,species:40,breed:80,dateOfBirth:10,sex:20,colour:60,microchip:80,vetName:120,vetPhone:40,vetAddress:240,insuranceProvider:120,policyNumber:100,notes:2500});if(!value.name){respond(res,400,{error:"Enter your pet's name."});return;}if(value.dateOfBirth&&!validLifeDate(value.dateOfBirth)){respond(res,400,{error:"Enter a valid date of birth."});return;}const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_pets_records(owner_id,encrypted_data) VALUES($1,$2) RETURNING id",[owner,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Choose a valid pet record."});return;}const {rowCount}=await options.pool.query("UPDATE life_pets_records SET encrypted_data=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,encrypted]);if(!rowCount){respond(res,404,{error:"Pet not found."});return;}respond(res,200,{saved:true});return;}if(req.method==="DELETE"){if(!recordUuid){respond(res,400,{error:"Choose a valid pet record."});return;}await options.pool.query("DELETE FROM life_pets_records WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}respond(res,405,{error:"Method not allowed."});return;}

    if(action==="premium-records"){
      if(!(await hasLifePremium())){respond(res,403,{error:"An active OneDock Premium membership is required to use Life Premium."});return;}
      const feature=new URL(req.url??"/",options.origin).searchParams.get("feature")??"";
      if(!lifePremiumFeatures.includes(feature)){respond(res,400,{error:"Choose a valid Life Premium feature."});return;}
      if(req.method==="GET"){
        const {rows}=await options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_premium_records WHERE owner_id=$1 AND feature=$2 ORDER BY updated_at DESC,created_at DESC",[owner,feature]);
        respond(res,200,{records:rows.map(row=>({id:row.id,...decryptRecord(row.encrypted_data)}))});return;
      }
      if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}
      if(req.method==="POST"||req.method==="PUT"){
        const body=await readBody(req),value=cleanRecord(body,{"title":160,"provider":160,"amount":40,"date":10,"status":40,"details":3000,"category":80,"purchasePrice":40,"currentValue":40,"purchaseDate":10,"warrantyExpiry":10,"expectedLifeYears":8,"depreciationMethod":30,"location":160,"history":3000,"policyType":80,"renewalDate":10,"coverType":80,"coverLimit":40,"excess":40,"claimStatus":40,"claimDate":10,"claimAmount":40,"claimNotes":2000,"billingCycle":30,"nextBillingDate":10,"trialEndDate":10,"cancelByDate":10,"cancellationStatus":40,"motDueDate":10,"taxDueDate":10,"mileage":20,"mileageDate":10,"fuelCost":40,"serviceCost":40,"insuranceCost":40,"recordType":40,"month":10,"targetAmount":40,"actualAmount":40,"balance":40,"actionType":60,"scheduleType":40,"nextRun":30,"condition":300,"reminderMessage":500,"frequency":40,"enabled":10,"reportType":60,"lastRun":40,"lastResult":80});
        if(!value.title){respond(res,400,{error:"Enter a name or title for this record."});return;}
        if(feature==="automation"){
          const actionTypes=["reminder","scheduled action","conditional alert","recurring report"],schedules=["once","daily","weekly","monthly","quarterly"],conditions=["always","overdue-tasks","bills-due","renewals-due","tasks-due"],reports=["all","assets","insurance","subscriptions","vehicles","finance","automation"];
          if(!actionTypes.includes(value.actionType)||!schedules.includes(value.scheduleType)||!conditions.includes(value.condition||"always")||!reports.includes(value.reportType||"all")||!["yes","no"].includes(value.enabled)){respond(res,400,{error:"Choose a valid workflow action, schedule, condition, report and enabled status."});return;}
          if(!value.nextRun){respond(res,400,{error:"Choose when this workflow should run."});return;}
        }

        for(const [field,dateValue] of Object.entries(value)){if(dateValue&&/(Date|Expiry|DueDate|nextRun)$/i.test(field)&&!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(dateValue)){respond(res,400,{error:"Enter a valid date for "+field+"."});return;}}
        const encrypted=encryptRecord(value);
        if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_premium_records(owner_id,feature,encrypted_data) VALUES($1,$2,$3) RETURNING id",[owner,feature,encrypted]);respond(res,201,{id:row.id,saved:true});return;}
        const id=clean(body.id,64);if(!uuidPattern.test(id)){respond(res,400,{error:"Choose a valid record."});return;}
        const {rowCount}=await options.pool.query("UPDATE life_premium_records SET encrypted_data=$4,updated_at=now() WHERE owner_id=$1 AND feature=$2 AND id=$3",[owner,feature,id,encrypted]);
        if(!rowCount){respond(res,404,{error:"Life Premium record not found."});return;}respond(res,200,{saved:true});return;
      }
      if(req.method==="DELETE"){const id=new URL(req.url??"/",options.origin).searchParams.get("id")??"";if(!uuidPattern.test(id)){respond(res,400,{error:"Choose a valid record."});return;}await options.pool.query("DELETE FROM life_premium_records WHERE owner_id=$1 AND feature=$2 AND id=$3",[owner,feature,id]);respond(res,200,{deleted:true});return;}
    }
    if(action==="household"&&req.method==="GET"){const {rows:[row]}=await options.pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_households WHERE owner_id=$1",[owner]);respond(res,200,{household:row?decryptRecord(row.encrypted_data):{householdName:"",addressLine1:"",addressLine2:"",city:"",postcode:"",country:"",phone:"",notes:""}});return;}
    if(action==="household"&&req.method==="PUT"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const value=cleanRecord(await readBody(req),{householdName:100,addressLine1:160,addressLine2:160,city:100,postcode:24,country:80,phone:40,notes:2000});await options.pool.query("INSERT INTO life_households(owner_id,encrypted_data) VALUES($1,$2) ON CONFLICT(owner_id) DO UPDATE SET encrypted_data=EXCLUDED.encrypted_data,updated_at=now()",[owner,encryptRecord(value)]);respond(res,200,{saved:true});return;}
    if(action==="household/members"&&req.method==="GET"){const {rows}=await options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_household_members WHERE owner_id=$1 ORDER BY created_at,id",[owner]);respond(res,200,{members:rows.map(row=>({id:row.id,...decryptRecord(row.encrypted_data)}))});return;}
    if(action==="household/members"&&(req.method==="POST"||req.method==="PUT")){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const body=await readBody(req),value=cleanRecord(body,{fullName:100,relationship:60,dateOfBirth:10,phone:40,email:254,notes:1000});if(!value.fullName){respond(res,400,{error:"Enter the household member's name."});return;}if(value.dateOfBirth&&!/^\d{4}-\d{2}-\d{2}$/.test(value.dateOfBirth)){respond(res,400,{error:"Enter a valid date of birth."});return;}const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_household_members(owner_id,encrypted_data) VALUES($1,$2) RETURNING id",[owner,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Invalid household member."});return;}const {rowCount}=await options.pool.query("UPDATE life_household_members SET encrypted_data=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,encrypted]);if(!rowCount){respond(res,404,{error:"Household member not found."});return;}respond(res,200,{saved:true});return;}
    if(action==="household/members"&&req.method==="DELETE"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(!recordUuid){respond(res,400,{error:"Invalid household member."});return;}await options.pool.query("DELETE FROM life_household_members WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}
    if(action==="contacts"&&req.method==="GET"){const {rows}=await options.pool.query<{id:string;category:string;encrypted_data:string}>("SELECT id,category,encrypted_data FROM life_contacts WHERE owner_id=$1 ORDER BY category,created_at DESC",[owner]);respond(res,200,{contacts:rows.map(row=>({id:row.id,category:row.category,...decryptRecord(row.encrypted_data)}))});return;}
    if(action==="contacts"&&(req.method==="POST"||req.method==="PUT")){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const body=await readBody(req),category=clean(body.category,20),allowed=["family","friend","doctor","emergency","trusted","other"];if(!allowed.includes(category)){respond(res,400,{error:"Choose a valid contact category."});return;}const value=cleanRecord(body,{fullName:100,relationship:60,group:30,phone:40,email:254,organisation:120,address:300,notes:1000});value.favourite=body.favourite===true||body.favourite==="true"?"true":"false";if(!value.fullName){respond(res,400,{error:"Enter the contact's name."});return;}const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_contacts(owner_id,category,encrypted_data) VALUES($1,$2,$3) RETURNING id",[owner,category,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Invalid contact."});return;}const {rowCount}=await options.pool.query("UPDATE life_contacts SET category=$3,encrypted_data=$4,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,category,encrypted]);if(!rowCount){respond(res,404,{error:"Contact not found."});return;}respond(res,200,{saved:true});return;}
    if(action==="contacts"&&req.method==="DELETE"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(!recordUuid){respond(res,400,{error:"Invalid contact."});return;}await options.pool.query("DELETE FROM life_contacts WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}

    if(action==="emergency"&&req.method==="GET"){const {rows:[row]}=await options.pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_emergency WHERE owner_id=$1",[owner]);respond(res,200,{information:row?decryptRecord(row.encrypted_data):{emergencyContacts:"",medicalConditions:"",medications:"",allergies:"",bloodType:"",essentialInstructions:""}});return;}
    if(action==="emergency"&&req.method==="PUT"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const value=cleanRecord(await readBody(req),{emergencyContacts:2000,medicalConditions:2000,medications:2000,allergies:2000,bloodType:20,essentialInstructions:3000});await options.pool.query("INSERT INTO life_emergency(owner_id,encrypted_data) VALUES($1,$2) ON CONFLICT(owner_id) DO UPDATE SET encrypted_data=EXCLUDED.encrypted_data,updated_at=now()",[owner,encryptRecord(value)]);respond(res,200,{saved:true});return;}
    if(action==="emergency/documents"&&req.method==="GET"){const {rows}=await options.pool.query("SELECT f.id,f.name,f.folder_id FROM life_emergency_documents d JOIN files f ON f.owner_id=d.owner_id AND f.id=d.file_id WHERE d.owner_id=$1 AND f.deleted_at IS NULL ORDER BY f.name",[owner]);respond(res,200,{documents:rows});return;}
    if(action==="emergency/documents"&&req.method==="POST"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const fileId=clean((await readBody(req)).fileId,64);if(!uuidPattern.test(fileId)){respond(res,400,{error:"Choose a valid Drive document."});return;}const {rowCount}=await options.pool.query("SELECT 1 FROM files WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL",[owner,fileId]);if(!rowCount){respond(res,404,{error:"That Drive document is unavailable."});return;}await options.pool.query("INSERT INTO life_emergency_documents(owner_id,file_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[owner,fileId]);respond(res,201,{linked:true});return;}
    if(action==="emergency/documents"&&req.method==="DELETE"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const fileId=new URL(req.url??"/",options.origin).searchParams.get("fileId")??"";if(!uuidPattern.test(fileId)){respond(res,400,{error:"Choose a valid Drive document."});return;}await options.pool.query("DELETE FROM life_emergency_documents WHERE owner_id=$1 AND file_id=$2",[owner,fileId]);respond(res,200,{linked:false});return;}
    if(action==="bills"&&req.method==="GET"){const {rows}=await options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_bills WHERE owner_id=$1 ORDER BY updated_at DESC,created_at DESC",[owner]);respond(res,200,{bills:rows.map(row=>({id:row.id,...decryptRecord(row.encrypted_data)}))});return;}
    if(action==="bills"&&(req.method==="POST"||req.method==="PUT")){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const body=await readBody(req),value=cleanRecord(body,{billName:120,payee:120,amount:24,currency:3,dueDate:10,frequency:20,status:20,reference:80,notes:1000});const frequencies=["one-off","weekly","fortnightly","monthly","quarterly","annually","variable"],statuses=["upcoming","due","paid","overdue"];if(!value.billName){respond(res,400,{error:"Enter a bill name."});return;}if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value.amount)){respond(res,400,{error:"Enter a valid amount with up to two decimal places."});return;}if(value.dueDate&&!/^\d{4}-\d{2}-\d{2}$/.test(value.dueDate)){respond(res,400,{error:"Enter a valid payment date."});return;}if(!frequencies.includes(value.frequency)||!statuses.includes(value.status)||!/^[A-Z]{3}$/.test(value.currency)){respond(res,400,{error:"Choose a valid currency, payment frequency and status."});return;}const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_bills(owner_id,encrypted_data) VALUES($1,$2) RETURNING id",[owner,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Invalid bill record."});return;}const {rowCount}=await options.pool.query("UPDATE life_bills SET encrypted_data=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,encrypted]);if(!rowCount){respond(res,404,{error:"Bill not found."});return;}respond(res,200,{saved:true});return;}
    if(action==="bills"&&req.method==="DELETE"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(!recordUuid){respond(res,400,{error:"Invalid bill record."});return;}await options.pool.query("DELETE FROM life_bills WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}

    if(action==="renewals"&&req.method==="GET"){const {rows}=await options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_renewals WHERE owner_id=$1 ORDER BY updated_at DESC,created_at DESC",[owner]);respond(res,200,{renewals:rows.map(row=>({id:row.id,...decryptRecord(row.encrypted_data)}))});return;}
    if(action==="renewals"&&(req.method==="POST"||req.method==="PUT")){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const body=await readBody(req),value=cleanRecord(body,{name:120,category:40,provider:120,reference:100,expiryDate:10,reminderDays:3,notes:1500});const reminders=Number(value.reminderDays||"30");if(!value.name){respond(res,400,{error:"Enter a renewal name."});return;}if(!validLifeDate(value.expiryDate)){respond(res,400,{error:"Enter a valid expiry date."});return;}if(!Number.isInteger(reminders)||reminders<0||reminders>365){respond(res,400,{error:"Reminder days must be between 0 and 365."});return;}value.reminderDays=String(reminders);const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_renewals(owner_id,encrypted_data) VALUES($1,$2) RETURNING id",[owner,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Invalid renewal record."});return;}const {rowCount}=await options.pool.query("UPDATE life_renewals SET encrypted_data=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,encrypted]);if(!rowCount){respond(res,404,{error:"Renewal not found."});return;}respond(res,200,{saved:true});return;}
    if(action==="renewals"&&req.method==="DELETE"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(!recordUuid){respond(res,400,{error:"Invalid renewal record."});return;}await options.pool.query("DELETE FROM life_renewals WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}
    if(action==="important-dates"&&req.method==="GET"){const {rows}=await options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_important_dates WHERE owner_id=$1 ORDER BY updated_at DESC,created_at DESC",[owner]);respond(res,200,{dates:rows.map(row=>({id:row.id,...decryptRecord(row.encrypted_data)}))});return;}
    if(action==="important-dates"&&(req.method==="POST"||req.method==="PUT")){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const body=await readBody(req),value=cleanRecord(body,{title:120,type:40,date:10,recurrence:20,notes:1500});const recurrences=["none","yearly","monthly","weekly"];if(!value.title){respond(res,400,{error:"Enter a date title."});return;}if(!validLifeDate(value.date)){respond(res,400,{error:"Enter a valid date."});return;}if(!recurrences.includes(value.recurrence)){respond(res,400,{error:"Choose a valid recurrence."});return;}const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_important_dates(owner_id,encrypted_data) VALUES($1,$2) RETURNING id",[owner,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Invalid important date record."});return;}const {rowCount}=await options.pool.query("UPDATE life_important_dates SET encrypted_data=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,encrypted]);if(!rowCount){respond(res,404,{error:"Important date not found."});return;}respond(res,200,{saved:true});return;}
    if(action==="important-dates"&&req.method==="DELETE"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(!recordUuid){respond(res,400,{error:"Invalid important date record."});return;}await options.pool.query("DELETE FROM life_important_dates WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}
    if(action==="tasks"&&req.method==="GET"){const {rows}=await options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_tasks WHERE owner_id=$1 ORDER BY updated_at DESC,created_at DESC",[owner]);respond(res,200,{tasks:rows.map(row=>({id:row.id,...decryptRecord(row.encrypted_data)}))});return;}
    if(action==="tasks"&&(req.method==="POST"||req.method==="PUT")){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}const body=await readBody(req),value=cleanRecord(body,{title:160,description:2000,dueDate:10,status:20,priority:20,assignedTo:100,list:80,project:100,sortOrder:12,recurrence:20,reminderDays:3,occurrenceHistory:12000});const statuses=["todo","in-progress","done"],priorities=["low","normal","high","urgent"],recurrences=["none","daily","weekly","fortnightly","monthly","yearly"];if(!value.title){respond(res,400,{error:"Enter a task title."});return;}if(!statuses.includes(value.status)||!priorities.includes(value.priority)){respond(res,400,{error:"Choose a valid task status and priority."});return;}if(value.dueDate&&!validLifeDate(value.dueDate)){respond(res,400,{error:"Enter a valid task deadline."});return;}if(!recurrences.includes(value.recurrence||"none")){respond(res,400,{error:"Choose a valid task recurrence."});return;}const reminderDays=Number(value.reminderDays||0);if(!Number.isInteger(reminderDays)||reminderDays<0||reminderDays>365){respond(res,400,{error:"Task reminder lead time must be between 0 and 365 days."});return;}value.recurrence=value.recurrence||"none";value.reminderDays=String(reminderDays);let occurrenceHistory:unknown[]=[];try{const parsed=JSON.parse(value.occurrenceHistory||"[]");if(Array.isArray(parsed))occurrenceHistory=parsed.slice(-100).filter(item=>item&&typeof item==="object"&&typeof (item as Record<string,unknown>).date==="string"&&["completed","missed"].includes(String((item as Record<string,unknown>).status))).map(item=>({date:clean((item as Record<string,unknown>).date,10),status:String((item as Record<string,unknown>).status),completedAt:clean((item as Record<string,unknown>).completedAt,30)}));}catch{respond(res,400,{error:"Invalid recurring task history."});return;}value.occurrenceHistory=JSON.stringify(occurrenceHistory) as unknown as string;const parseLines=(input:unknown,maxItems:number,maxLength:number)=>Array.isArray(input)?input.slice(0,maxItems).map(item=>typeof item==="string"?clean(item,maxLength):"").filter(Boolean):[];const subtasks=parseLines(body.subtasks,30,160);const checklistInput=Array.isArray(body.checklist)?body.checklist.slice(0,50):[];const checklist=checklistInput.map(item=>({text:clean(item&&typeof item==="object"?(item as Record<string,unknown>).text:"",160),done:Boolean(item&&typeof item==="object"&&(item as Record<string,unknown>).done)})).filter(item=>item.text);value.subtasks=JSON.stringify(subtasks) as unknown as string;value.checklist=JSON.stringify(checklist) as unknown as string;const encrypted=encryptRecord(value);if(req.method==="POST"){const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_tasks(owner_id,encrypted_data) VALUES($1,$2) RETURNING id",[owner,encrypted]);respond(res,201,{id:row.id,saved:true});return;}if(!recordUuid){respond(res,400,{error:"Invalid task record."});return;}const {rowCount}=await options.pool.query("UPDATE life_tasks SET encrypted_data=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,recordId,encrypted]);if(!rowCount){respond(res,404,{error:"Task not found."});return;}respond(res,200,{saved:true});return;}
    if(action==="tasks"&&req.method==="DELETE"){if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}if(!recordUuid){respond(res,400,{error:"Invalid task record."});return;}await options.pool.query("DELETE FROM life_tasks WHERE owner_id=$1 AND id=$2",[owner,recordId]);respond(res,200,{deleted:true});return;}
        if(action==="search"&&req.method==="GET"){
      const params=new URL(req.url??"/",options.origin).searchParams;
      const term=clean(params.get("q"),80).toLocaleLowerCase();
      if(term.length<2){respond(res,200,{results:[]});return;}
      const [bills,renewals,dates,tasks,contacts,members,documents,profile,household,emergency]=await Promise.all([
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_bills WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 500",[owner]),
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_renewals WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 500",[owner]),
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_important_dates WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 500",[owner]),
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_tasks WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 500",[owner]),
        options.pool.query<{id:string;category:string;encrypted_data:string}>("SELECT id,category,encrypted_data FROM life_contacts WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 500",[owner]),
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_household_members WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 500",[owner]),
        options.pool.query<{id:string;name:string;note:string;category:string;expiry_date:string|null}>("SELECT f.id,f.name,COALESCE(ld.note,'') AS note,COALESCE(ld.category,'personal') AS category,ld.expiry_date::text AS expiry_date FROM life_documents ld JOIN files f ON f.owner_id=ld.owner_id AND f.id=ld.file_id WHERE ld.owner_id=$1 AND f.deleted_at IS NULL ORDER BY f.name LIMIT 500",[owner]),
        options.pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_profiles WHERE owner_id=$1",[owner]),
        options.pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_households WHERE owner_id=$1",[owner]),
        options.pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_emergency WHERE owner_id=$1",[owner])
      ]);
      const results:Array<{id:string;type:string;title:string;detail:string;date:string;url:string}>=[];
      const add=(id:string,type:string,title:string,detail:string,date:string,url:string,record:Record<string,unknown>)=>{
        if(JSON.stringify(record).toLocaleLowerCase().includes(term))results.push({id,type,title,detail,date,url});
      };
      for(const row of bills.rows){const v=decryptRecord(row.encrypted_data);add(row.id,"Bill",clean(v.billName,120)||"Household bill",[clean(v.payee,120),clean(v.amount,24),clean(v.currency,3),clean(v.status,20)].filter(Boolean).join(" · "),clean(v.dueDate,10),"/life/bills",v);}
      for(const row of renewals.rows){const v=decryptRecord(row.encrypted_data);add(row.id,"Renewal",clean(v.name,120)||"Renewal",[clean(v.provider,120),clean(v.category,40),clean(v.reference,100)].filter(Boolean).join(" · "),clean(v.expiryDate,10),"/life/renewals",v);}
      for(const row of dates.rows){const v=decryptRecord(row.encrypted_data);add(row.id,"Important date",clean(v.title,120)||"Important date",clean(v.type,40),clean(v.date,10),"/life/dates",v);}
      for(const row of tasks.rows){const v=decryptRecord(row.encrypted_data);add(row.id,"Task",clean(v.title,160)||"Task",[clean(v.status,20),clean(v.priority,20),clean(v.project,100)].filter(Boolean).join(" · "),clean(v.dueDate,10),"/life/tasks",v);}
      for(const row of contacts.rows){const v=decryptRecord(row.encrypted_data);add(row.id,"Contact",clean(v.fullName,100)||"Contact",[row.category,clean(v.relationship,60),clean(v.phone,40),clean(v.email,254),clean(v.organisation,120)].filter(Boolean).join(" · "),"","/life/contacts",v);}
      for(const row of members.rows){const v=decryptRecord(row.encrypted_data);add(row.id,"Household member",clean(v.fullName,100)||"Household member",[clean(v.relationship,60),clean(v.phone,40),clean(v.email,254)].filter(Boolean).join(" · "),clean(v.dateOfBirth,10),"/life/household",v);}
      for(const row of documents.rows){const v={name:row.name,note:row.note,category:row.category,expiryDate:row.expiry_date||""};if(JSON.stringify(v).toLocaleLowerCase().includes(term))results.push({id:row.id,type:"Document",title:row.name,detail:[row.category,row.note].filter(Boolean).join(" · "),date:row.expiry_date||"",url:"/life/documents"});}
      if(profile.rows[0]){const v=decryptProfile(profile.rows[0].encrypted_data,options.key,owner);add("profile","Personal information",clean(v.fullName,100)||"Personal information",[clean(v.city,100),clean(v.postcode,24),clean(v.phone,40)].filter(Boolean).join(" · "),clean(v.dateOfBirth,10),"/life/information",v as unknown as Record<string,unknown>);}
      if(household.rows[0]){const v=decryptRecord(household.rows[0].encrypted_data);add("household","Household",clean(v.householdName,100)||"Household",[clean(v.city,100),clean(v.postcode,24),clean(v.phone,40)].filter(Boolean).join(" · "),"","/life/household",v);}
      if(emergency.rows[0]){const v=decryptRecord(emergency.rows[0].encrypted_data);add("emergency","Emergency information","Emergency information","Personal emergency record","","/life/emergency",v);}
      results.sort((a,b)=>(a.date||"9999-12-31").localeCompare(b.date||"9999-12-31")||a.title.localeCompare(b.title));
      respond(res,200,{results:results.slice(0,50),total:results.length});return;
    }
    if(action==="reminders"&&req.method==="GET"){
      const [{rows:bills},{rows:renewals},{rows:dates},{rows:tasks}] = await Promise.all([
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_bills WHERE owner_id=$1",[owner]),
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_renewals WHERE owner_id=$1",[owner]),
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_important_dates WHERE owner_id=$1",[owner]),
        options.pool.query<{id:string;encrypted_data:string}>("SELECT id,encrypted_data FROM life_tasks WHERE owner_id=$1",[owner])
      ]);
      const query=new URL(req.url??"/",options.origin).searchParams;
      const requestedDays=Number(query.get("days")||60);
      const horizonDays=Number.isInteger(requestedDays)?Math.min(366,Math.max(1,requestedDays)):60;
      const today=new Date();today.setUTCHours(0,0,0,0);
      const dayKey=(date:Date)=>date.toISOString().slice(0,10);
      const parseDate=(value:string)=>new Date(value+"T00:00:00.000Z");
      const shift=(date:Date,frequency:string)=>{const next=new Date(date);if(frequency==="weekly")next.setUTCDate(next.getUTCDate()+7);else if(frequency==="fortnightly")next.setUTCDate(next.getUTCDate()+14);else if(frequency==="monthly")next.setUTCMonth(next.getUTCMonth()+1);else if(frequency==="quarterly")next.setUTCMonth(next.getUTCMonth()+3);else if(frequency==="annually"||frequency==="yearly")next.setUTCFullYear(next.getUTCFullYear()+1);return next;};
      const reminders:Array<{id:string;type:string;title:string;date:string;detail:string;overdue:boolean;sourceId:string}>=[];
      for(const row of bills){const bill=decryptRecord(row.encrypted_data);if(!bill.dueDate||bill.status==="paid")continue;let due=parseDate(bill.dueDate);let guard=0;while(due<today&&["weekly","fortnightly","monthly","quarterly","annually"].includes(bill.frequency)&&guard++<600)due=shift(due,bill.frequency);const days=Math.round((due.getTime()-today.getTime())/86400000);if(days<=horizonDays)reminders.push({id:"bill-"+row.id,type:"Bill",title:bill.billName||"Household bill",date:dayKey(due),detail:[bill.payee,bill.amount&&bill.currency?bill.amount+" "+bill.currency:"",bill.status].filter(Boolean).join(" · "),overdue:days<0,sourceId:row.id});}
      for(const row of renewals){const renewal=decryptRecord(row.encrypted_data);if(!renewal.expiryDate)continue;const expiry=parseDate(renewal.expiryDate),remind=new Date(expiry);remind.setUTCDate(remind.getUTCDate()-Number(renewal.reminderDays||30));const days=Math.round((remind.getTime()-today.getTime())/86400000);if(days<=horizonDays)reminders.push({id:"renewal-"+row.id,type:"Renewal",title:renewal.name||"Renewal",date:dayKey(remind),detail:"Expiry: "+renewal.expiryDate+(renewal.provider?" · "+renewal.provider:""),overdue:days<0,sourceId:row.id});}
      for(const row of dates){const item=decryptRecord(row.encrypted_data);if(!item.date)continue;let due=parseDate(item.date);if(item.recurrence==="yearly"||item.recurrence==="monthly"||item.recurrence==="weekly"){let guard=0;while(due<today&&guard++<120)due=shift(due,item.recurrence);}const days=Math.round((due.getTime()-today.getTime())/86400000);if(days<=horizonDays)reminders.push({id:"date-"+row.id,type:item.type==="appointment"?"Appointment":"Important date",title:item.title||"Important date",date:dayKey(due),detail:item.recurrence&&item.recurrence!=="none"?"Repeats "+item.recurrence:"",overdue:days<0,sourceId:row.id});}
      for(const row of tasks){const task=decryptRecord(row.encrypted_data);if(!task.dueDate||task.status==="done")continue;let due=parseDate(task.dueDate);const recurrence=task.recurrence||"none";const advance=(date:Date)=>{const next=new Date(date);if(recurrence==="daily")next.setUTCDate(next.getUTCDate()+1);else if(recurrence==="weekly")next.setUTCDate(next.getUTCDate()+7);else if(recurrence==="fortnightly")next.setUTCDate(next.getUTCDate()+14);else if(recurrence==="monthly")next.setUTCMonth(next.getUTCMonth()+1);else if(recurrence==="yearly")next.setUTCFullYear(next.getUTCFullYear()+1);return next;};let guard=0;if(recurrence!=="none")while(due<today&&guard++<500)due=advance(due);const reminder=new Date(due);reminder.setUTCDate(reminder.getUTCDate()-Number(task.reminderDays||0));const days=Math.round((reminder.getTime()-today.getTime())/86400000);if(days<=horizonDays)reminders.push({id:"task-"+row.id,type:"Task",title:task.title||"Task",date:dayKey(reminder),detail:[task.list==="household"?"Household":"Personal",task.priority&&task.priority!=="normal"?task.priority+" priority":"",task.assignedTo,recurrence!=="none"?"Repeats "+recurrence:""].filter(Boolean).join(" · "),overdue:days<0,sourceId:row.id});}
      reminders.sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title));respond(res,200,{reminders});return;
    }
    if(req.method==="GET"&&action==="profile"){
      const {rows:[row]}=await options.pool.query<{encrypted_data:string}>("SELECT encrypted_data FROM life_profiles WHERE owner_id=$1",[owner]);
      const profile=row?decryptProfile(row.encrypted_data,options.key,owner):emptyProfile;
      respond(res,200,{profile});return;
    }
    if(req.method==="PUT"&&action==="profile"){
      if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}
      const profile=validateProfile(await readBody(req));
      const encrypted=encryptProfile(profile,options.key,owner);
      await options.pool.query(`
        INSERT INTO life_profiles(owner_id,encrypted_data) VALUES($1,$2)
        ON CONFLICT(owner_id) DO UPDATE SET encrypted_data=EXCLUDED.encrypted_data,updated_at=now()
      `,[owner,encrypted]);
      respond(res,200,{profile,saved:true});return;
    }
    if(req.method==="GET"&&action==="documents"){
      const {rows}=await options.pool.query(`
        SELECT f.id,f.name,f.folder_id,
          COALESCE(latest.bytes,0)::text AS bytes,
          latest.updated_at AS updated_at,
          (ld.file_id IS NOT NULL) AS linked,COALESCE(ld.note,'') AS note,COALESCE(ld.category,'personal') AS category,COALESCE(ld.expiry_date::text,'') AS expiry_date
        FROM files f
        LEFT JOIN life_documents ld ON ld.owner_id=f.owner_id AND ld.file_id=f.id
        LEFT JOIN LATERAL (
          SELECT o.bytes,v.created_at AS updated_at
          FROM file_versions v JOIN storage_objects o ON o.owner_id=v.owner_id AND o.id=v.object_id
          WHERE v.owner_id=f.owner_id AND v.file_id=f.id
          ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 1
        ) latest ON true
        WHERE f.owner_id=$1 AND f.deleted_at IS NULL
          AND EXISTS(SELECT 1 FROM file_versions v WHERE v.owner_id=f.owner_id AND v.file_id=f.id)
        ORDER BY (ld.file_id IS NOT NULL) DESC,latest.updated_at DESC,f.name
        LIMIT 200
      `,[owner]);
      respond(res,200,{files:rows});return;
    }
    if((req.method==="POST"||req.method==="DELETE")&&action==="documents"){
      if(req.headers.origin!==options.origin){respond(res,403,{error:"Same-origin request required."});return;}
      if(req.method==="POST"){
        const body=await readBody(req),fileId=clean(body.fileId,64),note=clean(body.note,1000),category=clean(body.category,20),expiryDate=clean(body.expiryDate,10),categories=["personal","property","financial","medical","vehicle","household","legal","education","work","other"];if(!categories.includes(category)){respond(res,400,{error:"Choose a valid document category."});return;}if(expiryDate&&!validLifeDate(expiryDate)){respond(res,400,{error:"Enter a valid document expiry date."});return;}
        if(!uuidPattern.test(fileId)){respond(res,400,{error:"Choose a valid Drive file."});return;}
        const {rowCount}=await options.pool.query("SELECT 1 FROM files WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL",[owner,fileId]);
        if(!rowCount){respond(res,404,{error:"That Drive file is unavailable."});return;}
        await options.pool.query(`
          INSERT INTO life_documents(owner_id,file_id,note,category) VALUES($1,$2,$3,$4)
          ON CONFLICT(owner_id,file_id) DO UPDATE SET note=EXCLUDED.note,category=EXCLUDED.category
        `,[owner,fileId,note,category]);
        respond(res,200,{linked:true});return;
      }
      const query=new URL(req.url??"/",options.origin).searchParams,fileId=query.get("fileId")??"";
      if(!uuidPattern.test(fileId)){respond(res,400,{error:"Choose a valid Drive file."});return;}
      await options.pool.query("DELETE FROM life_documents WHERE owner_id=$1 AND file_id=$2",[owner,fileId]);
      respond(res,200,{linked:false});return;
    }
    if(req.method==="GET"&&action==="overview"){
      const [{rows:[profile]},{rows:[counts]},{rows:recent}] = await Promise.all([
        options.pool.query("SELECT encrypted_data FROM life_profiles WHERE owner_id=$1",[owner]),
        options.pool.query(`
          SELECT
            (SELECT count(*)::int FROM files WHERE owner_id=$1 AND deleted_at IS NULL) AS drive_files,
            (SELECT count(*)::int FROM life_documents WHERE owner_id=$1) AS life_documents
        `,[owner]),
        options.pool.query(`
          SELECT f.id,f.name,v.created_at AS updated_at
          FROM files f LEFT JOIN LATERAL (
            SELECT created_at FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id
            ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1
          ) v ON true
          WHERE f.owner_id=$1 AND f.deleted_at IS NULL
          ORDER BY v.created_at DESC LIMIT 5
        `,[owner])
      ]);
      let complete=false;
      if(profile?.encrypted_data){const value=decryptProfile(profile.encrypted_data,options.key,owner);complete=Boolean(value.fullName&&value.phone);}
      respond(res,200,{driveFiles:counts.drive_files,lifeDocuments:counts.life_documents,profileComplete:complete,recent});return;
    }
    respond(res,404,{error:"OneDock Life endpoint not found."});
  } catch(error) {
    const status=typeof error==="object"&&error!==null&&"status" in error&&typeof error.status==="number"?error.status:500;
    if(status>=500)console.error("OneDock Life request failed",error);
    respond(res,status,{error:status>=500?"OneDock Life is temporarily unavailable.":error instanceof Error?error.message:"Request failed."});
  }
}
