import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
import {applicationEntitlement,bundleEntitlements,type PremiumApplication} from "./entitlements.ts";
type DB=Pool|PoolClient;
export const accessFeatures=["drive.upload","drive.download","drive.sharing","drive.versions","music.artworkSize","music.homeCustomization","music.animatedArtwork","music.artworkColours","music.personalDashboard","photos.advancedEditing","photos.premiumTemplates","photos.bulkConversion","music.metadataLookup","music.metadataEdit","music.bulkMetadata","music.artwork","music.id3","music.filenameFormatting","music.numbering","music.biographies","music.conversions","music.radio","music.playlists","music.playlistMerge","music.playlistExport","music.playlistFolders","music.playlistColour","music.playlistBulk","music.playlistRecovery","music.playlistHistory","music.playlistArtwork","music.playlistSmart","music.playlistCollaboration","music.playlistVoting","music.playlistDeduplicate","music.playlistPlaybackSettings","music.playlistImport","music.discoveryRecommendations","music.similarArtists","music.similarSongs","music.rediscover","music.discoveryMixes","music.listeningMemories","office.changeTracking","office.customStyles","office.pivotSummaries","office.accountPalettes","backup.devices","backup.create","backup.restore","sync.devices","sync.folders","transfer.bytes","vault.access","videos.conversions","ai.requests"] as const;
export type AccessMode="free"|"limited"|"premium"|"disabled";
export async function accessPolicies(db:DB){
 const {rows}=await db.query<{key:string}>("SELECT key FROM feature_flags WHERE enabled AND key LIKE 'access:%'");
 return Object.fromEntries(accessFeatures.map(feature=>{const entry=rows.find(r=>r.key.startsWith("access:"+feature+":"));const parts=entry?.key.split(":");return [feature,{mode:parts?.[2]??defaultAccess(feature).mode,limit:parts?.[2]==="limited"?Number(parts[3]):entry?null:defaultAccess(feature).limit,period:entry?allowancePeriod(parts?.[4]):defaultAccess(feature).period,premiumLimit:parts?.[5]?Number(parts[5]):null}];}));
}
export async function saveAccessPolicy(db:PoolClient,body:Record<string,unknown>){
 const feature=String(body.feature),mode=String(body.mode);const period=body.period??"month";if(!["day","week","month"].includes(String(period)))throw new DriveError(400,"Invalid allowance period.");
 if(!accessFeatures.some(f=>f===feature)||!["free","limited","premium","disabled"].includes(mode)||mode==="limited"&&(!Number.isSafeInteger(body.limit)||Number(body.limit)<1))throw new DriveError(400,"Invalid feature access policy.");
 if(body.premiumLimit!=null&&(!Number.isSafeInteger(body.premiumLimit)||Number(body.premiumLimit)<1||mode!=="limited"))throw new DriveError(400,"Invalid Premium allowance.");
 await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",["access:"+feature]);
 await db.query("DELETE FROM feature_flags WHERE key LIKE $1",["access:"+feature+":%"]);
 await db.query("INSERT INTO feature_flags(key,enabled) VALUES($1,true)",["access:"+feature+":"+mode+(mode==="limited"?":"+body.limit+":"+period+(body.premiumLimit==null?"":":"+body.premiumLimit):"")]);
 return {ok:true};
}
export async function configuredAccess(db:DB,owner:string,feature:string){
 const {rows}=await db.query<{key:string|null;allowed:boolean|null;rules?:{plan_key:string;allowed:boolean;monthly_limit:string|null}[]}>(`
   SELECT f.key,o.allowed,(SELECT json_agg(json_build_object('plan_key',c.plan_key,'allowed',c.allowed,'monthly_limit',c.monthly_limit::text))
      FROM central_plan_features c JOIN central_subscription_plans p USING(service,plan_key)
      WHERE c.feature_key=$3 AND NOT p.draft AND c.service IN ('bundle','drive')) AS rules FROM (SELECT 1) seed
   LEFT JOIN feature_flags f ON f.enabled AND f.key LIKE $1
   LEFT JOIN account_feature_overrides o ON o.owner_id=$2 AND o.feature_key=$3`,
   ["access:"+feature+":%",owner,feature]);
 const defaults=defaultAccess(feature);
 const [, ,mode,limit,rawPeriod,premiumLimit]=rows[0]?.key?rows[0].key.split(":"):["","",defaults.mode,String(defaults.limit),defaults.period];
 const period=allowancePeriod(rawPeriod);
 if(mode==="disabled" || rows[0]?.allowed===false)return {allowed:false,limit:null,period,mode:"disabled"};
 if(rows[0]?.allowed===true)return {allowed:true,limit:null,period,mode:"free"};
 if(rows[0]?.rules?.length){
   const bundles=await bundleEntitlements(db,owner);
   const drivePlans=feature.startsWith("drive.")||feature==="transfer.bytes"
     ? await db.query<{plan_key:string;status:string}>("SELECT plan_key,status FROM central_subscription_state WHERE owner_id=$1 AND service='drive' AND status IN ('active','trialing')",[owner])
     : {rows:[] as {plan_key:string;status:string}[]};
   const tiers=new Set([...bundles.map(b=>b.plan_key),...drivePlans.rows.map(p=>p.plan_key)]);
   const app=feature==="transfer.bytes"?"drive":feature.split(".")[0];
   if(!tiers.size&&["office","photos"].includes(app)&&(await applicationEntitlement(db,owner,app as PremiumApplication)).premium)
     tiers.add("premium");
   if(!tiers.size)tiers.add("free");
   const matched=rows[0].rules.filter(r=>tiers.has(r.plan_key));
   if(matched.length){
     const grants=matched.filter(r=>r.allowed);
     const limit=!grants.length||grants.some(r=>r.monthly_limit===null)?null:Math.max(...grants.map(r=>Number(r.monthly_limit)));
     return {allowed:!!grants.length,limit,period:"month" as const,mode:!grants.length?"disabled":limit===null?"free":"limited"};
   }
 }
 if(mode==="legacy")return {allowed:true,limit:null,period};

 if(mode==="free")return {allowed:true,limit:null,period};
 const app=feature==="transfer.bytes"?"drive":feature.split(".")[0];
 const premium=app==="drive"
   ? [...(await bundleEntitlements(db,owner)).map(r=>r.plan_key),...(await db.query<{plan_key:string}>("SELECT plan_key FROM central_subscription_state WHERE owner_id=$1 AND service='drive' AND status IN ('active','trialing')",[owner])).rows.map(r=>r.plan_key)].some(key=>key==="premium"||key==="premium500"||key.startsWith("ultimate"))
   : (await applicationEntitlement(db,owner,app as PremiumApplication)).premium;
 return {allowed:mode==="limited"||premium,limit:mode==="limited"?(premium?(premiumLimit?Number(premiumLimit):null):Number(limit)):null,period};
}

