import {spawn} from "node:child_process";
export async function transformAudio(url:string,mode:"artwork"|"mp3"|"flac"|"wav"):Promise<Buffer>{
 const limit=mode==="artwork"?2*1024*1024:32*1024*1024;
 const args=mode==="artwork"?["-map","0:v:0","-frames:v","1","-vf","scale=600:600:force_original_aspect_ratio=decrease","-c:v","mjpeg","-f","image2pipe"]:["-map","0:a:0","-vn","-c:a",mode==="mp3"?"libmp3lame":mode==="wav"?"pcm_s16le":"flac","-f",mode];
 return new Promise((resolve,reject)=>{const p=spawn("ffmpeg",["-nostdin","-v","error","-protocol_whitelist","https,tls,tcp,http,crypto","-rw_timeout","10000000","-i",url,...args,"pipe:1"],{stdio:["ignore","pipe","ignore"]});let size=0;const chunks:Buffer[]=[];const timer=setTimeout(()=>{p.kill();reject(Error("Audio processing timed out"));},90000);p.stdout.on("data",(b:Buffer)=>{size+=b.length;if(size>limit){p.kill();reject(Error("Output exceeds processing limit"));}else chunks.push(b);});p.once("error",e=>{clearTimeout(timer);reject(e);});p.once("close",code=>{clearTimeout(timer);if(code===0&&size&&size<=limit)resolve(Buffer.concat(chunks));else reject(Error("Audio processing failed"));});});
}
