// Rewrite selected ID3v2 text frames without transcoding MPEG audio.
export function writeMusicId3(bytes,tags){
 const data=new Uint8Array(bytes),enc=new TextEncoder();
 const sync=n=>Uint8Array.of((n>>>21)&127,(n>>>14)&127,(n>>>7)&127,n&127);
 const readSync=(b,i)=>{if(b.slice(i,i+4).some(x=>x>127))throw Error("Invalid ID3 size");return b[i]*2097152+b[i+1]*16384+b[i+2]*128+b[i+3];};
 const fields={title:"TIT2",artist:"TPE1",album:"TALB",genre:"TCON",year:"TDRC",track:"TRCK",disc:"TPOS"};
 let version=4,end=0,frames=[];
 if(data.length>=10&&String.fromCharCode(...data.slice(0,3))==="ID3"){
  version=data[3];if(![3,4].includes(version)||data[5]!==0)throw Error("Unsupported ID3 layout; original preserved.");
  end=10+readSync(data,6);if(end>data.length)throw Error("Truncated ID3 tag");
  for(let p=10;p+10<=end;){if(data[p]===0)break;const id=String.fromCharCode(...data.slice(p,p+4));if(!/^[A-Z0-9]{4}$/.test(id))throw Error("Invalid ID3 frame");const size=version===4?readSync(data,p+4):new DataView(data.buffer,data.byteOffset+p+4,4).getUint32(0);if(p+10+size>end)throw Error("Truncated ID3 frame");const replaced=Object.entries(fields).some(([k,v])=>tags[k]!=null&&(id===v||k==="year"&&id==="TYER"));if(!replaced)frames.push(data.slice(p,p+10+size));p+=10+size;}
 }
 if(end>=data.length||data[end]!==255||(data[end+1]&224)!==224)throw Error("MPEG audio header not found; original preserved.");
 for(const [key,frame] of Object.entries(fields)){if(tags[key]==null)continue;const value=String(tags[key]).slice(0,250);if(!value||value.startsWith("Unknown"))continue;let body;if(version===4){body=Uint8Array.of(3,...enc.encode(value));}else{body=new Uint8Array(3+value.length*2);body.set([1,255,254]);for(let i=0;i<value.length;i++){body[3+i*2]=value.charCodeAt(i)&255;body[4+i*2]=value.charCodeAt(i)>>8;}}const header=new Uint8Array(10);header.set(enc.encode(key==="year"&&version===3?"TYER":frame));if(version===4)header.set(sync(body.length),4);else new DataView(header.buffer).setUint32(4,body.length);frames.push(header,body);}
 const size=frames.reduce((n,f)=>n+f.length,0);if(size>16777216)throw Error("ID3 tag too large");return new Blob([Uint8Array.of(73,68,51,version,0,0,...sync(size)),...frames,data.subarray(end)],{type:"audio/mpeg"});
}
