const premiumFeatureGroups=()=>[["Convert",[["Browser-based format conversion","Included","Included"],["Video conversion, compression, GIFs, thumbnails and audio extraction","—","Included"],["Files per batch","10","25"],["Total input per batch","100 MiB","200 MiB"],["JPG, PNG, WebP and BMP input limit","50 MiB","100 MiB"],["Other file and output limits","50 MiB","50 MiB"],["Account conversion history and Drive integration","Included","Included"],["Saved conversion presets","—","20"]]],["Drive",[["Cloud storage","DYNAMIC_FREE","DYNAMIC_PREMIUM"],["File and folder uploads","Included","Included"],["Folder creation and rename","Included","Included"],["Move, copy and delete files","Included","Included"],["Grid and list views","Included","Included"],["File sorting and filters","Included","Included"],["Search by name, type and date","Included","Included"],["Image, video and document previews","Included","Included"],["File download","Included","Included"],["Share links and link revocation","Included","Included"],["File version history and recovery","Included","Included"],["Trash, restore and permanent deletion","Included","Included"],["Automatic trash retention","Included","Included"],["Office file opening preferences","Included","Included"],["Queued uploads and progress","Included","Included"]]],["Office Writer",[["Create and edit documents","Included","Included"],["Import and export Word documents","Included","Included"],["Text formatting and alignment","Included","Included"],["Paragraphs, lists and headings","Included","Included"],["Tables and images","Included","Included"],["Save to Drive","Included","Included"],["Templates and document recovery","Included","Included"],["Change tracking and review","—","Included"],["Custom document styles","—","Included"]]],["Office Sheets",[["Create and edit spreadsheets","Included","Included"],["Import and export Excel and CSV","Included","Included"],["Spreadsheet formulas","Included","Included"],["Cell formatting","Included","Included"],["Sheet management","Included","Included"],["Tables and data editing","Included","Included"],["Save to Drive","Included","Included"],["Pivot summaries","—","Included"]]],["Office Slides",[["Create and edit presentations","Included","Included"],["Import and export PowerPoint","Included","Included"],["Slide layouts","Included","Included"],["Text and image editing","Included","Included"],["Presentation playback","Included","Included"],["Save to Drive","Included","Included"],["Account colour palettes","—","Included"]]],["Office Suite",[["Document version history","10 versions","100 versions"],["Office home and recent documents","Included","Included"],["Office templates","Included","Included"],["Offline document editing and sync","Included","Included"],["File import progress","Included","Included"]]],["PDF editor",[["Open PDFs","Included","Included"],["Rotate, reorder and delete pages","Included","Included"],["Place text on pages","Included","Included"],["Download edited PDFs","Included","Included"]]],["Forms",[["Registration forms","Included","Included"],["Surveys and quizzes","Included","Included"],["Add questions and save drafts","Included","Included"],["Publish and share forms","Included","Included"],["Close responses","Included","Included"],["Response workbooks","Included","Included"]]],["Notes",[["Create notebooks and notes","Included","Included"],["Search notes","Included","Included"],["Meeting and research templates","Included","Included"],["Checklist items","Included","Included"],["Sections and linked Drive files","Included","Included"],["Save, trash and restore notes","Included","Included"]]],["Photos",[["Photo and video library","Included","Included"],["Upload and download photos","Included","Included"],["Basic image editing","Included","Included"],["Albums and album covers","Included","Included"],["Favourites and tags","Included","Included"],["Photo sharing","Included","Included"],["Smart albums","Included","Included"],["Camera metadata","Included","Included"],["Recently viewed","Included","Included"],["Photo trash and recovery","Included","Included"],["Advanced photo editing","—","Included"],["AI photo tools","—","Included"],["Bulk conversion","—","Included"],["Advanced photo search","—","Included"],["Storage optimisation","—","Included"]]],["Creative Studio",[["Creative Studio entitlement","Limited creative tools","Full creative tools"],["Photo collage creator","Limited allowance","Included"],["Photo book designer","—","Included"],["Greeting card designer","Limited allowance","Included"],["Calendar designer","Limited allowance","Included"],["Social media image creator","Limited allowance","Included"],["Creative templates library","Limited selection","Full library"],["Save creative projects to Drive","Limited allowance","Included"],["Poster designer","—","Included"],["Animated photograph creator","Limited allowance","Included"],["GIF creator","Limited allowance","Included"],["Video montage creator","—","Included"],["Passport photograph creator","Limited allowance","Included"],["Print-ready exports","—","Included"]]],["Music",[["Music conversion limits","Not published","Not published"],["Audio playback","Included","Included"],["Play/pause, seek and volume","Included","Included"],["Floating player and queue","Included","Included"],["Playlists","Included","Included"],["Album and artist browsing","Included","Included"],["Music search","Included","Included"],["Recently played and listening history","Included","Included"],["Popular tracks and discovery","Included","Included"],["Track metadata management","Included","Included"]]],["Radio",[["Internet radio directory","Included","Included"],["Station search","Included","Included"],["Station playback","Included","Included"],["Radio favourites","Included","Included"],["Recent stations","Included","Included"]]],["Videos",[["Video conversion limits","Not published","Not published"],["Video library","Included","Included"],["Video playback and queue","Included","Included"],["Playback progress","Included","Included"],["Previous and next video","Included","Included"],["Video file preview","Included","Included"]]],["Vault",[["Encrypted Vault","Included","Included"],["Passphrase unlock","Included","Included"],["Encrypted file uploads","Included","Included"],["Secret and password storage","Included","Included"],["Reveal and copy secrets","Included","Included"],["Vault file sorting","Included","Included"]]],["Transfer",[["Premium transfer allowance","Not published","Not published"],["Create file transfer links","Included","Included"],["Upload to Drive","Included","Included"],["Transfer expiration (1 hour–30 days)","Included","Included"],["Transfer history and management","Included","Included"]]],["Backup",[["Premium device limit","Not published","Not published"],["Device and backup management","Included","Included"],["Backup retention settings","Included","Included"],["Recovery points","Included","Included"],["Restore selected files","Included","Included"],["Restore a full backup to Drive","Included","Included"]]],["Sync and desktop",[["Premium device limit","Not published","Not published"],["Windows Drive installer","Included","Included"],["Desktop Office installer","Included","Included"],["Folder synchronisation","Included","Included"],["Offline files","Included","Included"]]],["AI",[["Dedicated AI request allowance","Not published","Not published"]]],["Account and security",[["Profile and username","Included","Included"],["Change email and password","Included","Included"],["Two-factor authentication","Included","Included"],["Connected device management","Included","Included"],["Billing and subscription history","Included","Included"]]]];
const heading = document.querySelector("h1");
const description = document.querySelector("#description");
const content = document.querySelector("#content");
const message = document.querySelector("#message");
const next = new URLSearchParams(location.search).get("next");
const referralCode = (new URLSearchParams(location.search).get("ref") || "").toUpperCase();
const officeRoutes = ["/addons", "/sync", "/business", "/admin", "/backup", "/transfer", "/office", "/office/writer", "/office/sheets", "/office/slides", "/office/forms", "/office/notes", "/office/accept", "/student/portal", "/api/account/companion/authorize"];
const destination = next?.split(/[?#]/)[0];
const nextView = ["music", "videos", "photos"].includes(next) ? next : null;

const fullName = '<label class="auth-field"><span class="auth-field-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 3.4-6 8-6s7.2 2 8 6"/></svg></span><span class="auth-field-label">Full Name</span><input name="name" autocomplete="name" maxlength="80" required placeholder="Full Name"></label>';
const email = '<label class="auth-field"><span class="auth-field-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg></span><span class="auth-field-label">Email Address</span><input name="email" type="email" autocomplete="username" required maxlength="254" placeholder="Email Address"></label>';
const emailHelp = '<p class="auth-help">Enter a valid email address, including the @ symbol (for example, name@example.com). We’ll send your verification link to this address.</p>';
function passwordInput(newValue, name = "password", label = newValue ? "Password" : "Password") {
  const id = name === "confirm_password" ? "confirm-account-password" : newValue ? "new-account-password" : "account-password";
  return `<div class="auth-field auth-password-field"><span class="auth-field-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></span><label class="auth-field-label" for="${id}">${label}</label>
    <input id="${id}" name="${name}" type="password" autocomplete="${newValue ? "new-password" : "current-password"}" ${newValue ? 'minlength="12"' : ""} required placeholder="${label}">
    <button class="password-toggle" type="button" aria-label="Show password" aria-controls="${id}">Show</button></div>`;
}

const currentPassword = passwordInput(false);
const confirmPassword = passwordInput(false, "password", "Current password");
const identifier = '<label class="auth-field"><span class="auth-field-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg></span><span class="auth-field-label">Email address</span><input name="identifier" autocomplete="username" autocapitalize="none" required maxlength="254" placeholder="Email address"></label>';
const newPassword = passwordInput(true);
const code = '<label>Authenticator code<input name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>';

content.addEventListener("click", event => {
  const button = event.target.closest(".password-toggle");
  if (!button) return;
  const input = document.getElementById(button.getAttribute("aria-controls"));
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  button.textContent = show ? "Hide" : "Show";
  button.setAttribute("aria-label", show ? "Hide password" : "Show password");
});

function notice(text, error = false) {
  message.textContent = text;
  message.dataset.error = error;
}

function screen(title, detail, markup) {
  document.body.classList.remove("account-settings","storage-settings","checkout-settings","sync-settings");
  heading.textContent = title;
  description.textContent = detail;
  content.innerHTML = markup;
  notice("");
  heading.focus();
}

async function request(action, fields) {
  const options=fields?{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify(fields),
  }:{};
  const sessionRequest = action === "session";
  const sessionController = sessionRequest ? new AbortController() : null;
  const sessionTimeout = sessionController ? setTimeout(() => sessionController.abort(), 12000) : null;
  let response;
  let data;
  try {
    response=await fetch("/api/account/"+action,{
      ...options,credentials:"same-origin",cache:"no-store",
      ...(sessionController ? {signal:sessionController.signal} : {}),
    });
    // Keep the session deadline active until the response body has been read.
    // fetch() can resolve on headers while response.json() is still stalled.
    data = await response.json();
  } finally {
    if (sessionTimeout) clearTimeout(sessionTimeout);
  }
  if (!response.ok) {
    const error = new Error(data.error);
    error.status = response.status;
    throw error;
  }
  return data;
}

function form(fields, label) {
  return `<form class="auth-form">${fields}<button type="submit">${label}</button></form>`;
}

function navigation(items) {
  return '<div class="links">' + items.map(([id, label]) =>
    `<button type="button" id="${id}">${label}</button>`).join("") + "</div>";
}

function bindButton(id, action) {
  const button = document.getElementById(id);
  if (!button) return false;
  button.addEventListener("click", action);
  return true;
}

function submit(action, selector = "form") {
  const target = content.querySelector(selector);
  if (!target) return false;
  target.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    for (const button of content.querySelectorAll("button")) button.disabled = true;
    notice("");
    try {
      await action(fields, form);
    } catch (error) {
      notice(error.message || "Please try again.", true);
    } finally {
      for (const button of content.querySelectorAll("button")) button.disabled = false;
    }
  });
  return true;
}

function showLogin() {
  document.body.classList.add("account-auth");
  screen("Sign In", "Access your OneDock account.",
    form(identifier + currentPassword, "Sign In") +
    '<div class="auth-forgot"><button type="button" id="forgot">Forgot password?</button></div>' +
    '<div class="auth-divider"><span>or</span></div>' +
    '<div class="auth-switch">New to OneDock? <button type="button" id="register">Register Free</button></div>');
  bindButton("register", () => showEmailForm("register"));
  bindButton("forgot", () => showEmailForm("forgot"));
  submit(async (fields, currentForm) => {
    const result = await request("login", fields);
    if (result.twoFactorRequired) {
      if (!currentForm.elements.code) {
        currentForm.querySelector("button[type=submit]").insertAdjacentHTML("beforebegin", code);
      }
      notice("Enter the six-digit code from your authenticator app.");
      currentForm.elements.code.focus();
      return;
    }
    await showSession(true);
  });
}