export function endpointFeature(action:string,method:string|undefined){
 const map:Record<string,string>={"drive/download":"drive.download","drive/share":"drive.sharing","drive/versions":"drive.versions","drive/restore-version":"drive.versions","drive/musicbrainz":"music.metadataLookup","drive/playlist":"music.playlists","drive/playlists":"music.playlists","drive/radio-library":"music.radio","backup/create":"backup.create","backup/restore":"backup.restore","backup/recovery-restore":"backup.restore",};
 
 if(action.startsWith("vault/")&&!["vault/state","vault/list"].includes(action))return "vault.access";
 return map[action]??null;
}
export async function enforceConfiguredAccess(db:DB,owner:string,feature:string,units=1){
 const policy=await configuredAccess(db,owner,feature);
 if(!policy)return;
 if(!policy.allowed)throw new DriveError(403,"Feature unavailable on your plan.");
 if(policy.limit===null)return;
 if(!Number.isSafeInteger(units)||units<1)throw new DriveError(400,"Invalid usage amount.");
 const result=await db.query("INSERT INTO central_feature_usage(owner_id,feature_key,period,used) SELECT $1,$2,date_trunc($5,now() AT TIME ZONE 'UTC')::date,$3::bigint WHERE $3::bigint<=$4::bigint ON CONFLICT(owner_id,feature_key,period) DO UPDATE SET used=central_feature_usage.used+EXCLUDED.used WHERE central_feature_usage.used+EXCLUDED.used<=$4::bigint RETURNING used",[owner,usageKey(feature,policy.period),units,policy.limit,policy.period]);
 if(!result.rowCount)throw new DriveError(409,"Feature allowance reached.");
}

export function allowancePeriod(value:unknown):"day"|"week"|"month"{return value==="day"||value==="week"?value:"month";}
export function usageKey(feature:string,period:"day"|"week"|"month"){return period==="month"?feature:feature+":"+period;}

function defaultAccess(feature:string):{mode:AccessMode;limit:number|null;period:"day"|"week"|"month"}{if(feature==="photos.creativeStudio")return {mode:"limited",limit:3,period:"day"};const limited:Record<string,number>={"music.discoveryRecommendations":30,"music.similarArtists":30,"music.similarSongs":50,"music.artworkSize":1,"music.homeCustomization":1,"music.animatedArtwork":1,"music.artworkColours":1,"music.metadataLookup":30,"music.artwork":5,"music.id3":3,"music.biographies":10,"music.playlistMerge":5,"music.playlistExport":5,"music.playlistFolders":5,"music.playlistColour":5,"music.playlistRecovery":5,"music.playlistArtwork":5,"music.playlistImport":5,"music.playlistDeduplicate":5,"music.playlistCollaboration":5};if(limited[feature])return {mode:"limited",limit:limited[feature],period:"day"};return {mode:["music.rediscover","music.discoveryMixes","music.listeningMemories","music.playlistSmart","music.playlistVoting","music.playlistPlaybackSettings","music.personalDashboard","music.playlistBulk","music.playlistHistory","music.bulkMetadata","music.filenameFormatting","photos.advancedEditing","photos.premiumTemplates","photos.creativeStudio","photos.bulkConversion","office.changeTracking","office.customStyles","office.pivotSummaries","office.accountPalettes"].includes(feature)?"premium":"free",limit:null,period:"month"};}

export async function checkConfiguredAccess(db:DB,owner:string,feature:string){const policy=await configuredAccess(db,owner,feature);if(policy&&!policy.allowed)throw new DriveError(403,"Feature unavailable on your plan.");}
