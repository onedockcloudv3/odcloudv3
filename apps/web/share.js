const button=document.querySelector("#download");
const message=document.querySelector("#status");
const value=location.hash.slice(1);
const fileCard=document.querySelector("#file-card");
const details=document.querySelector("#file-details");
const passwordWrap=document.querySelector("#password-wrap");
const password=document.querySelector("#share-password");
const size=value=>{const n=Number(value);if(!Number.isFinite(n)||n<0)return "—";if(n<1024)return n+" bytes";const units=["KB","MB","GB","TB"];let v=n/1024,i=0;while(v>=1024&&i<units.length-1){v/=1024;i++;}return v.toLocaleString(undefined,{maximumFractionDigits:2})+" "+units[i];};
const fileType=name=>{const ext=(name.split(".").pop()||"file").toLowerCase();return ext.length<=8?ext:"file";};
const fileIcon=ext=>({pdf:"▤",doc:"▧",docx:"▧",xls:"▦",xlsx:"▦",csv:"▦",jpg:"▧",jpeg:"▧",png:"▧",gif:"▧",mp3:"♫",wav:"♫",mp4:"▶",mov:"▶",zip:"▣",rar:"▣",txt:"≡"}[ext]||"▤");
const date=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?"—":d.toLocaleString(undefined,{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});};
async function post(action,body){const response=await fetch("/api/account/drive/"+action,{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.error||"This shared link is unavailable.");return data;}
async function loadDetails(){
 if(!/^[A-Za-z0-9_-]{43}$/.test(value)){message.textContent="This share link is invalid or has expired.";button.disabled=true;return;}
 try{
  const data=await post("shared-details",{token:value});
  document.querySelector("#file-name").textContent=data.name;
  const ext=fileType(data.name);
  document.querySelector("#file-kind").textContent=ext+" file";
  document.querySelector("#file-icon").textContent=fileIcon(ext);
  document.querySelector("#file-size").textContent=size(data.bytes);
  document.querySelector("#file-expiry").textContent=date(data.expiresAt);
  document.querySelector("#file-remaining").textContent=data.downloadsRemaining===null?"Unlimited":String(data.downloadsRemaining);
  fileCard.hidden=false;details.hidden=false;
  passwordWrap.hidden=!data.passwordProtected;
  button.disabled=false;
  message.textContent="A file has been shared with you. Check the details below before downloading.";
 }catch(error){message.textContent=error.message;button.disabled=true;}
}
button.addEventListener("click",async()=>{
 button.disabled=true;message.textContent="Preparing your download…";
 try{
  const data=await post("shared-download",{token:value,password:password.value});
  message.textContent="Your download is ready. Starting now…";
  location.assign(data.url);
 }catch(error){message.textContent=error.message;button.disabled=false;}
});
void loadDetails();