function showEmailForm(action) {
  const registering = action === "register";
  document.body.classList.add("account-auth");
  screen(registering ? "Create your account" : "Forgot password?", registering ? "Join OneDock today and get 20 GB of free storage." : "Enter the email address you use for OneDock.",
    form((registering ? fullName : "") + email + (registering ? emailHelp + ( /^[A-F0-9]{10}$/.test(referralCode) ? '<input type="hidden" name="referralCode" value="' + referralCode + '">' : "") : ""), registering ? "Register Free" : "Send reset link") +
    '<div class="auth-divider"><span>or</span></div>' +
    '<div class="auth-switch">Already have an account? <button type="button" id="signin">Sign In</button></div>');
  bindButton("signin", showLogin);
  submit(async fields => {
    if (!registering && next === "/admin") fields.next = "/admin";
    if (registering && next === "/student/portal") fields.next = "/student/portal";
    if (registering && next && destination === "/office/accept" && /^\/office\/accept#token=[a-f0-9]{64}$/.test(next)) fields.next = next;
    await request(action, fields);
    const detail = registering
      ? "If this address can be registered, we’ll send a verification link."
      : "If an account uses this address, we’ll send a password reset link.";
    screen("Check your email", detail + " If nothing arrives, check spam or request a new link.",
      '<div class="auth-divider"><span>or</span></div><div class="auth-switch"><button type="button" id="retry-email">Request another link</button> <button type="button" id="signin">Sign In</button></div>');
    bindButton("retry-email", () => {
      showEmailForm(action);
      content.querySelector("input[name=email]").value = fields.email;
    });
    bindButton("signin", showLogin);
  });
}

function showRedemption(action, token) {
  const verifying = action === "verify";
  document.body.classList.add("account-auth");
  const confirmNewPassword = passwordInput(true, "confirm_password", "Confirm Password");
  screen(verifying ? "Create your account" : "Set a new password", verifying ? "Your email is verified. Choose a password of at least 12 characters to finish creating your OneDock account. You do not need to include an @ symbol." : "Choose a password of at least 12 characters. An @ symbol is not required.",
    form(newPassword + confirmNewPassword, verifying ? "Register Free" : "Save new password") +
    '<div class="auth-divider"><span>or</span></div><div class="auth-switch"><button type="button" id="signin">Back to Sign In</button></div>');
  bindButton("signin", showLogin);
  submit(async fields => {
    if(fields.password!==fields.confirm_password)throw new Error("Your passwords do not match.");
    delete fields.confirm_password;
    await request(action, {...fields, token});
    showLogin();
    notice(verifying ? "Email verified. You can now sign in." : "Password updated. Sign in with your new password.");
  });
}

function renderService(container, service) {
  const card = document.createElement("li");
  const title = document.createElement("h3");
  const status = document.createElement("p");
  const link = document.createElement("a");
  title.textContent = "OneDock " + service.name;
  status.textContent = service.url ? service.key === "music" ? "Included with Drive" : "Included with your account" : "On the roadmap";
  link.href = service.url ?? service.infoUrl;
  link.textContent = service.url ? "Open " + service.name : "About " + service.name;
  card.append(title, status);
  for (const subscription of service.subscriptions) {
    const plan = document.createElement("p");
    plan.className = "service-plan";
    plan.textContent = subscription.planId + " · " + subscription.status;
    card.append(plan);
  }
  card.append(link);
  container.append(card);
}

async function loadServices(status, subscriptions, catalog) {
  try {
    const [{services, administrator}, membership, quota, catalogue] = await Promise.all([request("services"),request("subscriptions"),request("drive/usage").catch(()=>null),request("bundle-plans").catch(()=>({plans:[]}))]);
    if (administrator && !document.getElementById("admin-console-link")) {
      const link = document.createElement("a");
      link.id = "admin-console-link";
      link.href = "/admin";
      link.textContent = "Open OneDock Admin";
      catalog.before(link);
    }
    const subscribed = services.filter(service => service.key!=="office"&&service.key!=="docs"&&service.subscriptions.length);
    const plans=membership.bundlePlans||[];
    const active=membership.subscriptions.filter(x=>["active","trialing"].includes(x.status));
    status.textContent=plans.length?"Your membership is active.":active.length?"Your subscription is active.":"No active subscription recorded.";
    const summary=document.createElement("section");summary.className="settings-card";summary.style.cssText="grid-column:1/-1;padding:20px;margin:12px 0";
    const add=(tag,value,host=summary)=>{const e=document.createElement(tag);e.textContent=value;host.append(e);return e;};
    const names=plans.map(key=>catalogue.plans.find(p=>p.plan_key===key)?.name||key);
    add("h2",names.length?"Your membership: "+names.join(", "):"Your account access");
    if(plans.includes("premium")){const img=document.createElement("img");img.src="/onedock-premium.svg";img.alt="OneDock Premium";img.style.cssText="width:160px;max-width:100%;height:auto;border-radius:8px";summary.prepend(img);}
    if(quota){const fmt=n=>(Number(n)/1024**3).toLocaleString("en-GB",{maximumFractionDigits:2})+" GiB";add("p",fmt(quota.used_bytes)+" used of "+fmt(quota.limit_bytes));const meter=add("progress","");meter.max=Math.max(1,Number(quota.limit_bytes));meter.value=Math.min(meter.max,Number(quota.used_bytes));meter.setAttribute("aria-label","Storage usage");}
    for(const record of active.filter(x=>x.service!=="office"&&(x.service!=="bundle"||plans.includes(x.plan))))add("p",applicationLabel(record.service)+" · "+record.plan+" · "+record.status+" · "+(record.source==="stripe"?"Stripe billing":record.source));
    if(plans.length&&!active.some(x=>x.service==="bundle"&&x.source==="stripe"&&plans.includes(x.plan)))add("p","Membership access is enabled without an active Stripe bundle subscription. Access may be granted, gifted or shared.");
    const formatDate=value=>new Date(value).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"});
    for(const record of membership.membershipDates||[]){if(!plans.includes(record.plan)||record.source==="stripe")continue;add("p",applicationLabel(record.plan)+" · "+(record.access_until?"Access expires "+formatDate(record.access_until):"No fixed expiry recorded"));}
    for(const record of membership.billingDates||[]){add("p",(record.service==="bundle"?"Premium":"Drive")+" · "+(record.renewalAt?"Next renewal "+formatDate(record.renewalAt*1000):record.accessUntil?"Access ends "+formatDate(record.accessUntil*1000):"Renewal date unavailable"));}
    if(active.some(r=>r.source==="stripe"&&["bundle","drive"].includes(r.service))&&!(membership.billingDates||[]).length)add("p","Renewal date currently unavailable.");
    add("h3","Included applications");
    const links={office:"/office",photos:"/photos",music:"/drive?view=music",videos:"/drive?view=videos",backup:"/backup",transfer:"/transfer",sync:"/sync",vault:"/vault",convert:"/convert",drive:"/drive"};
    const apps=new Set(membership.bundleApplications||[]);if(membership.officePremium)apps.add("office");if(membership.photosPremium)apps.add("photos");
    const list=add("ul","");for(const key of apps){const li=add("li","",list);if(links[key]){const a=add("a",applicationLabel(key),li);a.href=links[key];}else add("span",applicationLabel(key),li);}
    if(!apps.size)add("p","No additional Premium application entitlements recorded.");
    const groups={Convert:"convert",Drive:"drive","Office Writer":"office","Office Sheets":"office","Office Slides":"office","Office Suite":"office","PDF editor":"office",Forms:"office",Notes:"office",Photos:"photos",Music:"music",Videos:"videos",Backup:"backup",Transfer:"transfer",Sync:"sync",Vault:"vault",AI:"ai"};
    const features=add("details","");add("summary","Your unlocked Premium features",features);
    let count=0;
    for(const [name,rows] of premiumFeatureGroups()){const key=groups[name]||name.toLowerCase();if(!apps.has(key))continue;const unlocked=rows.filter(([label,free,premium])=>free!==premium&&premium!=="—"&&!premium.startsWith("DYNAMIC"));if(!unlocked.length)continue;count+=unlocked.length;const section=add("details","",features);add("summary",name+" ("+unlocked.length+")",section);const items=add("ul","",section);for(const [label,free,premium] of unlocked)add("li",label+" — "+premium,items);}
    if(!count)add("p","No additional published feature differences for your current application access.",features);
    add("p","Published plan benefits; individual feature availability and usage limits may vary.",features);
    const manage=add("a","Manage membership and compare features");manage.href="/storage";
    status.after(summary);
    const nav=document.querySelector(".settings-nav");if(["/account","/storage"].includes(location.pathname)&&nav)nav.after(summary);
    for(const service of services){if(links[service.key])service.url=links[service.key];if(service.key==="family")service.url="/family";if(service.key==="business")service.url="/business";}
    for (const service of subscribed) renderService(subscriptions, service);
    for (const service of services) renderService(catalog, service);
  } catch {
    status.textContent = "Couldn’t load service access.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "secondary";
    retry.textContent = "Retry";
    retry.addEventListener("click", () => {
      status.textContent = "Loading services…";
      retry.remove();
      void loadServices(status, subscriptions, catalog);
    });
    status.after(retry);
  }
}

function syncScreen(){
 screen("Sync Devices","Connect and manage your OneDock Drive desktop devices.",
 '<nav class="settings-nav" aria-label="Sync navigation"><a href="/home">Workspace</a><a href="/drive">My Drive</a><a href="/download">Downloads</a><a href="/account">Account settings</a></nav>'+
 '<section class="settings-card sync-setup"><h2>Connect your computer</h2><p>Download OneDock Drive, register a device and use the one-time connection credential in the desktop client.</p><div class="sync-actions"><a class="sync-primary" href="/download">Download desktop app</a><button id="register-sync-device" type="button">Register device</button></div></section>'+
 '<section class="settings-card sync-devices" aria-labelledby="devices-heading"><div class="sync-title"><h2 id="devices-heading">Registered devices</h2><button id="refresh-sync-devices" class="secondary" type="button">Refresh</button></div><p id="device-summary" role="status">Loading devices…</p><div id="devices-panel"></div></section>');
 document.title="Sync Devices — OneDock";
 document.body.classList.add("account-settings","sync-settings");
 bindButton("register-sync-device",registerSyncDevice);
 bindButton("refresh-sync-devices",()=>void loadDevices());
 void loadDevices();
}
function registerSyncDevice(){
 const dialog=document.createElement("dialog");dialog.className="sync-device-dialog zunko-text-dialog";dialog.setAttribute("aria-label","Register desktop device");
 const form=document.createElement("form");form.innerHTML='<h2>Register a device</h2><label>Device name<input name="name" maxlength="80" required placeholder="My laptop" autocomplete="off"></label><label>Platform<select name="platform"><option value="windows">Windows</option><option value="macos">macOS</option><option value="linux">Linux</option></select></label><p role="status"></p><div class="zunko-dialog-actions"><button type="button">Cancel</button><button class="primary" type="submit">Register</button></div>';
 dialog.append(form);document.body.append(dialog);
 const cancel=form.querySelector('button[type="button"]'),submit=form.querySelector('button[type="submit"]'),status=form.querySelector('[role="status"]');
 cancel.onclick=()=>dialog.close("cancel");dialog.addEventListener("cancel",event=>{if(submit.disabled)event.preventDefault();});dialog.addEventListener("close",()=>dialog.remove(),{once:true});
 form.onsubmit=async event=>{event.preventDefault();submit.disabled=cancel.disabled=true;try{
 const result=await request("sync-register",Object.fromEntries(new FormData(form)));
 const h=document.createElement("h2");h.textContent="Device registered";
 const p=document.createElement("p");p.textContent="Copy this credential now. It will not be shown again. Keep it private.";
 const input=document.createElement("input");input.readOnly=true;input.value=result.token;input.setAttribute("aria-label","One-time device credential");
 const copy=document.createElement("button");copy.type="button";copy.textContent="Copy credential";
 const done=document.createElement("button");done.type="button";done.textContent="Done";done.onclick=()=>dialog.close("cancel");
 const feedback=document.createElement("p");feedback.setAttribute("role","status");copy.onclick=async()=>{try{await navigator.clipboard.writeText(input.value);feedback.textContent="Credential copied.";}catch{input.focus();input.select();feedback.textContent="Copy the selected credential manually.";}};
 submit.disabled=false;form.onsubmit=event=>event.preventDefault();form.replaceChildren(h,p,input,copy,feedback,done);input.focus();input.select();void loadDevices();
 }catch(error){status.textContent=error.message;submit.disabled=cancel.disabled=false;}};
 dialog.showModal();form.elements.name.focus();
}
async function loadDevices(){
 const panel=document.querySelector("#devices-panel"),summary=document.querySelector("#device-summary");if(!panel||!summary)return;
 summary.textContent="Loading devices…";
 try{
 const {devices}=await request("sync-devices",{});if(!panel.isConnected)return;panel.replaceChildren();
 const active=devices.filter(d=>!d.revoked_at);
 summary.textContent=active.length+" registered device"+(active.length===1?"":"s")+" · 20 maximum";
 if(!devices.length){const p=document.createElement("p");p.textContent="No devices yet. Register a device to get started.";panel.append(p);return;}
 for(const d of devices){const row=document.createElement("article");row.className="sync-device-row";
 const info=document.createElement("div"),name=document.createElement("strong"),meta=document.createElement("p"),state=document.createElement("span");
 name.textContent=d.name;meta.textContent=({windows:"Windows",macos:"macOS",linux:"Linux"})[d.platform]||d.platform;
 state.className="sync-device-state";state.textContent=d.revoked_at?"Revoked":d.last_seen_at?"Last seen "+new Date(d.last_seen_at).toLocaleString():"Awaiting first connection";info.append(name,meta,state);row.append(info);
 if(!d.revoked_at){const revoke=document.createElement("button");revoke.type="button";revoke.className="secondary";revoke.textContent="Disconnect";revoke.onclick=async()=>{if(!confirm("Disconnect this device? Its credential will stop working."))return;revoke.disabled=true;try{await request("sync-revoke",{id:d.id});await loadDevices();}catch(error){summary.textContent=error.message;revoke.disabled=false;}};row.append(revoke);}panel.append(row);}
 }catch(error){summary.textContent=error.message;}
}
function premiumLogo(host, variant = "compact") {
  const logo = document.createElement("img");
  logo.src = "/onedock-premium.svg";
  logo.alt = "OneDock Premium — Cloud Storage & Collaboration";
  logo.width = 1248;
  logo.height = 832;
  logo.className = "official-premium-logo premium-logo-" + variant;
  logo.decoding = "async";
  host.append(logo);
  return logo;
}

function familyLogo(host, variant = "compact") {
  const logo = document.createElement("img");
  logo.src = "/onedock-family.svg";
  logo.alt = "OneDock Family — Cloud Storage & Collaboration";
  logo.width = 1024;
  logo.height = 1024;
  logo.className = "official-family-logo family-logo-" + variant;
  logo.decoding = "async";
  host.append(logo);
  return logo;
}

function businessLogo(host, variant = "compact") {
  const logo = document.createElement("img");
  logo.src = "/onedock-business.svg";
  logo.alt = "OneDock Business — Cloud Storage & Collaboration";
  logo.width = 1024;
  logo.height = 1024;
  logo.className = "official-business-logo business-logo-" + variant;
  logo.decoding = "async";
  host.append(logo);
  return logo;
}

function giftLogo(host, variant = "compact") {
  const logo = document.createElement("img");
  logo.src = "/onedock-gift.svg";
  logo.alt = "Gift OneDock — Cloud Storage & Collaboration";
  logo.width = 1024;
  logo.height = 1024;
  logo.className = "official-gift-logo gift-logo-" + variant;
  logo.decoding = "async";
  host.append(logo);
  return logo;
}

async function loadBilling() {
  const panel = document.querySelector("#billing-panel");
  if (!panel) return;
  try {
    const data = await request("billing");
    const [central,quota]=await Promise.all([request("subscriptions").catch(()=>null),request("drive/usage").catch(()=>null)]);
    if(quota){data.storage.usedBytes=Number(quota.used_bytes);data.storage.limitBytes=Number(quota.limit_bytes); }
    if (!panel.isConnected) return;
    panel.replaceChildren();
    const usage = document.createElement("p");
    const gib = bytes => (bytes / 1073741824).toLocaleString("en-GB", {maximumFractionDigits:2}) + " GiB";
    usage.textContent = gib(data.storage.usedBytes) + " used of " + gib(data.storage.limitBytes);
    const meter = document.createElement("progress");
    meter.max = Math.max(1, data.storage.limitBytes);
    meter.value = Math.min(data.storage.usedBytes, meter.max);
    meter.setAttribute("aria-label", "Storage used");
    const status = document.createElement("p");
    status.textContent = data.subscriptions.length ? data.subscriptions.map(s => s.plan_id + " · " + s.status).join(", ") : "No paid Drive subscription recorded.";
    const label = document.createElement("label");
    label.textContent = "Billing period ";
    const period = document.createElement("select");
    period.append(new Option("Monthly","monthly"), new Option("Annually","annual"));
    label.append(period);
    const cards = document.createElement("div");
    cards.className = "billing-plans";
    const openBilling = async (button, action, body) => {
      const buttons = Array.from(panel.querySelectorAll("button"));
      buttons.forEach(control => control.disabled = true);
      period.disabled = true;
      try {
        const {url} = await request(action, body);
        location.assign(url);
      } catch (error) {
        status.textContent = error.message;
        buttons.forEach(control => control.disabled = false);
        period.disabled = false;
        button.focus();
      }
    };
    const render = () => {
      cards.replaceChildren();
      for (const plan of data.plans) {
        const card = document.createElement("article");
        const name = document.createElement("h3");
        name.textContent = plan.name;
        const price = document.createElement("strong");
        price.textContent = new Intl.NumberFormat("en-GB",{style:"currency",currency:data.currency}).format(plan[period.value]/100) + (period.value === "annual" ? " / year" : " / month");
        const allowance = document.createElement("p");
        allowance.textContent = gib(plan.bytes) + " storage";
        const note = document.createElement("p");
        card.append(name, price, allowance);
        if (plan.periods.includes(period.value)) {
          const checkout = document.createElement("button");
          checkout.type = "button";
          checkout.textContent = data.subscriptions.some(s=>s.plan_id===plan.id&&["active","trialing","past_due"].includes(s.status)) ? "Review current plan" : "Upgrade";
          checkout.addEventListener("click", () => location.assign(storageCheckoutUrl("drive",plan.id,period.value)));
          card.append(checkout);
        } else if (plan.id !== "free") {
          note.textContent = "Checkout unavailable for this period";
          card.append(note);
        }
        cards.append(card);
      }
    };
    period.addEventListener("change", render);
    const title=document.createElement("h3");title.textContent="Drive storage only";panel.append(usage,meter);if(!central?.bundlePlans?.length){panel.append(status);const legacy=document.createElement("details");legacy.append(Object.assign(document.createElement("summary"),{textContent:"Storage-only plans"}),title,label,cards);panel.append(legacy);}
    if (data.subscriptions.length) {
      const manage = document.createElement("button");
      manage.type = "button";
      manage.textContent = "Manage Drive billing";
      manage.addEventListener("click", () => void openBilling(manage, "billing-portal", {}));
      panel.append(manage);
    }
    render();
  } catch (error) {
    panel.textContent = "Could not load billing: " + error.message;
  }
}


async function loadAccountBillingDashboard(panel) {
  if (!panel) return;
  panel.replaceChildren();
  const root=document.createElement("div");root.className="account-subscription-dashboard";panel.append(root);
  const section=(title,description,cls="")=>{const box=document.createElement("section");box.className="subscription-block "+cls;const h=document.createElement("h3");h.textContent=title;box.append(h);if(description){const p=document.createElement("p");p.textContent=description;box.append(p);}root.append(box);return box;};
  const status=section("Your current plan","Checking your OneDock subscription and entitlements…","subscription-current");
  const addons=section("Add-ons and extras","See what's available and what's already active on your account.","subscription-addons");
  const offers=section("Offers and discounts","Offers are shown here when your account is eligible.","subscription-offers");
  const billing=section("Billing management","Manage payment details and recurring subscriptions securely.");
  const addText=(host,tag,text,cls)=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;host.append(el);return el;};
  const button=(host,label,fn,cls="")=>{const b=addText(host,"button",label,cls);b.type="button";b.addEventListener("click",async()=>{b.disabled=true;try{await fn();}catch(e){addText(host,"p",e.message||"This action is temporarily unavailable.","subscription-error");b.disabled=false;}});return b;};
  try {
    const [membership,catalogue,shield,trial,driveBilling]=await Promise.all([
      request("subscriptions"),request("bundle-plans").catch(()=>({plans:[]})),
      request("vault-shield").catch(()=>null),request("trial").catch(()=>null),
      request("billing").catch(()=>null)
    ]);
    if(!panel.isConnected)return;
    const records=membership.subscriptions||[];
    const active=records.filter(r=>["active","trialing","past_due"].includes(r.status));
    const bundleKeys=membership.bundlePlans||[];
    const plans=(catalogue.plans||[]);
    const effective=plans.filter(p=>bundleKeys.includes(p.plan_key)).sort((a,b)=>Number(b.storage_bytes)-Number(a.storage_bytes))[0];
    const driveTier=membership.storagePlan||driveBilling?.subscriptions?.find(r=>["active","trialing"].includes(r.status))?.plan_id||"free";
    const tier=effective?.name||({free:"Free",plus:"Plus",premium500:"Premium 500 GB",premium:"Premium",ultimate:"Ultimate",ultimate3:"Ultimate 3 TB",ultimate5:"Ultimate 5 TB"}[driveTier]||"Free");
    status.replaceChildren();
    const top=document.createElement("div");top.className="subscription-tier-top";
    const tierText=document.createElement("div");tierText.className="subscription-tier-copy";
    addText(tierText,"span","CURRENT MEMBERSHIP","subscription-eyebrow");
    addText(tierText,"h4",tier,"subscription-tier-name");
    addText(tierText,"p",effective?.description|| (tier==="Free"?"Your OneDock Free account is active. You can add optional upgrades at any time.":"Your current OneDock plan and included access are shown below."));
    top.append(tierText);
    const badge=addText(top,"span",(active.length||bundleKeys.length)?"Active":"Free account","subscription-status");
    status.append(top);
    if(driveBilling?.storage){const bytes=Number(driveBilling.storage.limitBytes||0),used=Number(driveBilling.storage.usedBytes||0);const gb=n=>(n/1024**3).toLocaleString("en-GB",{maximumFractionDigits:1});const usage=document.createElement("div");usage.className="subscription-storage";addText(usage,"div",gb(used)+" GB used of "+gb(bytes)+" GB");const meter=document.createElement("progress");meter.max=Math.max(bytes,1);meter.value=Math.min(used,meter.max);meter.setAttribute("aria-label","Cloud storage used");usage.append(meter);status.append(usage);}
    const details=document.createElement("div");details.className="subscription-detail-grid";
    const membershipRows=active.filter(r=>r.service==="bundle"||r.service==="drive"||r.service==="office"||r.service==="photos");
    if(membershipRows.length){for(const r of membershipRows){const row=document.createElement("div");row.className="subscription-detail";addText(row,"strong",({bundle:"OneDock membership",drive:"Drive storage",office:"Office Premium",photos:"Photos Premium"}[r.service]||r.service));addText(row,"span",r.plan+" · "+r.status);details.append(row);}}
    else addText(details,"p","No paid subscription is currently active. Your Free plan remains available.");
    status.append(details);
    const apps=membership.bundleApplications||[];
    if(apps.length)addText(status,"p","Included applications: "+apps.map(applicationLabel).join(", "),"subscription-included");
    const manageable=active.filter(r=>r.source==="stripe"&&["bundle","drive","office","photos"].includes(r.service));
    for(const r of manageable){const label=({bundle:"Manage membership billing",drive:"Manage Drive billing",office:"Manage Office billing",photos:"Manage Photos billing"}[r.service]||"Manage billing");button(billing,label,async()=>{const result=await request("subscription-change",{service:r.service,operation:"manage"});if(!result?.url)throw Error("Billing portal unavailable.");location.assign(result.url);});}
    if(!manageable.length)addText(billing,"p","There are no Stripe-managed recurring subscriptions on this account. Any gifted or manually granted access is shown above.");
    if(active.some(r=>r.status==="past_due"))addText(billing,"p","A payment needs attention. Open billing management to update your payment method.","subscription-warning");
    if(records.length)addText(billing,"a","View storage and full plan comparison",null);
    const compare=billing.querySelector("a");if(compare){compare.href="/storage";}
    const vaultCard=document.createElement("article");vaultCard.className="subscription-addon-card";
    addText(vaultCard,"span","ONEDOCK VAULT","subscription-eyebrow");
    addText(vaultCard,"h4","Vault Shield");
    addText(vaultCard,"p","Advanced encrypted folders, favourites, document organisation, recycle bin and recovery features.");
    const shieldActive=Boolean(shield?.premium);
    addText(vaultCard,"span",shieldActive?"Purchased · Active":"Available add-on",shieldActive?"subscription-status":"subscription-availability");
    if(shieldActive){if(shield.status)addText(vaultCard,"p","Subscription status: "+shield.status);button(vaultCard,"Manage Vault Shield",async()=>{const result=await request("subscription-change",{service:"vault_shield",operation:"manage"});if(!result?.url)throw Error("Billing portal unavailable.");location.assign(result.url);});}
    else {
      const prices=document.createElement("div");prices.className="subscription-price-options";
      for(const [period,label] of [["monthly","$1.99 / month"],["annual","$19.99 / year"]]){const b=addText(prices,"button",label);b.type="button";b.disabled=!shield?.periods?.includes(period);b.addEventListener("click",async()=>{b.disabled=true;try{const result=await request("vault-shield-checkout",{period});if(!result?.url)throw Error("Secure checkout is unavailable.");location.assign(result.url);}catch(e){addText(vaultCard,"p",e.message,"subscription-error");b.disabled=false;}});}
      vaultCard.append(prices);
      if(!shield?.periods?.length)addText(vaultCard,"p","Checkout is not currently configured. You can still review the add-on details.","subscription-muted");
    }
    addons.append(vaultCard);
    const photos=records.find(r=>r.service==="photos"&&["active","trialing"].includes(r.status));
    const photosCard=document.createElement("article");photosCard.className="subscription-addon-card";
    addText(photosCard,"span","PHOTO TOOLS","subscription-eyebrow");addText(photosCard,"h4","Photos Premium");
    addText(photosCard,"p","Advanced photo editing, AI tools, bulk conversion, advanced search and storage optimisation.");
    addText(photosCard,"span",photos||membership.photosPremium?"Purchased · Active":"Included with eligible memberships",photos||membership.photosPremium?"subscription-status":"subscription-availability");
    const photosLink=addText(photosCard,"a","Open Photos","");photosLink.href="/photos";addons.append(photosCard);
    if(trial?.started_at){const ends=trial.ends_at?new Date(trial.ends_at).toLocaleDateString("en-GB"):"";addText(offers,"p",trial.revoked_at?"Your Premium trial has ended.":ends?"Your Premium trial ends "+ends+".":"Your Premium trial has started.");}
    else if(trial?.enabled&&trial?.self_service&&!bundleKeys.length){addText(offers,"p","You are eligible for a "+trial.days+"-day Premium trial with no payment card or automatic renewal.");button(offers,"Start free trial",async()=>{await request("trial-activate",{});location.reload();});}
    else addText(offers,"p","No account-specific offers are currently available. If a promotion is offered during checkout, its discount and terms will be shown before payment.");
    addText(offers,"p","Discount codes are validated at checkout; only valid, eligible codes can be applied.","subscription-muted");
    if(!bundleKeys.length&&!active.some(r=>r.service==="bundle")){const upgrade=addText(status,"a","Explore Premium plans and upgrades");upgrade.href="/storage";}
  } catch(error) {
    status.replaceChildren();addText(status,"p","We couldn't load your subscription details. Please refresh to try again.","subscription-error");
    button(status,"Retry",()=>loadAccountBillingDashboard(panel));
  }
}


