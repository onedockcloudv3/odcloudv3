import {createHash, randomBytes} from "node:crypto";
import type {IncomingMessage, ServerResponse} from "node:http";
import type {AccountOptions} from "./accounts.ts";
import {requestSessionHash} from "./accounts.ts";

type Identity = {ownerId:string|null; guestId:string|null; guestToken:string|null};
type Body = {message?:unknown; conversationId?:unknown};

const guestCookie="chase_guest";
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const json=(res:ServerResponse,status:number,value:unknown)=>{
  res.statusCode=status;
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  res.end(JSON.stringify(value));
};
const cookieValue=(req:IncomingMessage,name:string)=>{
  const prefix=name+"=";
  return req.headers.cookie?.split(";").map(x=>x.trim()).find(x=>x.startsWith(prefix))?.slice(prefix.length)??"";
};
async function readJson(req:IncomingMessage):Promise<Body>{
  if(req.headers["content-type"]?.split(";")[0]!=="application/json")throw new Error("Expected JSON.");
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req){
    const b=Buffer.from(chunk);size+=b.length;
    if(size>12000)throw new Error("Request too large.");
    chunks.push(b);
  }
  const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid request.");
  return value as Body;
}
async function identity(req:IncomingMessage,options:AccountOptions):Promise<Identity>{
  const sessionHash=requestSessionHash(req,options.origin);
  if(sessionHash){
    const result=await options.pool.query<{id:string}>(
      "SELECT users.id FROM users JOIN sessions ON sessions.owner_id=users.id WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL",
      [sessionHash]);
    if(result.rows[0])return {ownerId:result.rows[0].id,guestId:null,guestToken:null};
  }
  let guestToken=cookieValue(req,guestCookie);
  if(!/^[A-Za-z0-9_-]{40,64}$/.test(guestToken))guestToken=randomBytes(32).toString("base64url");
  const tokenHash=hash(guestToken);
  const result=await options.pool.query<{id:string}>(
    "INSERT INTO chase_guest_sessions(token_hash,expires_at) VALUES($1,now()+interval '7 days') ON CONFLICT(token_hash) DO UPDATE SET last_seen_at=now(),expires_at=EXCLUDED.expires_at RETURNING id",
    [tokenHash]);
  return {ownerId:null,guestId:result.rows[0].id,guestToken};
}
function setGuestCookie(res:ServerResponse,options:AccountOptions,identity:Identity){
  if(!identity.guestToken)return;
  res.setHeader("Set-Cookie",guestCookie+"="+identity.guestToken+"; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800"+(options.origin.startsWith("https:")?"; Secure":""));
}
export async function handleChaseRequest(req:IncomingMessage,res:ServerResponse,options?:AccountOptions){
  const url=new URL(req.url??"/","http://localhost");
  const path=url.pathname;
  if(req.method==="GET"&&path==="/api/chase/status"){
    return json(res,200,{enabled:Boolean(options?.pool),mode:"instant",text:true,voice:false,integrations:false});
  }
  if(!options?.pool)return json(res,503,{error:"Chase is not available yet."});
  const origin=req.headers.origin;
  if(origin&&origin!==options.origin)return json(res,403,{error:"Request origin not permitted."});
  if(req.method==="POST"&&path==="/api/chase/chat"){
    let body:Body;
    try{body=await readJson(req);}catch(e){return json(res,400,{error:e instanceof Error?e.message:"Invalid request."});}
    const message=typeof body.message==="string"?body.message.trim():"";
    if(!message||message.length>4000)return json(res,400,{error:"Enter a message of up to 4,000 characters."});
    try{
      const who=await identity(req,options);setGuestCookie(res,options,who);
      const limit=who.ownerId?100:20;
      const count=await options.pool.query<{count:string}>(`SELECT count(*)::text AS count FROM chase_messages m JOIN chase_conversations c ON c.id=m.conversation_id WHERE m.role='user' AND m.created_at>now()-interval '1 hour' AND ${who.ownerId?"c.owner_id=$1":"c.guest_session_id=$1"}`,[who.ownerId??who.guestId]);
      if(Number(count.rows[0]?.count??0)>=limit)return json(res,429,{error:"You've reached the current hourly message limit."});
      let conversationId=typeof body.conversationId==="string"?body.conversationId:"";
      if(conversationId){
        const found=await options.pool.query("SELECT id FROM chase_conversations WHERE id=$1 AND "+(who.ownerId?"owner_id=$2":"guest_session_id=$2"),[conversationId,who.ownerId??who.guestId]);
        if(!found.rowCount)return json(res,404,{error:"Conversation not found."});
      }else{
        const created=await options.pool.query<{id:string}>(`INSERT INTO chase_conversations(${who.ownerId?"owner_id":"guest_session_id"}) VALUES($1) RETURNING id`,[who.ownerId??who.guestId]);
        conversationId=created.rows[0].id;
      }
      await options.pool.query("INSERT INTO chase_messages(conversation_id,role,content) VALUES($1,'user',$2)",[conversationId,message]);
      await options.pool.query("UPDATE chase_conversations SET title=CASE WHEN title='New conversation' THEN $2 ELSE title END,updated_at=now() WHERE id=$1",[conversationId,message.slice(0,80)]);
      const entries=await options.pool.query<{intent:string;phrases:string[];answer:string;priority:number}>(
        "SELECT intent,phrases,answer,priority FROM chase_knowledge_entries WHERE batch IN ('A','B','C','D','E','F','G','H','I','J','K') AND enabled=true ORDER BY priority ASC");
      const normalize=(value:string)=>value.toLowerCase().normalize("NFKD").replace(/[’']/g,"").replace(/[^a-z0-9\s]/g," ").replace(/\s+/g," ").trim();
      const stopWords=new Set(["a","an","and","are","can","do","does","for","how","i","in","is","it","me","my","of","on","or","the","there","to","what","whats","when","where","which","with","you","your","much","many","much","have","get","got","be"]);
      const tokens=(value:string)=>[...new Set(normalize(value).split(" ").filter(word=>word.length>1&&!stopWords.has(word)))];
      const normalized=normalize(message);
      const messageTokens=tokens(message);
      const bigrams=(words:string[])=>words.slice(0,-1).map((word,index)=>word+" "+words[index+1]);
      let matched:{answer:string;score:number;priority:number}|null=null;
      for(const entry of entries.rows){
        for(const phrase of entry.phrases??[]){
          const candidate=normalize(phrase);
          const candidateTokens=tokens(phrase);
          let score=0;
          if(normalized===candidate) score=120+candidate.length/100;
          else if(normalized.startsWith(candidate+" ")||normalized.endsWith(" "+candidate)||normalized.includes(" "+candidate+" ")) score=95+candidate.length/100;
          else {
            const shared=messageTokens.filter(word=>candidateTokens.includes(word));
            const coverage=shared.length/Math.max(1,candidateTokens.length);
            const queryCoverage=shared.length/Math.max(1,messageTokens.length);
            const sharedBigrams=bigrams(messageTokens).filter(pair=>bigrams(candidateTokens).includes(pair)).length;
            if(shared.length>=2){
              score=35+(coverage*28)+(queryCoverage*18)+(sharedBigrams*8);
              if(messageTokens.length===1&&candidateTokens.includes(messageTokens[0])) score=0;
              if(coverage<0.5&&queryCoverage<0.65) score=0;
            } else if(shared.length===1&&messageTokens.length===1&&candidateTokens.length===1&&candidateTokens[0]===messageTokens[0]) {
              score=0;
            }
          }
          if(score>=48&&(!matched||score>matched.score||score===matched.score&&entry.priority<matched.priority))
            matched={answer:entry.answer,score,priority:entry.priority};
        }
      }
      const reply=matched?.answer??"I’m not quite sure about that one yet, but I’d still like to help. Try asking me about OneDock, or tell me a little more about what you’re trying to do.";
      await options.pool.query("INSERT INTO chase_messages(conversation_id,role,content,model) VALUES($1,'assistant',$2,'chase-instant-c')",[conversationId,reply]);
      return json(res,200,{conversationId,reply,mode:"instant"});

    }catch(error){
      console.error("Chase request failed.",error instanceof Error?error.message:"unknown");
      return json(res,503,{error:"Chase is temporarily unavailable. Please try again."});
    }
  }
  if(req.method==="GET"&&path==="/api/chase/conversations"){
    try{
      const who=await identity(req,options);setGuestCookie(res,options,who);
      const rows=await options.pool.query("SELECT id,title,created_at,updated_at FROM chase_conversations WHERE "+(who.ownerId?"owner_id=$1":"guest_session_id=$1")+" ORDER BY updated_at DESC LIMIT 25",[who.ownerId??who.guestId]);
      return json(res,200,{conversations:rows.rows});
    }catch{return json(res,503,{error:"Conversation history unavailable."});}
  }
  const match=/^\/api\/chase\/conversations\/([0-9a-f-]{36})$/.exec(path);
  if(match&&req.method==="DELETE"){
    try{
      const who=await identity(req,options);
      const result=await options.pool.query("DELETE FROM chase_conversations WHERE id=$1 AND "+(who.ownerId?"owner_id=$2":"guest_session_id=$2"),[match[1],who.ownerId??who.guestId]);
      return json(res,result.rowCount?200:404,result.rowCount?{deleted:true}:{error:"Conversation not found."});
    }catch{return json(res,503,{error:"Unable to delete conversation."});}
  }
  if(req.method==="POST"&&path==="/api/chase/voice/session")return json(res,501,{error:"Voice is planned but not enabled in this foundation release."});
  return json(res,404,{error:"Not found."});
}
