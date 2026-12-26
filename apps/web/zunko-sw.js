// Never cache authenticated pages, user files, API responses or payment data.
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET"||request.mode!=="navigate")return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  // <a download> to an API is a navigation. Intercepting it makes Chromium
  // save the response as a file named "null".
  if(url.pathname.startsWith("/api/"))return;
  if(request.destination&&request.destination!=="document")return;
  event.respondWith(fetch(request).catch(()=>new Response("<!doctype html><html lang='en'><meta name='viewport' content='width=device-width,initial-scale=1'><title>OneDock offline</title><main style='font:16px system-ui;padding:24px'><h1>OneDock is offline</h1><p>Reconnect to access your cloud files.</p><a href='/home'>Try again</a></main></html>",{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}})));
});