function bindDataExport() {
  bindButton("download-data-export", () => {
    const status = document.querySelector("#data-export-status");
    const button = document.querySelector("#download-data-export");
    if (!status || !button || button.disabled) return;
    button.disabled = true;
    status.textContent = "Preparing your export…";
    void (async () => {
      let writable;
      try {
        if (typeof window.showSaveFilePicker === "function") {
          try {
            const handle = await window.showSaveFilePicker({
              suggestedName: "OneDock-personal-data.zip",
              types: [{description: "ZIP archive", accept: {"application/zip": [".zip"]}}],
            });
            writable = await handle.createWritable();
          } catch (error) {
            if (error && error.name === "AbortError") throw error;
          }
        }
        const response = await fetch("/api/account/data-export", {credentials: "same-origin", cache: "no-store"});
        const type = response.headers.get("content-type") || "";
        if (!response.ok || !type.includes("zip") || !response.body) {
          let message = "Export failed. Please try again.";
          try {
            const body = await response.json();
            if (body && body.error) message = body.error;
          } catch {}
          throw new Error(message);
        }
        if (writable) {
          await response.body.pipeTo(writable);
          writable = undefined;
        } else {
          const blob = await response.blob();
          if (!blob.size) throw new Error("Export file was empty.");
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = "OneDock-personal-data.zip";
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        status.textContent = "Your data export downloaded.";
      } catch (error) {
        if (writable) { try { await writable.abort(); } catch {} }
        status.textContent = error && error.name === "AbortError" ? "Export cancelled." : (error.message || "Export failed. Please try again.");
      } finally {
        button.disabled = false;
      }
    })();
  });
}

async function showSession(followLink = false) {
  document.body.classList.remove("account-auth");
  const {user} = await request("session");
  if(user.authenticatorRequired&&!user.twoFactorEnabled){showFactor(false,true);return;}
  if (location.pathname === "/storage/checkout") { await showStorageCheckout(); return; }
  if (followLink && officeRoutes.includes(destination)) {
    location.replace(next);
    return;
  }
  if (followLink && nextView) {
    location.replace(nextView === "photos" ? "/photos" : "/drive?" + new URLSearchParams({view: nextView}));
    return;
  }
  // A successful sign-in with no explicit destination always opens the dashboard.
  if (followLink) {
    location.replace("/home");
    return;
  }
  if(location.pathname==="/sync"){syncScreen();return;}
  if(location.pathname==="/family"){
    document.title="OneDock Family";
    screen("OneDock Family","Manage your household membership, invitations and shared Premium benefits.",
      '<nav class="settings-nav" aria-label="Membership navigation"><a href="/family" aria-current="page">Family</a><a href="/storage">Storage and memberships</a><a href="/account">Account settings</a></nav>'+
      '<section class="settings-card family-page-intro"><h2>OneDock Family</h2><p>Manage your household membership, invite family members and review membership benefits. Each member keeps a private OneDock account.</p></section>'+
      '<section class="settings-card family-membership-host" aria-label="Family membership options"><div id="billing-panel" hidden></div></section>');
    document.body.classList.add("account-settings","family-settings");
    void loadSubscriptionGroups();
    return;
  }
  screen(location.pathname==="/family"?"OneDock Family":location.pathname==="/storage"?"Storage & Memberships":"Account Settings", location.pathname==="/storage"?"Choose your storage, compare features and manage memberships.":"Manage your profile, sign-in and account security.",
    '<nav class="settings-nav" aria-label="Account sections"><a href="/storage">Storage &amp; memberships</a><a href="#services-heading">Services</a><a href="#profile-heading">Account settings</a><a href="/sync">Sync devices</a><a href="#data-export">Export my data</a></nav>' +
    '<section class="settings-card account-deletion-card" id="account-deletion" aria-labelledby="account-deletion-heading"><h2 id="account-deletion-heading">Close your OneDock account</h2><p>Request permanent account deletion. Access is suspended immediately. Your account and data are scheduled for permanent removal after 30 days. You can cancel using the secure link sent to your registered email address during this period.</p><p>This includes Drive files, Photos, Music, Videos, Office content, Vault data, backups, device links and other account information. Necessary legal, accounting and fraud-prevention records may be retained where required. Subscription renewals will be stopped; deletion does not automatically issue a refund.</p><form id="delete-account-form"><label>Current password<input name="password" type="password" autocomplete="current-password" required></label>' + (user.twoFactorEnabled ? '<label>Authenticator code<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></label>' : '') + '<label class="account-delete-confirm"><input name="confirm" type="checkbox" required> I understand that access will be suspended immediately and permanent deletion will begin after 30 days.</label><button type="submit" class="danger">Request account deletion</button></form><p id="delete-account-status" role="status" aria-live="polite"></p></section>' +
    '<section class="settings-card" id="data-export" aria-labelledby="data-export-heading"><h2 id="data-export-heading">Export your data</h2><p>Download a ZIP archive of your OneDock account information and available Drive file versions. Passwords, sign-in tokens and payment credentials are never included.</p><p id="data-export-status" role="status" aria-live="polite"></p><button type="button" class="data-export-download" id="download-data-export">Download my data</button><p><small>Exports are limited to two requests per hour. Larger exports may take a few minutes. The archive includes a manifest describing any items that could not be included.</small></p></section>' +
    '<section class="settings-card"><h2>Sync devices</h2><p>Connect and manage your desktop devices.</p><p><a href="/sync">Open Sync Devices</a></p></section><section class="settings-card" aria-labelledby="billing-heading"><h2 id="billing-heading">Plans &amp; billing</h2><div id="billing-panel" aria-live="polite">Loading plans…</div></section>' +
    '<section class="settings-card" aria-labelledby="services-heading"><h2 id="services-heading">Your subscriptions</h2>' +
    '<p id="services-status" role="status">Loading services…</p><ul class="service-cards" id="subscriptions"></ul>' +
    '<h2 id="catalog-heading">OneDock services</h2><ul class="service-cards" id="service-catalog" aria-labelledby="catalog-heading"></ul></section>' +
    '<section class="settings-card" aria-labelledby="profile-heading"><h2 id="profile-heading">Account settings</h2><h3 id="preferences-heading">Preferences</h3>' +
    '<div class="setting-row"><div><strong>Display currency</strong><p>Choose how prices are displayed across OneDock. Your selection stays active across apps and pages until you change it.</p></div>' +
    '<label class="currency-preference"><span class="sr-only">Display currency</span><select data-od-currency aria-label="Display currency"><option value="USD">USD — US Dollar ($)</option><option value="GBP">GBP — British Pound (£)</option><option value="EUR">EUR — Euro (€)</option></select></label></div><h3>Profile</h3>' +
    '<form id="profile-form"><div class="profile-fields">' +
    '<label>Name<input name="name" autocomplete="name" maxlength="80" placeholder="Your name"></label>' +
    '<label>Username<input name="username" autocomplete="username" autocapitalize="none" maxlength="30" aria-describedby="username-help"></label>' +
    '</div><p id="username-help">Optional. Use 3–30 letters, numbers, dots, underscores or hyphens.</p>' +
    '<div><button type="submit">Save profile</button></div></form>' +
    '<h3 id="security-heading" class="account-security-heading">Sign-in and security</h3>' +
    '<div class="setting-row"><div><strong>Email address</strong><p id="account-email"></p></div>' +
    '<button class="secondary" type="button" id="edit-email">Change email</button></div>' +
    '<div class="setting-row"><strong>Password</strong><button class="secondary" type="button" id="edit-password">Change password</button></div>' +
    '<div class="setting-row"><div><strong>Two-factor authentication</strong><p id="factor"></p></div>' +
    '<button class="secondary" type="button" id="factor-button">' + (user.twoFactorEnabled ? "Turn off" : "Set up") + '</button></div></section>' +
    '<div class="settings-footer">' +
    '<form id="signout-form"><button class="secondary" type="submit">Sign out</button></form></div>');
  document.body.classList.add("account-settings");document.body.classList.toggle("storage-settings",location.pathname==="/storage");
  bindDataExport();
  const profile = document.querySelector("#profile-form");
  profile.elements.name.value = user.name ?? "";
  profile.elements.username.value = user.username ?? "";
  document.querySelector("#account-email").textContent = user.email;
  document.querySelector("#factor").textContent = user.twoFactorEnabled ? "On" : "Off";
  bindButton("edit-email", () => showCredentials("request-email-change", user));
  bindButton("edit-password", () => showCredentials("change-password", user));
  if(user.authenticatorRequired){const factorButton=document.querySelector("#factor-button");if(factorButton)factorButton.hidden=true;}
  else bindButton("factor-button", () => showFactor(user.twoFactorEnabled));
  submit(async fields => {
    if(fields.confirm!=="on")throw new Error("Please confirm the 30-day deletion process.");
    const status=document.querySelector("#delete-account-status");
    status.textContent="Submitting your request…";
    await request("delete-account",{password:fields.password,...(fields.code?{code:fields.code}:{})});
    screen("Deletion request received","Your OneDock account is suspended. A secure cancellation link has been sent to your registered email address. You can cancel within 30 days.",'<p>Check your email for the cancellation link. You can close this page now.</p>');
  }, "#delete-account-form");
  submit(async fields => {
    const {user: saved} = await request("update-profile", fields);
    profile.elements.name.value = saved.name;
    profile.elements.username.value = saved.username;
    notice("Profile saved.");
  }, "#profile-form");
  if(location.pathname==="/addons"){document.title="Add-ons — OneDock";document.body.classList.add("account-settings","addons-settings");heading.textContent="Add-ons";description.textContent="Optional extras to extend your OneDock apps.";const sections=[...content.querySelectorAll(":scope > section")];for(const section of sections)section.hidden=!section.querySelector("#billing-panel");const panel=document.querySelector("#billing-panel");const parent=panel?.closest("section");if(parent)parent.hidden=false;if(panel){panel.hidden=false;panel.replaceChildren();}content.querySelector(".settings-nav")?.remove();content.querySelector(".settings-footer")?.remove();void loadAddonsPage(panel);}else if(location.pathname==="/family"){
    document.title="OneDock Family";document.body.classList.add("family-settings");
    document.querySelectorAll("#content > section").forEach(s=>{if(!s.querySelector("#billing-panel"))s.hidden=true;});
    document.querySelector(".settings-nav").innerHTML='<a href="/family" aria-current="page">Family</a><a href="/storage">Storage and memberships</a><a href="/account">Account settings</a>';
    document.querySelector("#billing-panel").hidden=true;
    void loadSubscriptionGroups();
  }else if(location.pathname==="/storage"){document.querySelectorAll("#content > section").forEach(s=>{if(!s.querySelector("#billing-panel"))s.hidden=true;});document.querySelector(".settings-nav").innerHTML='<a href="/account">Account settings</a><a href="#compare-plans">Storage plans</a><a href="#features">Compare features</a><a href="#memberships">Memberships</a><a href="/addons">Add-ons</a><a href="#billing-panel">Billing</a>';void loadBilling();void loadTrial();void loadBundles();void loadUpgradeCentre();void loadSubscriptionGroups();}else{void loadAccountBillingDashboard(document.querySelector("#billing-panel"));}
  if(location.hash==="#billing-panel")document.querySelector("#billing-panel")?.scrollIntoView({block:"start"});
  void loadServices(document.querySelector("#services-status"), document.querySelector("#subscriptions"),
    document.querySelector("#service-catalog"));
  submit(async () => {
    await request("logout", {});
    showLogin();
  }, "#signout-form");
}

function backToAccount() {
  void showSession().catch(error => {
    if (error.status === 401) showLogin();
    else notice(error.message, true);
  });
}

function showCredentials(action, user) {
  const changingPassword = action === "change-password";
  const fields = changingPassword
    ? passwordInput(true, "newPassword") +
      '<label>Confirm new password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" required></label>'
    : '<label>New email address<input name="email" type="email" autocomplete="email" maxlength="254" required></label>';
  screen(changingPassword ? "Change password" : "Change email address",
    changingPassword ? "Use at least 12 characters. We’ll sign out other sessions."
      : "Your current email stays active until you confirm the new address.",
    form(confirmPassword + fields + (user.twoFactorEnabled ? code : ""), changingPassword ? "Save password" : "Send confirmation link") +
    navigation([["back", "Back to account"]]));
  bindButton("back", backToAccount);
  submit(async ({confirmPassword, ...values}) => {
    if (changingPassword && values.newPassword !== confirmPassword) throw new Error("The new passwords don’t match.");
    await request(action, values);
    await showSession();
    notice(changingPassword ? "Password updated." : "Check your new email for a confirmation link.");
  });
}

function showEmailConfirmation(token) {
  screen("Confirm email change", "Confirm this change to use your new email address for OneDock.",
    form("", "Confirm email change") + navigation([["back", "Back to account"]]));
  bindButton("back", backToAccount);
  submit(async () => {
    await request("change-email", {token});
    try {
      await showSession();
      notice("Email address updated.");
    } catch (error) {
      if (error.status !== 401) throw error;
      showLogin();
      notice("Email address updated. Sign in with your new email or username.");
    }
  });
}

function showFactor(enabled,required=false) {
  screen(enabled ? "Turn off two-factor authentication" : "Set up an authenticator",
    enabled ? "Confirm with your password and an unused authenticator code." : "Confirm your password to generate a setup key.",
    form(currentPassword + (enabled ? code : ""), enabled ? "Turn off" : "Generate setup key") +
    navigation([["back", required?"Sign out":"Back to account"]]));
  bindButton("back", required?async()=>{await request("logout",{});showLogin();}:() => showSession().catch(error => notice(error.message, true)));
  submit(async (fields, currentForm) => {
    if (enabled) {
      await request("totp/disable", fields);
      await showSession();
    } else if (currentForm.elements.code) {
      await request("totp/confirm", fields);
      await showSession();
    } else {
      const {manualKey} = await request("totp/start", fields);
      description.textContent = "Add this setup key in your authenticator app under OneDock, then enter the six-digit code.";
      const key = document.createElement("code");
      key.textContent = manualKey;
      content.prepend(key);
      const button = currentForm.querySelector("button[type=submit]");
      button.insertAdjacentHTML("beforebegin", code);
      button.textContent = "Enable two-factor authentication";
      currentForm.elements.code.focus();
    }
  });
}

function showAccountLink() {
  const link = new URLSearchParams(location.hash.slice(1));
  const action = ["verify", "reset", "change-email","cancel-deletion"].find(item => link.has(item));
  if (!action) return false;
  const cleanPath = action === "reset" && next === "/admin" ? "/account?next=%2Fadmin" :
    action === "verify" && next === "/student/portal" ? "/account?next=%2Fstudent%2Fportal" :
    location.pathname === "/storage" ? "/storage" : "/account";
  history.replaceState(null, "", cleanPath);
  if(action==="cancel-deletion"){
    screen("Cancel account deletion","Confirm that you want to restore your OneDock account. This secure link can only be used once and expires after the 30-day grace period.",'<button type="button" id="confirm-cancel-deletion">Cancel deletion and restore account</button>');
    const button=document.getElementById("confirm-cancel-deletion");
    button.addEventListener("click",async()=>{button.disabled=true;try{await request("cancel-deletion",{token:link.get(action)});screen("Account restored","Your deletion request has been cancelled. Sign in to continue using OneDock.",'<a href="/account">Sign in</a>');}catch(error){notice(error.message||"This cancellation link is no longer valid.",true);button.disabled=false;}});
  }else if (action === "change-email") showEmailConfirmation(link.get(action));
  else showRedemption(action, link.get(action));
  return true;
}

window.addEventListener("hashchange", showAccountLink);
function showAddonsSessionRetry(error){
  screen("Add-ons temporarily unavailable","OneDock could not verify the account session already open in this browser. Retry the connection without signing in again.",
    '<button type="button" id="retry-account-session">Retry connection</button>');
  const retry=document.getElementById("retry-account-session");
  retry?.addEventListener("click",async()=>{
    retry.disabled=true;
    notice("Reconnecting to your existing OneDock session…");
    try{await showSession(true);}
    catch(nextError){
      retry.disabled=false;
      notice(nextError.message||"The account session is still unavailable. Please retry.",true);
    }
  });
  if(error?.status!==401)notice("Could not check your account session. Try again.",true);
}

async function initialiseAccountPage(){
  try{
    if(showAccountLink())return;
    const mode=new URLSearchParams(location.search).get("mode");
    if(mode==="forgot"){showEmailForm("forgot");return;}
    try{
      // Direct visits to account pages must render the requested page.
      // showSession(true) is reserved for a completed sign-in and redirects to the dashboard.
      await showSession(false);
    }catch(error){
      if(error?.name==="AbortError"){
        screen("Account connection timed out","OneDock couldn't finish loading your account. Check your connection, then retry.",
          '<button type="button" id="retry-account-session">Retry account settings</button>');
        bindButton("retry-account-session",()=>location.reload());
      }else if(mode==="register"&&error.status===401)showEmailForm("register");
      else if(location.pathname==="/addons")showAddonsSessionRetry(error);
      else if(error.status===401)showLogin();
      else if(location.pathname==="/storage"){
        screen("Storage & Memberships temporarily unavailable","OneDock could not finish connecting to your account. Your storage and membership information has not been changed.",'<p role="alert">Please check your connection and try again.</p><button type="button" id="retry-storage-page">Retry</button><p><a href="/account">Return to account settings</a></p>');
        bindButton("retry-storage-page",()=>location.reload());
        document.body.classList.add("account-settings","storage-settings");
      }else notice("Could not check your account session. Try again.",true);
    }
  }finally{
    document.body.classList.add("account-settings");requestAnimationFrame(()=>document.body.classList.remove("account-loading"));
  }
}
void initialiseAccountPage();

async function loadTrial(){
 enhanceFamilyMembership();
 const billing=document.querySelector("#billing-panel");if(!billing)return;
 let panel=document.querySelector("#trial-panel");if(!panel){panel=document.createElement("div");panel.id="trial-panel";billing.before(panel);}
 try{const t=await request("trial");panel.replaceChildren();if(!t)return;
 const note=document.createElement("p");
 if(t.started_at){note.textContent=t.revoked_at?"Your trial has ended.":new Date(t.ends_at)>new Date()?"Your Premium trial ends "+new Date(t.ends_at).toLocaleDateString():"Your Premium trial has expired.";panel.append(note);return;}
 if(t.enabled&&t.self_service){note.textContent="Try OneDock Premium for "+t.days+" days. No payment card or automatic renewal.";const b=document.createElement("button");b.type="button";b.textContent="Start free trial";b.onclick=async()=>{b.disabled=true;try{await request("trial-activate",{});await loadTrial();}catch(e){note.textContent=e.message;b.disabled=false;}};panel.append(note,b);}
 }catch{panel.textContent="Trial information is temporarily unavailable.";}
}

function installFeatureGroupControls(comparison) {
  const groups = Array.from(comparison.querySelectorAll("details.feature-group"));
  if (!groups.length) return;
  const controls = document.createElement("div");
  controls.className = "feature-group-controls";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "Feature comparison sections");
  const expand = document.createElement("button");
  const collapse = document.createElement("button");
  expand.type = collapse.type = "button";
  expand.textContent = "Expand all";
  collapse.textContent = "Collapse all";
  const ids = groups.map((group, index) => {
    group.id = "feature-comparison-group-" + (index + 1);
    return group.id;
  }).join(" ");
  expand.setAttribute("aria-controls", ids);
  collapse.setAttribute("aria-controls", ids);
  controls.append(expand, collapse);
  (comparison.querySelector("summary") || comparison.querySelector("h2")).after(controls);
  const sync = () => {
    expand.setAttribute("aria-disabled", String(groups.every(group => group.open)));
    collapse.setAttribute("aria-disabled", String(groups.every(group => !group.open)));
  };
  const setAll = (open) => {
    for (const group of groups) group.open = open;
    sync();
  };
  expand.addEventListener("click", () => setAll(true));
  collapse.addEventListener("click", () => setAll(false));
  for (const group of groups) group.addEventListener("toggle", sync);
  sync();
}

