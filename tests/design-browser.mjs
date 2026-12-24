import {createHmac} from "node:crypto";
import {chromium} from "playwright";
import AxeBuilder from "@axe-core/playwright";

const base=process.env.ZUNKO_TEST_URL;
const email=process.env.ZUNKO_TEST_EMAIL;
const password=process.env.ZUNKO_TEST_PASSWORD;
const totpSecret=process.env.ZUNKO_TEST_TOTP_SECRET??"";

if(!base) throw Error("Configure ZUNKO_TEST_URL to a deployed test environment before running browser checks.");
if(!email||!password) throw Error("Configure ZUNKO_TEST_EMAIL and ZUNKO_TEST_PASSWORD as GitHub Actions secrets.");

function decodeBase32(value){
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean=value.toUpperCase().replace(/[\s=-]/g,"");
  let bits="";
  for(const char of clean){
    const digit=alphabet.indexOf(char);
    if(digit<0) throw Error("ZUNKO_TEST_TOTP_SECRET must be a valid Base32 authenticator secret.");
    bits+=digit.toString(2).padStart(5,"0");
  }
  const bytes=[];
  for(let i=0;i+8<=bits.length;i+=8) bytes.push(parseInt(bits.slice(i,i+8),2));
  return Buffer.from(bytes);
}
function totp(secret,now=Date.now()){
  const key=decodeBase32(secret);
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));
  const digest=createHmac("sha1",key).update(counter).digest();
  const offset=digest[digest.length-1]&15;
  return ((digest.readUInt32BE(offset)&0x7fffffff)%1000000).toString().padStart(6,"0");
}
async function responseBody(response){
  return response.json().catch(()=>({message:"Response was not JSON."}));
}
async function loginRequest(context,url,headers,data){
  for(let attempt=0;attempt<16;attempt++){
    const response=await context.request.post(url.href,{headers,data});
    if(response.status()!==429||attempt===15) return response;
    const retryAfter=Number(response.headers()["retry-after"]);
    const delay=Number.isFinite(retryAfter)&&retryAfter>0?Math.min(retryAfter*1000,60000):60000;
    console.warn(`Staging login is rate limited; retrying in ${Math.ceil(delay/1000)} seconds (attempt ${attempt+1}/16).`);
    await new Promise(resolve=>setTimeout(resolve,delay));
  }
  throw Error("Staging login retry limit reached.");
}
async function signIn(context,baseUrl){
  const url=new URL("/api/account/login",baseUrl);
  const headers={Origin:new URL(baseUrl).origin};
  let response=await loginRequest(context,url,headers,{email,password});
  let body=await responseBody(response);
  if(body.twoFactorRequired===true){
    if(!totpSecret) throw Error("The staging test account requires two-factor authentication. Add its Base32 authenticator seed as the ZUNKO_TEST_TOTP_SECRET GitHub Actions secret.");
    response=await loginRequest(context,url,headers,{email,password,code:totp(totpSecret)});
    body=await responseBody(response);
  }
  if(!response.ok()||body.ok!==true){
    const reason=typeof body.message==="string"?body.message:
      typeof body.error==="string"?body.error:
      body.twoFactorRequired===true?"Two-factor authentication is required.":
      "The API did not confirm a successful sign-in.";
    throw Error(`Staging test-account sign-in failed (HTTP ${response.status()}): ${reason}. Check the GitHub Actions test-account secrets and account status; credentials are not printed.`);
  }
}

