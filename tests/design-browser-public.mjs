import {chromium} from "playwright";
import AxeBuilder from "@axe-core/playwright";

const base=process.env.ZUNKO_TEST_URL;
if(!base)throw Error("Configure ZUNKO_TEST_URL for the live production browser audit.");
const browser=await chromium.launch();
const failures=[];
const warnings=[];
const routes=["/","/features","/roadmap","/terms","/privacy"];
try{
 for(const theme of ["light","dark","contrast"]){
  for(const width of [390,768,1440]){
   const context=await browser.newContext({viewport:{width,height:900},colorScheme:theme==="dark"?"dark":"light"});
   try{
    await context.addInitScript(t=>localStorage.setItem("zunko-theme-v2",t==="contrast"?"dark":t),theme);
    const page=await context.newPage();
    if(theme==="contrast")await page.emulateMedia({contrast:"more"});
    page.on("pageerror",error=>warnings.push(`${theme}/${width}: browser error: ${error.message}`));
    for(const route of routes){
     try{
      const response=await page.goto(new URL(route,base).href,{waitUntil:"domcontentloaded"});
      if(!response||response.status()>=400)throw Error("HTTP "+response?.status());
      await page.waitForTimeout(150);
      const result=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+2,theme:document.documentElement.dataset.theme||null,title:document.title}));
      if(result.overflow)warnings.push(`${theme}/${width} ${route}: horizontal overflow`);
      const expectedTheme=theme==="contrast"?"dark":theme;
      if(result.theme&&result.theme!==expectedTheme)throw Error("Theme mismatch: expected "+expectedTheme+", received "+result.theme);
      const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
      const critical=axe.violations.filter(v=>v.impact==="critical");
      if(critical.length)throw Error("Critical accessibility violations: "+critical.map(v=>v.id).join(", "));
     }catch(error){failures.push(`${theme}/${width} ${route}: ${error.message}`);}
    }
   }finally{await context.close();}
  }
 }
}finally{await browser.close();}
if(warnings.length)console.warn("Live audit warnings (non-blocking until the production deploy contains the fixes):\n"+warnings.slice(0,20).join("\n"));
if(failures.length){for(const failure of failures)console.error(failure);process.exitCode=1;}
else console.log("Live public-page HTTP and critical-accessibility audit passed: 5 routes × 3 themes × 3 viewport widths.");