async function loadBundles(){
 const billing=document.querySelector("#billing-panel");if(!billing)return;
 const panel=document.createElement("section");panel.className="premium-comparison storage-launch-page";panel.id="compare-plans";billing.before(panel);
 const add=(tag,text,host=panel,cls="")=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;host.append(e);return e;};
 const [catalogue,current,billingData]=await Promise.all([request("bundle-plans").catch(()=>({plans:[]})),request("subscriptions").catch(()=>null),request("billing").catch(()=>null)]);
 if(!panel.isConnected)return;
 const free=billingData?.plans?.find(p=>p.id==="free");
 const freeGb=free?Math.round(Number(free.bytes)/1024**3):20;
 const launchEligible=!(current?.subscriptions||[]).some(s=>s.service==="bundle"&&s.source==="stripe");
 const hero=add("section","",panel,"storage-launch-hero");
 const heroCopy=add("div","",hero,"storage-launch-copy");
 add("span","★  ONEDOCK LAUNCH OFFER",heroCopy,"storage-launch-kicker");
 const title=add("h2","",heroCopy,"storage-launch-title");title.append("Get ");const gold=document.createElement("span");gold.textContent=freeGb+" GB";title.append(gold," Free!");
 add("p","Store, back up and access your files anywhere with OneDock.",heroCopy,"storage-launch-description");
 const join=add("a","Open OneDock →",heroCopy,"storage-launch-cta");join.href="/home";
 const benefits=add("div","",heroCopy,"storage-launch-benefits");for(const label of ["✓ Secure","✓ Reliable","ϟ Always with you"])add("span",label,benefits);
 add("div","☁",hero,"storage-launch-art").setAttribute("aria-hidden","true");
 const offers=add("div","",panel,"storage-offer-grid");
 const referral=add("article","",offers,"storage-offer-card storage-referral-card");add("div","🎁",referral,"storage-offer-icon");
 const referralCopy=add("div","",referral,"storage-offer-copy");const referralTitle=add("h3","",referralCopy);referralTitle.append("Refer a Friend — ");const referralGold=document.createElement("span");referralGold.textContent="Get 10 GB Each!";referralTitle.append(referralGold);
 add("p","Both you and your friend earn an extra 10 GB after your friend verifies their email and completes a first upload. Up to five successful referrals.",referralCopy);
 const referralLink=add("a","Get your referral link →",referralCopy);referralLink.href="/home";
 const launch=add("article","",offers,"storage-offer-card storage-discount-card");add("div","🚀",launch,"storage-offer-icon");
 const launchCopy=add("div","",launch,"storage-offer-copy");add("h3","Special Launch Offer",launchCopy);add("p",launchEligible?"100 GB for 50% off your first month.":"The 100 GB launch discount is reserved for first-time paid members.",launchCopy);add("small","Regular price is shown on the plan card. Offer applies to the first payment only.",launchCopy);add("span",launchEligible?"50% OFF FIRST MONTH":"FIRST-MONTH OFFER",launch,"storage-discount-badge");
 const heading=add("div","",panel,"storage-plans-heading");add("h2","Our Storage Plans",heading);
 const toggle=add("div","",panel,"plan-period storage-plan-period");const monthly=add("button","Monthly",toggle),annual=add("button","Annual",toggle);monthly.type=annual.type="button";
 const grid=add("div","",panel,"plan-grid storage-plan-grid");let period="monthly";
 const planDefinitions=[["100 GB","plus"],["500 GB","premium500"],["1 TB","premium"],["2 TB","ultimate"],["5 TB","ultimate5"]];
 const money=(amount,currency)=>new Intl.NumberFormat(undefined,{style:"currency",currency}).format(amount/100);
 const effective=(catalogue.plans||[]).filter(p=>current?.bundlePlans?.includes(p.plan_key)).sort((a,b)=>Number(b.storage_bytes)-Number(a.storage_bytes))[0];
 const currentBytes=Number(effective?.storage_bytes||billingData?.storage?.limitBytes||free?.bytes||0);
 const featureGroups=premiumFeatureGroups(),premium=(catalogue.plans||[]).find(p=>p.plan_key==="premium");
 for(const [,rows] of featureGroups)for(const row of rows){if(row[1]==="DYNAMIC_FREE")row[1]=free?Number(free.bytes)/1024**3+" GB":"Basic allowance";if(row[2]==="DYNAMIC_PREMIUM")row[2]=premium?Number(premium.storage_bytes)/1024**3+" GB":"Not published";}
 function render(){
  grid.replaceChildren();monthly.setAttribute("aria-pressed",String(period==="monthly"));annual.setAttribute("aria-pressed",String(period==="annual"));
  const freeCard=add("article","",grid,"compare-card storage-plan-card storage-plan-free");add("span","OUR FREE PLAN",freeCard,"storage-plan-tag");add("h3",freeGb+" GB",freeCard);add("div","Free Forever",freeCard,"storage-plan-price");add("p","No card required",freeCard,"storage-plan-note");
  const freeCta=add("a","Get Started →",freeCard,"storage-plan-cta");freeCta.href=current?"/home":"/account?mode=register";
  for(const [name,key] of planDefinitions){
   const p=(catalogue.plans||[]).find(plan=>plan.plan_key===key),amount=p?.[period+"_minor"],active=effective?.plan_key===key&&!!effective;
   const box=add("article","",grid,"compare-card storage-plan-card"+(key==="plus"?" storage-plan-featured":""));
   if(key==="plus"&&period==="monthly"&&launchEligible)add("span","50% OFF FIRST MONTH",box,"storage-plan-tag storage-plan-sale-tag");else add("span",key==="premium"?"POPULAR":key==="ultimate5"?"MAXIMUM STORAGE":"ONEDOCK STORAGE",box,"storage-plan-tag");
   add("h3",name,box);add("div",amount!=null?money(amount,p.currency):"Coming soon",box,"storage-plan-price");add("p",amount!=null?(period==="monthly"?"per month":"per year"):"Pricing not yet published",box,"storage-plan-note");
   if(key==="plus"&&period==="monthly"&&launchEligible&&amount!=null){add("strong",money(Math.round(amount/2),p.currency)+" first month",box,"storage-plan-intro-price");add("small","Then "+money(amount,p.currency)+" / month",box,"storage-plan-renewal");}
   const direction=Number(p?.storage_bytes)<currentBytes?"Downgrade":Number(p?.storage_bytes)===currentBytes?"Change plan":"Upgrade";
   const cta=add("button",active?"Current plan":direction+" Now →",box,"storage-plan-cta");cta.type="button";cta.disabled=!p||!p[period+"Available"]||active||!current;
   if(p){const apps=p.applications||[];if(apps.length)add("p",apps.map(applicationLabel).join(" · "),box,"plan-apps");}
   cta.addEventListener("click",()=>{if(!cta.disabled)location.assign(storageCheckoutUrl("bundle",key,period,key==="plus"&&period==="monthly"&&launchEligible));});
  }
 }
 monthly.onclick=()=>{period="monthly";render();};annual.onclick=()=>{period="annual";render();};render();
 const trust=add("div","",panel,"storage-trust-strip");
 for(const [icon,label,detail] of [["⬡","Secure storage","Your data, protected"],["ϟ","Instant access","From any device"],["☁","Seamless sync","Keep files in sync"],["◖","Help when you need it","OneDock support"]]){const item=add("div","",trust,"storage-trust-item");add("span",icon,item,"storage-trust-icon");const copy=add("div","",item);add("strong",label,copy);add("small",detail,copy);}
 const comparison=add("details","",panel,"compact-comparison");comparison.id="features";add("summary","Compare all features",comparison);queueMicrotask(()=>{const target=panel.querySelector("#features");if(target?.isConnected)installFeatureGroupControls(target);});document.querySelector('.settings-nav a[href="#features"]')?.addEventListener("click",()=>{comparison.open=true;});
 add("p","Compare individual applications. Included features remain subject to service availability; unpublished allowances are not promised.",comparison);
 for(const [name,rows] of featureGroups){const d=add("details","",comparison,"feature-group");add("summary",name,d);const table=add("table","",d,"compare-table");const head=table.createTHead().insertRow();for(const v of ["Feature","Free","Premium"]){const th=document.createElement("th");th.scope="col";th.textContent=v;head.append(th);}const body=table.createTBody();for(const row of rows){const tr=body.insertRow();for(const v of row)tr.insertCell().textContent=v;}}
 const memberships=add("section","",panel);memberships.id="memberships";add("h2","Memberships",memberships);const tiles=add("div","",memberships,"membership-grid");
 for(const [symbol,label,description,url] of [["★","Personal Premium","Choose your own storage and advanced tools.","#compare-plans"],["♧","OneDock Family","Manage your household membership and invitations.","#family-membership"],["▣","OneDock Business","Team workspaces and billing.","/business"],["◇","Gift Premium","Give prepaid storage from 100 GB to 5 TB.","#gift-premium"]]){const a=add("a","",tiles,"membership-tile");a.href=url;if(label==="Personal Premium")premiumLogo(a,"membership");else if(label==="OneDock Family")familyLogo(a,"membership");else if(label==="OneDock Business")businessLogo(a,"membership");else if(label==="Gift Premium")giftLogo(a,"membership");else add("span",symbol,a,"membership-symbol");add("strong",label,a);add("p",description,a);}
}
function enhanceFamilyMembership(){
 const root=document.querySelector("#family-membership");if(!root||root.dataset.familyRedesign==="true")return;root.dataset.familyRedesign="true";
 const status=document.createElement("section");status.className="settings-card family-membership-overview";status.innerHTML='<h2>OneDock Family membership</h2><p class="family-status-loading">Checking your family membership…</p><div class="family-feature-links"><a href="/drive">Drive &amp; storage</a><a href="/photos">Photos</a><a href="/drive?view=videos">Videos</a><a href="/drive?view=music">Music</a><a href="/office">Office</a><a href="/vault">Vault</a><a href="/sync">Backup &amp; Sync</a></div>';
 root.prepend(status);
 const style=document.createElement("style");style.textContent='.family-membership-overview{background:linear-gradient(145deg,#0b1b3c,#102b58)!important;border:1px solid #28609a!important;color:#f4f8ff!important}.family-membership-overview h2{color:#fff!important}.family-membership-overview p{color:#d7e7ff!important}.family-feature-links{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px;margin-top:16px}.family-feature-links a{padding:12px;border:1px solid #315c91;border-radius:10px;background:#10284b;color:#eaf5ff!important;text-decoration:none;font-weight:650}.family-feature-links a:hover{border-color:#39a8ff;background:#173c6c}';document.head.append(style);
 request("family").then(data=>{const p=status.querySelector("p");const active=Boolean(data.active||data.membership?.active||data.group?.status==="active");p.textContent=active?"Your Family plan is active. Manage members and invitations below.":"Your Family plan is not currently active. Review membership options and pricing below.";const badge=document.createElement("span");badge.className="service-plan";badge.textContent=active?"● Active":"○ Not active";p.before(badge);}).catch(()=>{status.querySelector("p").textContent="Family membership status is shown in the membership controls below.";});
}