const browser=await chromium.launch();
const failures=[];
let authContext;
try{
  authContext=await browser.newContext();
  await signIn(authContext,base);
  const authenticatedState=await authContext.storageState();
  for(const theme of ["light","dark","contrast"]){
    for(const width of [390,768,1440]){
      const context=await browser.newContext({viewport:{width,height:900},storageState:authenticatedState});
      try{
        await context.addInitScript(t=>localStorage.setItem("zunko-theme",t),theme);
        const page=await context.newPage();
        await page.goto(base);
        const pref=await context.request.post(new URL("/api/account/appearance",base).href,{
          headers:{Origin:new URL(base).origin},
          data:{theme,density:"comfortable"}
        });
        const prefBody=await responseBody(pref);
        if(!pref.ok()||prefBody.ok!==true) throw Error(`Appearance save failed (HTTP ${pref.status()}).`);
        const saved=await context.request.get(new URL("/api/account/appearance",base).href);
        const savedBody=await responseBody(saved);
        if(!saved.ok()||savedBody.preferences?.theme!==theme) throw Error("Appearance preference did not persist.");
        for(const route of ["/","/home","/account","/storage","/drive","/drive?view=music","/drive?view=videos","/photos","/office","/office/writer","/office/sheets","/office/slides","/office/forms","/office/pdf","/office/notes","/business","/sync","/backup","/transfer","/vault","/download","/addons","/family","/admin","/convert","/tools","/radio"]){
          try{
            const response=await page.goto(new URL(route,base).href);
            if(!response?.ok()) throw Error("HTTP "+response?.status());
            if(new URL(page.url()).pathname==="/account"&&route!=="/account") throw Error("Authenticated route redirected to sign-in.");
            await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme,{timeout:5000});
            if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2)) throw Error("Horizontal overflow");
            const coreAppRoutes=["/drive","/drive?view=music","/drive?view=videos","/photos","/office"];
            if(coreAppRoutes.includes(route)){
              const dock=page.locator("body>.zunko-app-dock");
              if(await dock.count()!==1||!await dock.isVisible()) throw Error("Missing shared OneDock application switcher");
              if(await dock.locator("a:visible").count()!==5) throw Error("Application switcher must show Drive, Music, Photos, Videos and Office");
              if(await dock.locator('a[aria-current="page"]').count()!==1) throw Error("Application switcher must identify the active application");
              if(await page.locator("body>.zunko-bottom-nav:visible").count()) throw Error("Duplicate mobile bottom navigation on unified workspace");
              if(await page.locator('.zunko-main-menu-toggle[aria-controls="zunko-main-menu"]:visible').count()) throw Error("Duplicate hamburger");
              if(route==="/photos"){
                const layout=await page.evaluate(()=>{
                  const root=document.querySelector(".photos-workspace"),side=document.querySelector(".photos-sidebar"),content=document.querySelector(".photos-workspace>.photos");
                  if(!root||!side||!content)return null;
                  const a=side.getBoundingClientRect(),b=content.getBoundingClientRect(),style=getComputedStyle(root);
                  return {display:style.display,columns:style.gridTemplateColumns,sideLeft:a.left,sideRight:a.right,contentLeft:b.left,toggle:getComputedStyle(side.querySelector(".workspace-mobile-menu-toggle")).display,options:getComputedStyle(side.querySelector(".workspace-mobile-menu-options")).display};
                });
                if(!layout) throw Error("Photos workspace or sidebar is missing");
                if(width>650){
                  if(layout.display!=="grid"||layout.contentLeft<layout.sideRight-2||layout.sideLeft>2||layout.sideRight>300) throw Error("Photos sidebar is not fixed on the left of the gallery");
                  if(layout.toggle!=="none"||layout.options==="none") throw Error("Desktop Photos navigation should remain expanded in the left sidebar");
                }else{
                  if(layout.toggle==="none"||layout.options!=="none") throw Error("Narrow Photos navigation should use its collapsible menu");
                }
              }
              if(width<=1040){
                const rect=await dock.boundingBox();
                if(!rect||rect.x<0||rect.x+rect.width>width+2) throw Error("Application switcher exceeds viewport width");
                await dock.locator('a[href="/office"]').scrollIntoViewIfNeeded();
                if(!await dock.locator('a[href="/office"]').isVisible()) throw Error("Office is missing from the horizontally scrollable application switcher");
              }
            } else if(width<=1040&&route!=="/"){
              const nav=page.locator("body>.zunko-bottom-nav");
              if(await nav.count()!==1||!await nav.isVisible()) throw Error("Missing shared mobile navigation");
              if(await page.locator('.zunko-main-menu-toggle[aria-controls="zunko-main-menu"]:visible').count()) throw Error("Duplicate hamburger");
              for(const position of [0,1]){
                await page.evaluate(p=>window.scrollTo(0,p*document.documentElement.scrollHeight),position);
                await page.waitForTimeout(100);
                const rect=await nav.boundingBox();
                if(!rect||Math.abs(rect.y+rect.height-900)>3||rect.x<0||rect.x+rect.width>width+2) throw Error("Mobile navigation not fixed to viewport");
                if(await nav.locator("a:visible").count()!==5) throw Error("Missing navigation tabs");
              }
            }
            const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
            if(result.violations.length) throw Error(result.violations.map(v=>v.id).join(", "));
          }catch(error){
            failures.push(`${theme} ${width} ${route}: ${error.message}`);
          }
        }
      }catch(error){
        failures.push(`${theme} ${width} sign-in/setup: ${error.message}`);
      }finally{
        await context.close();
      }
    }
  }
}finally{
  await authContext?.close();
  await browser.close();
}
if(failures.length) throw Error(failures.join("\\n"));
console.log("Browser audit passed for light, dark and high-contrast themes at 390px, 768px and 1440px.");
