import {createHmac} from "node:crypto";

/** STUN plus optional TURN credentials shared by Connect calls and meeting rooms. */
export function connectIceConfig():{status:number,body:Record<string,unknown>}{
 const urls=(process.env.TURN_URLS||"").split(",").map(v=>v.trim()).filter(Boolean);
 const iceServers:Record<string,unknown>[]=[{urls:["stun:stun.l.google.com:19302"]}];
 if(urls.length){
  const sharedSecret=process.env.TURN_SHARED_SECRET||"",staticUser=process.env.TURN_USERNAME||"",staticCredential=process.env.TURN_CREDENTIAL||"";
  if(sharedSecret){
   const expires=Math.floor(Date.now()/1000)+3600,username=expires+":"+(process.env.TURN_USERNAME_PREFIX||"onedock");
   const credential=createHmac("sha1",sharedSecret).update(username).digest("base64");
   iceServers.push({urls,username,credential});
  }else if(staticUser&&staticCredential)iceServers.push({urls,username:staticUser,credential:staticCredential});
  else return {status:503,body:{error:"TURN is not fully configured. Contact the OneDock administrator."}};
 }
 return {status:200,body:{iceServers,turnConfigured:urls.length>0,transportPolicy:process.env.TURN_REQUIRE_RELAY==="true"?"relay":"all"}};
}