async function loadUpgradeCentre(){
 const billing=document.querySelector("#billing-panel");if(!billing)return;
 const panel=document.createElement("details");panel.className="settings-card compact-upgrades";billing.before(panel);
 const heading=document.createElement("summary");heading.textContent="Manage subscriptions & feature usage";panel.append(heading);
 const add=(tag,text,host=panel)=>{const el=document.createElement(tag);el.textContent=text;host.append(el);return el;};
 const action=(host,label,endpoint,body)=>{const b=add("button",label,host);b.type="button";b.onclick=async()=>{b.disabled=true;try{const r=await request(endpoint,body);location.assign(r.url);}catch(e){add("p",e.message,host);b.disabled=false;}};};
 try{
 const [data,catalogue,usage,trial]=await Promise.all([request("subscriptions"),request("bundle-plans"),request("feature-usage"),request("trial").catch(()=>null)]);
 const effective=catalogue.plans.filter(p=>data.bundlePlans.includes(p.plan_key)).sort((a,b)=>Number(b.storage_bytes)-Number(a.storage_bytes))[0];add("p","Current membership: "+(effective?.name||effective?.plan_key||data.storagePlan));
 add("p","Bundle access: "+(data.bundlePlans.join(", ")||"None"));
 for(const service of ["drive","photos","bundle"]){
 const records=data.subscriptions.filter(s=>s.service===service&&["active","trialing","past_due"].includes(s.status));
 if(!records.length&&!(service==="bundle"&&data.bundlePlans.length))continue;
 const row=add("div","");add("h4",service==="bundle"?"Premium membership":service[0].toUpperCase()+service.slice(1),row);add("p",records.map(s=>s.plan+" · "+s.status).join(", ")||data.bundlePlans.join(", "),row);
 if(records.some(r=>r.source==="stripe")){action(row,"Manage billing","subscription-change",{service,operation:"manage"});if(service!=="bundle")action(row,"Review cancellation","subscription-change",{service,operation:"cancel"});}else add("p","Access is included or granted without separate Stripe billing.",row);
 if(service==="bundle"){const link=add("a","Review other plans",row);link.href="#compare-plans";}
 }
 if(trial?.enabled&&trial.stripe_conversion&&!trial.started_at&&!data.bundlePlans.length){const p=catalogue.plans.find(p=>p.plan_key==="premium");if(p)for(const period of ["monthly","annual"])if(p[period+"Available"]){const amount=p[period+"_minor"],price=new Intl.NumberFormat(undefined,{style:"currency",currency:p.currency}).format(amount/100);const b=add("button","Start "+trial.days+"-day trial, then "+price+" / "+(period==="monthly"?"month":"year"));b.type="button";b.onclick=async()=>{if(!confirm("Payment card required. Automatically renews at "+price+" per "+(period==="monthly"?"month":"year")+" after trial unless cancelled."))return;b.disabled=true;try{const r=await request("trial-checkout",{period,amount,currency:p.currency,acceptRenewal:true});location.assign(r.url);}catch(e){add("p",e.message);b.disabled=false;}};}}
 add("h4","This month's feature usage");if(!usage.usage.length)add("p","No metered operations yet.");for(const f of usage.usage)add("p",f.feature_key+" — "+f.used+" operations");
 }catch(e){add("p","Subscription information unavailable: "+e.message);}
}

