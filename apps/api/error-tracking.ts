type SentryDsn = {publicKey:string; host:string; projectId:string};

function parseDsn(value:string):SentryDsn|null {
  try {
    const url=new URL(value);
    const publicKey=decodeURIComponent(url.username);
    const projectId=url.pathname.split("/").filter(Boolean).at(-1)??"";
    if(!["https:","http:"].includes(url.protocol)||!publicKey||!projectId||!url.hostname)return null;
    return {publicKey,host:url.origin,projectId};
  } catch { return null; }
}

function clean(value:string,limit:number) {
  return value.replace(/[\r\n\t]+/g," ").slice(0,limit);
}

export function sentryEnabled() {
  return Boolean(parseDsn(process.env.SENTRY_DSN??""));
}

export function captureException(error:unknown, context:Record<string,unknown>={}) {
  const dsn=parseDsn(process.env.SENTRY_DSN??"");
  if(!dsn)return;
  const exception=error instanceof Error?error:new Error(String(error));
  const eventId=Array.from({length:32},()=>Math.floor(Math.random()*16).toString(16)).join("");
  const event={
    event_id:eventId,
    timestamp:new Date().toISOString(),
    platform:"node",
    level:"error",
    environment:clean(process.env.SENTRY_ENVIRONMENT??process.env.NODE_ENV??"production",40),
    release:clean(process.env.SENTRY_RELEASE??"",100)||undefined,
    exception:{values:[{type:clean(exception.name||"Error",100),value:clean(exception.message||"Unknown error",1000),stacktrace:exception.stack?{frames:exception.stack.split("\n").slice(1,30).reverse().map(line=>({filename:clean(line,300)}))}:undefined}]},
    tags:Object.fromEntries(Object.entries(context).filter(([key,value])=>/^[a-zA-Z0-9_.-]{1,32}$/.test(key)&&typeof value==="string").slice(0,10).map(([key,value])=>[key,clean(String(value),100)]))
  };
  const envelope=JSON.stringify({event_id:eventId,sent_at:new Date().toISOString(),dsn:process.env.SENTRY_DSN})+"\n"+
    JSON.stringify({type:"event",content_type:"application/json"})+"\n"+JSON.stringify(event);
  const endpoint=dsn.host+"/api/"+encodeURIComponent(dsn.projectId)+"/envelope/?sentry_key="+encodeURIComponent(dsn.publicKey)+"&sentry_version=7";
  void fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/x-sentry-envelope"},body:envelope,signal:AbortSignal.timeout(3000)})
    .then(response=>{if(!response.ok)console.warn("Sentry event delivery failed.",response.status);else if(context.source==="connectivity-test")console.info("Sentry connectivity test event accepted.",{eventId});})
    .catch(()=>console.warn("Sentry event delivery failed."));
}

export function initializeErrorTracking() {
  if(!sentryEnabled()) {
    console.info("Sentry error tracking is not configured; set SENTRY_DSN to enable it.");
    return;
  }
  console.info("Sentry error tracking enabled.",{
    environment:process.env.SENTRY_ENVIRONMENT??process.env.NODE_ENV??"production",
    release:process.env.SENTRY_RELEASE??"unversioned"
  });
  process.on("uncaughtExceptionMonitor",error=>captureException(error,{source:"uncaughtException"}));
  process.on("unhandledRejection",reason=>captureException(reason,{source:"unhandledRejection"}));
  if(process.env.SENTRY_TEST_ON_START==="true") {
    captureException(new Error("OneDock Sentry connectivity test"),{source:"connectivity-test",test:"true"});
    console.info("OneDock Sentry connectivity test event queued.");
  }
}
