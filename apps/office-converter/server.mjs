import {execFile} from "node:child_process";
import {mkdir,mkdtemp,readFile,rm,stat,writeFile} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {promisify} from "node:util";

const maxBytes=5_000_000;
const formats = new Map([["/convert/doc",["doc","docx:Office Open XML Text"]],
  ["/convert/xls",["xls","xlsx:Calc MS Excel 2007 XML"]],["/convert/ppt",["ppt","pptx:Impress MS PowerPoint 2007 XML"]]]);
const compoundFile = Buffer.from("d0cf11e0a1b11ae1","hex");
const exec=promisify(execFile);
let busy=false;

export function createConverter() {
  return createServer({requestTimeout:15_000},async (req,res)=>{
    if(req.method==="GET" && req.url==="/health") return res.writeHead(200).end("ok");
    const selected=formats.get(req.url);
    if(req.method!=="POST" || !selected) return res.writeHead(404).end();
    if(busy) return res.writeHead(503).end();
    if(req.headers["content-type"]!=="application/octet-stream") return res.writeHead(415).end();
    const length=Number(req.headers["content-length"]);
    if(!Number.isSafeInteger(length)||length<8) return res.writeHead(400).end();
    if(length>maxBytes) return res.writeHead(413).end();
    busy=true;
    let dir;
    try{
      const parts=[];
      let size=0;
      for await(const part of req.iterator({destroyOnReturn:false})){
        size+=part.length;
        if(size>length) return res.writeHead(413).end();
        parts.push(part);
      }
      const input=Buffer.concat(parts,size);
      if(size!==length || !input.subarray(0,8).equals(compoundFile)) return res.writeHead(422).end();
      const [extension,filter]=selected;
      dir=await mkdtemp(join(tmpdir(),"office-convert-"));
      const profile=join(dir,"profile");
      await mkdir(join(profile,"user"),{recursive:true});
      await writeFile(join(profile,"user","registrymodifications.xcu"),`<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
</oor:items>`);
      const original=join(dir,"source."+extension);
      await writeFile(original,input,{mode:0o600});
      await exec("libreoffice",["-env:UserInstallation="+pathToFileURL(profile).href,"--headless","--norestore",
        "--convert-to",filter,"--outdir",dir,original],{timeout:20_000,killSignal:"SIGKILL",maxBuffer:64*1024,
        env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir,LANG:"C.UTF-8",SAL_USE_VCLPLUGIN:"svp"}});
      const output=join(dir,"source."+filter.split(":")[0]);
      const meta=await stat(output);
      if(meta.size>maxBytes) return res.writeHead(413).end();
      const converted=await readFile(output);
      await rm(dir,{recursive:true,force:true});
      dir=undefined;
      res.writeHead(200,{"Content-Type":"application/octet-stream","Content-Length":converted.length}).end(converted);
    }catch{
      if(!res.destroyed)res.writeHead(422).end();
    }finally{
      if(dir)await rm(dir,{recursive:true,force:true}).catch(()=>{});
      busy=false;
    }
  });
}

createConverter().listen(Number(process.env.PORT||10000),"0.0.0.0");