async function loadSubscriptionGroups(){
 const billing=document.querySelector("#billing-panel");if(!billing)return;
 let panel=document.querySelector("#subscription-groups");
 if(!panel){panel=document.createElement("section");panel.id="subscription-groups";panel.className="membership-experience";billing.before(panel);}
 panel.replaceChildren();
 const add=(tag,text,host=panel,cls="")=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;host.append(e);return e;};
 const opened=new Set(panel.dataset.openSections?.split(",")||[]);
 const accordion=(id,label)=>{const d=add("details","",panel,"settings-card membership-section");d.id=id;const title=add("summary",label,d);title.style.cssText="cursor:pointer;font-weight:700;padding:8px 0";d.open=opened.has(id)||location.hash==="#"+id||(id==="family-membership"&&location.pathname==="/family");d.addEventListener("toggle",()=>{panel.dataset.openSections=[...panel.querySelectorAll(":scope > details[open]")].map(e=>e.id).join(",");});return d;};
 const family=accordion("family-membership","OneDock Family — manage household membership");
 const gift=accordion("gift-premium","Gift Premium — send or redeem gifts");
 const business=accordion("business-membership","OneDock Business — team memberships");
 panel.addEventListener("click",()=>{},{once:true});
 if(!panel.dataset.accordionLinks){panel.dataset.accordionLinks="true";window.addEventListener("hashchange",()=>{const target=[...panel.querySelectorAll(":scope > details")].find(d=>"#"+d.id===location.hash);if(target)target.open=true;});}
 familyLogo(family,"section");add("h2","OneDock Family",family);add("p","One recurring membership for your household. Each person gets 1 TB of private account storage and Premium applications; the owner manages invitations and billing.",family);
 giftLogo(gift,"section");add("h2","Gift Premium",gift);add("p","Choose 100 GB to 5 TB of Premium storage for 1, 3, 6 or 12 months. One payment, no automatic renewal.",gift);
 businessLogo(business,"section");add("h2","OneDock Business",business);const businessLink=add("a","Open business membership",business);businessLink.href="/business";
 const money=p=>new Intl.NumberFormat(undefined,{style:"currency",currency:p.currency}).format(p.amount/100);
 const date=v=>v?new Date(v).toLocaleDateString():null;
 const result=(host,text,error=false)=>{const p=add("p",text,host,"membership-feedback");p.setAttribute("role",error?"alert":"status");return p;};
 const field=(host,label,type="text")=>{const l=add("label",label,host);const el=add("input","",l);el.type=type;el.required=true;el.maxLength=type==="email"?254:100;return el;};
 const button=(host,label,fn,disabled=false)=>{const b=add("button",label,host);b.type="button";b.disabled=disabled;b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){result(host,e.message||"Please try again.",true);}finally{if(b.isConnected)b.disabled=disabled;}};return b;};
 const familyAction=async body=>{await request("family-write",body);await loadSubscriptionGroups();};
 const [priceResult,familyResult,groupResult,receivedResult]=await Promise.allSettled([request("membership-prices"),request("family"),request("subscription-groups"),request("received-gifts")]);
 if(!panel.isConnected)return;
 const prices=priceResult.status==="fulfilled"?priceResult.value:{seats:null,family:[],gifts:[]};
 if(prices.seats)add("p","Up to "+prices.seats+" people, including the owner. Billing and invitations are managed by the owner.",family);
 const availableFamily=prices.family.filter(p=>p.price);if(availableFamily.length){const offers=add("div","",family,"membership-price-options");for(const p of availableFamily)add("strong",money(p.price)+(p.period==="monthly"?" / month":" / year"),offers);const monthly=availableFamily.find(p=>p.period==="monthly")?.price,annual=availableFamily.find(p=>p.period==="annual")?.price;if(monthly&&annual&&annual.amount<monthly.amount*12)add("p","Annual billing saves "+money({amount:monthly.amount*12-annual.amount,currency:annual.currency})+" compared with 12 monthly payments.",family);add("p","One payment covers everyone; automatically renews unless cancelled.",family);}
 if(familyResult.status==="fulfilled"){
  const data=familyResult.value;
  for(const invitation of data.invites){
   const row=add("article","",family,"membership-record");add("strong","Invitation to "+invitation.name,row);add("p","Accept by "+date(invitation.expires_at),row);
   button(row,"Accept invitation",()=>familyAction({operation:"accept",invite:invitation.id}));
  }
  for(const g of data.groups){
   const row=add("article","",family,"membership-record");add("h3",g.name,row);add("p",(g.active?"Active":g.status==="active"?"Expired":g.status)+" · "+g.occupied+" of "+g.seat_limit+" seats · "+(g.is_owner?"Owner":"Member"),row);
   if(g.valid_until)add("p","Access through "+date(g.valid_until),row);
   if(g.is_owner){
    if(["draft","canceled"].includes(g.status)){
     const checkout=add("div","",row,"membership-price-options");
     for(const p of prices.family){const q=p.price;button(checkout,q?(p.period==="monthly"?"Monthly":"Annual")+" · "+money(q):p.period+" — unavailable",async()=>{if(!confirm("Review Family subscription at "+money(q)+" per "+(p.period==="monthly"?"month":"year")+". Automatically renews unless cancelled."))return;const r=await request("family-write",{operation:"checkout",id:g.id,period:p.period,amount:q.amount,currency:q.currency,confirm:true});location.assign(r.url);},!q);}
     if(!prices.family.some(p=>p.price))result(row,"Family checkout is not currently available.");
    }
    if(g.has_billing)button(row,"Manage billing",async()=>location.assign((await request("family-write",{operation:"portal",id:g.id})).url));
    if(g.members?.length||g.active){add("h4","Members",row);add("p","You (owner)",row);}
    for(const member of g.members??[]){const line=add("div","",row,"membership-row");add("span",member.email,line);button(line,"Remove",async()=>{if(confirm("Remove this member and their Family Premium access?"))await familyAction({operation:"remove",id:g.id,member:member.user_id});});}
    if(g.invites?.length)add("h4","Pending invitations",row);
    for(const inv of g.invites??[]){const line=add("div","",row,"membership-row");add("span",inv.email+" · expires "+date(inv.expires_at),line);button(line,"Revoke",()=>familyAction({operation:"revoke",id:g.id,invite:inv.id}));}
    if(g.active&&g.occupied+(g.invites?.length??0)<g.seat_limit){
     const form=add("form","",row);const email=field(form,"Invite by email","email");const submit=add("button","Send invitation",form);submit.type="submit";
     form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await familyAction({operation:"invite",id:g.id,email:email.value});}catch(err){result(form,err.message,true);submit.disabled=false;}};
    }
   }else button(row,"Leave family",async()=>{if(confirm("Leave this family and lose the associated Premium access?"))await familyAction({operation:"leave",id:g.id});});
  }
  if(!data.groups.some(g=>g.is_owner&&(g.active||g.status==="draft"))){
   const form=add("form","",family);add("h3","Start a family membership",form);const name=field(form,"Family name");
   const create=add("button","Create family",form);create.type="submit";create.disabled=!prices.family.some(p=>p.price);
   if(create.disabled)result(form,"Family pricing is not yet available.");
   form.onsubmit=async e=>{e.preventDefault();create.disabled=true;try{await request("subscription-draft",{kind:"family",name:name.value});await loadSubscriptionGroups();}catch(err){result(form,err.message,true);create.disabled=false;}};
  }
 }else result(family,"Could not load family memberships. Refresh to retry.",true);

 const form=add("form","",gift,"gift-purchase-form");add("h3","Send a gift",form);
 const recipient=field(form,"Recipient’s email","email");
 const planLabel=add("label","Storage plan",form),plan=add("select","",planLabel);
 plan.required=true;
 const giftOptions=prices.gifts||[];
 for(const p of giftOptions.filter((p,i,all)=>all.findIndex(x=>x.planKey===p.planKey)===i)){
   const o=add("option",p.storage+" — "+p.name,plan);o.value=p.planKey;
 }
 const durations=add("fieldset","",form,"gift-durations");add("legend","Choose a duration",durations);
 const summary=add("p","Choose a storage plan and duration.",form,"gift-total");
 let selected=null;
 const pay=add("button","Continue to secure checkout",form);pay.type="submit";pay.disabled=true;
 function renderGiftDurations(){
  durations.replaceChildren();add("legend","Choose a duration",durations);
  selected=null;pay.disabled=true;summary.textContent="Select a duration to see your total.";
  for(const months of [1,3,6,12]){
   const choice=giftOptions.find(p=>p.planKey===plan.value&&p.months===months),price=choice?.price;
   const label=add("label","",durations,"gift-duration");const radio=add("input","",label);radio.type="radio";radio.name="gift-duration";radio.value=String(months);radio.disabled=!price;
   add("strong",months===12?"1 year":months+" month"+(months===1?"":"s"),label);add("span",price?money(price):"Unavailable",label);
   radio.onchange=()=>{selected=choice;summary.textContent=choice.storage+" · "+months+" month(s) · "+money(price)+" total — no renewal";pay.disabled=false;};
  }
 }
 plan.onchange=renderGiftDurations;renderGiftDurations();
 if(!giftOptions.some(p=>p.price))result(form,"Gift checkout is not currently available.");
 const returnState=new URLSearchParams(location.search).get("gift");
 if(returnState==="success")result(form,"Payment submitted. The gift will be available when Stripe confirms payment.");
 if(returnState==="cancelled")result(form,"Checkout cancelled. You can resume or discard the unpaid gift below.");
 const openGift=async(id,choice)=>{const q=choice.price;const r=await request("gift-checkout",{id,amount:q.amount,currency:q.currency,confirm:true});location.assign(r.url);};
 form.onsubmit=async e=>{e.preventDefault();if(!selected?.price||!confirm("Send "+selected.storage+" for "+selected.months+" month(s) to "+recipient.value+" for "+money(selected.price)+"? One-time payment, no automatic renewal."))return;pay.disabled=true;try{const draft=await request("subscription-draft",{kind:"gift",email:recipient.value,planKey:selected.planKey,months:selected.months});await openGift(draft.id,selected);}catch(err){result(form,err.message+" If a draft was created, refresh to resume it.",true);pay.disabled=false;}};
 const giftName=g=>({plus:"100 GB",premium500:"500 GB",premium:"1 TB",ultimate:"2 TB",ultimate3:"3 TB",ultimate5:"5 TB"})[g.plan_key]||g.plan_name||"Premium";
 add("h3","Sent gifts and purchase history",gift);
 if(groupResult.status==="fulfilled"){
  const sent=groupResult.value.gifts;
  if(!sent.length)add("p","No gifts purchased yet.",gift);
  for(const g of sent){
   const row=add("article","",gift,"membership-record");add("strong",g.recipient_email,row);add("p",giftName(g)+" · "+g.duration_months+" months · "+g.status+(g.amount_minor!=null&&g.currency?" · "+money({amount:Number(g.amount_minor),currency:g.currency}):""),row);
   if(g.redeem_until&&g.status==="paid")add("p","Redeem by "+date(g.redeem_until)+(g.delivered_at?" · email delivered":""),row);
   if(g.access_until&&g.status==="redeemed")add("p","Premium through "+date(g.access_until),row);
   if(g.status==="draft"){
    const choice=giftOptions.find(p=>p.planKey===g.plan_key&&p.months===g.duration_months);
    button(row,choice?.price?"Resume checkout · "+money(choice.price):"Checkout unavailable",async()=>{if(confirm("Review one-time gift payment of "+money(choice.price)+"?"))await openGift(g.id,choice);},!choice?.price);
    button(row,"Discard draft",async()=>{if(confirm("Discard this unpaid gift draft?")){await request("gift-cancel-draft",{id:g.id});await loadSubscriptionGroups();}});
   }
  }
 }else result(gift,"Gift history could not be loaded.",true);
 add("h3","Gifts received",gift);
 if(receivedResult.status==="fulfilled"){
  const received=receivedResult.value.gifts;
  if(!received.length)add("p","No gifts awaiting redemption.",gift);
  for(const g of received){
   const row=add("article","",gift,"membership-record");add("strong",giftName(g)+" · "+g.duration_months+" months",row);add("p","Redeem by "+date(g.redeem_until),row);
   button(row,"Redeem gift",async()=>{await request("gift-redeem",{id:g.id});location.reload();});
  }
 }else result(gift,"Received gifts could not be loaded.",true);
 if(["#family-membership","#gift-premium","#subscription-groups"].includes(location.hash))document.querySelector(location.hash)?.scrollIntoView();
}

function storageCheckoutUrl(service,plan,period,discount=false) {
  return "/storage/checkout?"+new URLSearchParams({service,plan,period,...(discount?{discount:"used"}:{})});
}
function applicationLabel(key) {
  return ({office:"Office Premium",photos:"Photos Premium",music:"Music",videos:"Videos",backup:"Backup",transfer:"Transfer",sync:"Sync",vault:"Vault",ai:"AI"})[key] || key;
}
async function showStorageCheckout() {
  screen("Review your plan","Confirm your storage, included features and billing before payment.","");
  document.body.classList.add("account-settings","checkout-settings");
  const q=new URLSearchParams(location.search);
  const service=q.get("service"),plan=q.get("plan"),period=q.get("period");
  const add=(tag,value,host=content,cls="")=>{const el=document.createElement(tag);el.textContent=value;el.className=cls;host.append(el);return el;};
  const back=()=>{const a=add("a","← Back to storage plans");a.href="/storage";};
  if(q.get("billing")==="success"){
    heading.textContent="Payment submitted";
    description.textContent="Your subscription and storage allowance will update after Stripe confirms payment. Check your billing status before trying again.";
    back();return;
  }
  if(!["drive","bundle"].includes(service)||!["monthly","annual"].includes(period)||!plan){notice("Select a valid storage plan.",true);back();return;}
  try {
    const [catalogue,subscriptions]=await Promise.all([request(service==="drive"?"billing":"bundle-plans"),request("subscriptions")]);
    const selected=catalogue.plans.find(p=>(service==="drive"?p.id:p.plan_key)===plan);
    const amount=service==="drive"?selected?.[period]:selected?.[period+"_minor"];
    const currency=service==="drive"?catalogue.currency:selected?.currency;
    const available=service==="drive"?selected?.periods.includes(period):selected?.[period+"Available"];
    if(!selected||!available||!Number.isSafeInteger(amount)||amount<=0){notice("This plan is not currently available for the selected billing period.",true);back();return;}
    const existing=subscriptions.subscriptions.some(s=>s.service===service&&s.source==="stripe"&&["active","trialing","past_due"].includes(s.status));
    let discount=q.get("discount")==="used"&&!existing;
    let offer=q.get("billing")==="cancelled"&&!discount&&!existing;
    const money=n=>new Intl.NumberFormat("en-GB",{style:"currency",currency}).format(n/100);
    const term=period==="monthly"?"month":"year";
    const bytes=Number(service==="drive"?selected.bytes:selected.storage_bytes);
    const capacity=bytes>=1024**4?(bytes/1024**4).toLocaleString("en-GB",{maximumFractionDigits:2})+" TB":(bytes/1024**3).toLocaleString("en-GB",{maximumFractionDigits:2})+" GB";
    const features=[capacity+" cloud storage","Upload, organise and share files","Access your files across devices",...(service==="bundle"?(selected.applications||[]).map(applicationLabel):[])];
    const render=()=>{
      content.replaceChildren();notice("");
      const top=add("div","",content,"checkout-top");const link=add("a","← All plans",top);link.href="/storage";
      const layout=add("div","",content,"checkout-layout");
      const details=add("section","",layout,"checkout-card");
      if(service==="bundle")premiumLogo(details,"compact");
      add("h2",selected.name,details);add("div",capacity,details,"checkout-capacity");
      if(service==="bundle"&&selected.description)add("p",selected.description,details);
      add("h3","Included with your plan",details);
      const list=add("ul","",details,"checkout-features");for(const item of features)add("li","✓ "+item,list);
      const order=add("section","",layout,"checkout-card checkout-order");
      add("h2",offer?"Before you go…":"Order summary",order);
      if(offer){add("div","Save 10% on your first payment",order,"checkout-offer");add("p","Keep your selected plan. Your next renewal is at the regular price.",order);}
      add("p",(period==="annual"?"Annual":"Monthly")+" billing · "+currency,order);
      if(discount||offer){const discountPercent=discount&&service==="bundle"&&plan==="plus"&&period==="monthly"?50:10;add("div",money(amount),order,"checkout-original");add("div",money(Math.round(amount*(1-discountPercent/100))),order,"checkout-total");add("p",discountPercent+"% off first payment only · "+money(amount)+" / "+term+" thereafter",order);}
      else{add("div",money(amount),order,"checkout-total");add("p",existing?"Regular price per "+term+". Stripe will calculate any prorated change before confirmation.":"Billed every "+term+". Automatically renews unless cancelled.",order);}
      const pay=add("button",offer?"Accept 10% saving":existing?"Review change securely":"Continue to secure checkout",order);
      pay.type="button";
      const cancel=add("button",offer?"No thanks — return to plans":existing?"Back to plans":"Cancel checkout",order,"secondary");cancel.type="button";
      cancel.onclick=()=>{if(offer||discount||existing){location.assign("/storage");return;}offer=true;render();};
      pay.onclick=async()=>{
        if(offer){discount=true;offer=false;render();return;}
        pay.disabled=cancel.disabled=true;
        try{if(existing){const quote=await request("subscription-change",{service,operation:"preview",plan,period});const cost=new Intl.NumberFormat(undefined,{style:"currency",currency:quote.currency.toUpperCase()}).format(quote.amountDue/100);if(!confirm(quote.downgrade?"Schedule downgrade for "+new Date(quote.effectiveAt*1000).toLocaleDateString()+"? No immediate charge.":"Estimated amount due: "+cost+". Continue to Stripe for final confirmation?")){pay.disabled=cancel.disabled=false;return;}}const result=await request(existing?"subscription-change":service==="drive"?"billing-checkout":"bundle-checkout",existing?{service,operation:"change",plan,period}:{plan,period,amount,currency,acceptRenewal:true,review:true,discount});location.assign(result.url);}
        catch(error){notice(error.message||"Checkout unavailable. Please try again.",true);pay.disabled=cancel.disabled=false;}
      };
      add("p","Payment is processed securely by Stripe. Any applicable taxes are shown before payment.",order,"checkout-note");
    };
    render();
  } catch(error) {notice(error.message||"Unable to load this plan.",true);back();}
}

async function loadAddonsPage(panel){
  const section=document.createElement("section");section.className="settings-card";section.setAttribute("aria-labelledby","addons-heading");
  section.innerHTML='<div class="addon-page-intro"><span class="plan-eyebrow">ONEDOCK EXTRAS</span><h2 id="addons-heading">Explore add-ons</h2><p>Optional upgrades that add more capability to your OneDock apps.</p></div><div id="addon-status" role="status" aria-live="polite">Checking available add-ons…</div><div id="addon-catalog" class="addon-catalog"></div><div class="addon-page-actions"><a class="addon-secondary-link" href="/storage">Storage &amp; upgrade plans</a><a class="addon-secondary-link" href="/account">Account settings</a></div>';
  panel.append(section);
  const catalog=section.querySelector("#addon-catalog"),status=section.querySelector("#addon-status");
  const card=document.createElement("article");card.className="addon-product-card";
  card.innerHTML='<div class="addon-product-top"><div><span class="plan-eyebrow">ONEDOCK VAULT</span><h3>Vault</h3><p>Your personal encrypted safe for files, passwords, secure notes and important information. Vault Shield adds advanced organisation and recovery tools. Works with Free and Premium OneDock accounts.</p></div><span class="addon-product-icon" aria-hidden="true">🔐</span></div><div class="addon-feature-grid"><div>✓ Secure file storage</div><div>✓ Passwords and secure secrets</div><div>✓ Private notes and records</div><div>✓ Encrypted folders</div><div>✓ Favourites and quick access with Shield</div><div>✓ Recycle bin and restore with Shield</div><div>✓ On-device OCR document scanning</div><div>✓ Encrypted document expiry reminders</div></div><div class="addon-plan-grid"><div class="addon-plan"><h4>Monthly</h4><strong>$1.99 <small>/ month</small></strong><p>Flexible monthly subscription.</p><button type="button" data-period="monthly">Choose monthly</button></div><div class="addon-plan addon-plan-featured"><h4>Annual</h4><strong>$19.99 <small>/ year</small></strong><p>Save compared with monthly billing.</p><button type="button" data-period="annual">Choose annual</button></div></div><p class="addon-billing-note">Secure checkout is handled by Stripe. Applicable taxes, if any, are shown by Stripe before you confirm payment. No charge is made by viewing this page.</p>';
  catalog.append(card);
  const buttons=[...card.querySelectorAll("[data-period]")];
  const setStatus=(message,error=false)=>{status.textContent=message;status.dataset.error=String(error);};
  for(const button of buttons)button.addEventListener("click",async()=>{
    if(button.disabled)return;const period=button.dataset.period;buttons.forEach(b=>b.disabled=true);setStatus("Preparing secure Stripe checkout…");
    try{const result=await request("vault-shield-checkout",{period});if(!result?.url||!/^https:\/\//i.test(result.url))throw Error("Stripe did not return a secure checkout link.");location.assign(result.url);}
    catch(error){setStatus(error.message||"Checkout could not be started. Please try again.",true);buttons.forEach(b=>b.disabled=false);}
  });
  try{
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
    let response;try{response=await fetch("/api/account/vault-shield",{credentials:"same-origin",cache:"no-store",signal:controller.signal});}finally{clearTimeout(timeout);}
    if(!response.ok)throw Error("We couldn't load Vault Shield plans. Please refresh to try again.");
    const data=await response.json();
    if(data.premium){
      setStatus("Vault Shield is active on your account.");
      buttons.forEach(b=>b.hidden=true);
      const manage=document.createElement("button");manage.type="button";manage.textContent="Manage Vault Shield billing";manage.addEventListener("click",async()=>{manage.disabled=true;try{const result=await request("subscription-change",{service:"vault_shield",operation:"manage"});if(!result?.url)throw Error("Billing portal unavailable.");location.assign(result.url);}catch(error){setStatus(error.message||"Unable to open billing management.",true);manage.disabled=false;}});card.append(manage);
    }else if(!Array.isArray(data.periods)||!data.periods.length){setStatus("Vault Shield checkout is temporarily unavailable. Please try again later.",true);buttons.forEach(b=>b.disabled=true);}
    else{for(const b of buttons)b.disabled=!data.periods.includes(b.dataset.period);setStatus("Choose a plan to continue to secure checkout.");}
  }catch(error){setStatus(error.name==="AbortError"?"Plan details took too long to load. Please refresh and try again.":error.message||"Unable to load add-ons.",true);buttons.forEach(b=>b.disabled=true);}
}
async function loadAddons(){const panel=document.getElementById("billing-panel");if(!panel||document.getElementById("addons"))return;const section=document.createElement("section");section.id="addons";section.className="account-panel";const title=document.createElement("h2");title.textContent="Add-ons";section.append(title);const info=document.createElement("p");info.textContent="Optional subscriptions for Free and Premium accounts.";section.append(info);const card=document.createElement("div");card.style.cssText="border:1px solid #94a3b8;border-radius:12px;padding:16px";const name=document.createElement("h3");name.textContent="Vault Shield";card.append(name);const desc=document.createElement("p");desc.textContent="Advanced encrypted folders, favourites, file organisation, R2 storage and recycle bin. Vault Standard remains free.";card.append(desc);section.append(card);panel.append(section);try{const response=await fetch("/api/account/vault-shield",{credentials:"same-origin",cache:"no-store"});if(!response.ok)throw Error("Add-on status unavailable.");const data=await response.json();for(const [period,label] of [["monthly","$1.99 / month"],["annual","$19.99 / year · save 16%"]]){const b=document.createElement("button");b.type="button";b.textContent=label;b.disabled=data.premium||!data.periods.includes(period);b.onclick=async()=>{b.disabled=true;try{const result=await request("vault-shield-checkout",{period});location.assign(result.url);}catch(e){info.textContent=e.message;b.disabled=false;}};card.append(b);}if(data.premium){const manage=document.createElement("button");manage.textContent="Manage Vault Shield billing";manage.onclick=async()=>{try{const result=await request("subscription-change",{service:"vault_shield",operation:"manage"});location.assign(result.url);}catch(e){info.textContent=e.message;}};card.append(manage);}else if(!data.periods.length)info.textContent="Vault Shield checkout is not yet configured.";}catch(e){info.textContent=e.message;}}
