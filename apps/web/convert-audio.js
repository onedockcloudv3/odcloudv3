import {audioOutputs,isAudioSource,formats,MAX_FILE} from "./convert-core.js";
export const MAX_AUDIO_SECONDS=1800;
export const audioPresets=Object.freeze({balanced:{bitrate:192,sampleRate:0,channels:0},small:{bitrate:96,sampleRate:32000,channels:0},speech:{bitrate:64,sampleRate:16000,channels:1},high:{bitrate:320,sampleRate:48000,channels:0}});
export const defaultAudioOptions=Object.freeze({...audioPresets.balanced,start:0,end:null,normalize:false,stripMetadata:true});
const rates=[8000,12000,16000,22050,24000,32000,44100,48000,96000];
const bitrates=[32,48,64,96,128,160,192,224,256,320];
const demuxers=Object.freeze({mp3:"mp3",wav:"wav",flac:"flac",aac:"aac",ogg:"ogg",opus:"ogg",m4a:"mov",mp4:"mov",mov:"mov",webm:"matroska",mkv:"matroska",avi:"avi",mpeg:"mpeg","3gp":"mov"});
const codecOptions=Object.freeze({mp3:["libmp3lame","mp3"],wav:["pcm_s16le","wav"],flac:["flac","flac"],aac:["aac","adts"],ogg:["libvorbis","ogg"],m4a:["aac","ipod"],opus:["libopus","opus"]});
export function normalizeAudioOptions(o={}){
 const bitrate=Number(o.bitrate??192),sampleRate=Number(o.sampleRate??0),channels=Number(o.channels??0),start=Number(o.start??0),end=o.end===undefined||o.end===null||o.end===""?null:Number(o.end);
 if(!bitrates.includes(bitrate)||![0,...rates].includes(sampleRate)||![0,1,2].includes(channels))throw Error("Unsupported audio bitrate, sample rate or channel count.");
 if(!Number.isFinite(start)||start<0||start>86400||end!==null&&(!Number.isFinite(end)||end<=start||end>86400))throw Error("Enter a valid trim start and end in seconds.");
 return {bitrate,sampleRate,channels,start,end,normalize:o.normalize===true,stripMetadata:o.stripMetadata!==false};
}
const finitePositive=n=>Number.isFinite(Number(n))&&Number(n)>0?Number(n):null;
export function resolveAudioSettings(target,options,input){
 if(!audioOutputs.includes(target))throw Error("Unsupported audio output.");
 const o=normalizeAudioOptions(options),duration=finitePositive(input.duration);
 if(!duration)throw Error("Audio duration could not be determined.");
 if(o.start>=duration)throw Error("Trim start is beyond the end of the audio.");
 if(o.end!==null&&o.end>duration+0.05)throw Error("Trim end is beyond the end of the audio.");
 const length=Math.min(o.end??duration,duration)-o.start;
 if(length>MAX_AUDIO_SECONDS)throw Error("Select a clip of 30 minutes or less.");
 if(length<0.05)throw Error("Choose at least 0.05 seconds of audio.");
 const allowed=target==="opus"?[8000,12000,16000,24000,48000]:target==="mp3"?rates.filter(r=>r<=48000):rates;
 let sampleRate=o.sampleRate||Number(input.sampleRate);
 if(!allowed.includes(sampleRate)){if(o.sampleRate)throw Error(target.toUpperCase()+" does not support the selected sample rate. Choose Original or a compatible rate.");sampleRate=target==="opus"?48000:44100;}
 const channels=o.channels||Math.max(1,Math.min(2,Number(input.channels)||2));
 if(target==="mp3"&&sampleRate<=24000&&o.bitrate>160)throw Error("Choose 160 kbps or below for MP3 at this sample rate.");
 if(target==="ogg"&&channels===1&&o.bitrate>256)throw Error("Choose 256 kbps or below for mono OGG.");
 if(target==="wav"&&length*sampleRate*channels*2+1024>MAX_FILE)throw Error("Uncompressed WAV would exceed 50 MiB. Trim the audio or lower the sample rate.");
 return {...o,length,sampleRate,channels};
}
export const inputFlags=source=>["-protocol_whitelist","file","-f",demuxers[source]];
export function buildAudioArgs(source,target,settings){
 if(!isAudioSource(source)||!audioOutputs.includes(target))throw Error("Unsupported audio conversion.");
 const [codec,mux]=codecOptions[target],o=settings;
 const args=["-hide_banner","-loglevel","error","-max_alloc","134217728","-threads","1",...inputFlags(source)];
 if(o.start)args.push("-ss",String(o.start));
 args.push("-i","/input.media");
 args.push("-t",String(o.length),"-map","0:a:0","-vn","-sn","-dn","-map_chapters","-1");
 if(o.stripMetadata)args.push("-map_metadata","-1","-map_metadata:s:a","-1");
 if(o.normalize)args.push("-filter_threads","1","-af","loudnorm=I=-16:TP=-1.5:LRA=11");
 args.push("-c:a",codec,"-ar",String(o.sampleRate),"-ac",String(o.channels),"-threads","1");
 if(target==="flac")args.push("-compression_level","8");
 else if(target!=="wav")args.push("-b:a",o.bitrate+"k");
 if(target==="m4a")args.push("-movflags","+faststart");
 args.push("-fs",String(MAX_FILE+1),"-f",mux,"/output.media");
 return args;
}
function probe(core,path,source){
 const stdout=[];let error=false,characters=0;
 core.setLogger(({type,message})=>{if(type==="stdout"&&characters<100000){stdout.push(message);characters+=message.length;}if(type==="stderr"&&!/^Aborted/.test(message))error=true;});
 core.reset();
 // This core writes JSON even when ffprobe's return code is -1 on successful exit.
 core.ffprobe("-v","error","-max_alloc","134217728",...inputFlags(source),"-show_entries","stream=codec_type,codec_name,sample_rate,channels,duration:stream_disposition=attached_pic:format=duration","-of","json",path);
 let data;try{data=JSON.parse(stdout.join("\n"));}catch{throw Error("The audio container is invalid or unsupported.");}finally{core.reset();}
 const audio=data.streams?.find(s=>s.codec_type==="audio");
 if(error||!audio)throw Error("No readable audio track found.");
 const duration=finitePositive(audio.duration)||finitePositive(data.format?.duration);
 if(!duration)throw Error("Audio duration could not be determined.");
 return {duration,sampleRate:Number(audio.sample_rate),channels:Number(audio.channels),codec:audio.codec_name,hasVideo:data.streams?.some(s=>s.codec_type==="video"&&Number(s.disposition?.attached_pic)!==1)};
}
export async function browserCore(){
 const {default:createCore}=await import("/convert-audio-assets/0.12.10/ffmpeg-core.js");
 const wasmURL=new URL("/convert-audio-assets/0.12.10/ffmpeg-core.wasm",self.location.href).href;
 return createCore({mainScriptUrlOrBlob:self.location.href+"#"+btoa(JSON.stringify({wasmURL,workerURL:""}))});
}
export async function convertAudio(file,source,target,options={},progress=()=>{},loadCore=browserCore,authorizeVideo=null){
 if(!file||file.size<1||file.size>MAX_FILE||!isAudioSource(source)||!audioOutputs.includes(target))throw Error("Unsupported audio conversion or file size.");
 normalizeAudioOptions(options);
 progress(12,"Loading audio engine");
 const core=await loadCore();progress(25,"Reading audio");
 try{
  core.FS.writeFile("/input.media",new Uint8Array(await file.arrayBuffer()));
  const input=probe(core,"/input.media",source);if(input.hasVideo&&authorizeVideo)await authorizeVideo();const o=resolveAudioSettings(target,options,input);
  let last=0;core.setLogger(()=>{});core.setProgress(({progress:p,time})=>{const fraction=Number(time)>0?Number(time)/1e6/o.length:Number(p);const percent=Math.max(30,Math.min(94,Math.floor(30+Math.max(0,fraction)*64)));if(Number.isFinite(percent)&&percent>last){last=percent;progress(percent,"Converting audio");}});
  progress(30,"Converting audio");core.reset();
  const status=core.exec(...buildAudioArgs(source,target,o));if(status!==0)throw Error("Audio conversion failed. Try another format, bitrate or sample rate.");
  progress(96,"Checking output");
  const bytes=core.FS.readFile("/output.media");if(bytes.length<1||bytes.length>MAX_FILE)throw Error("Converted audio exceeds 50 MiB or is empty. Reduce bitrate or trim the audio.");
  let output;try{output=probe(core,"/output.media",target);}catch{throw Error("Converted audio is incomplete. Try a smaller clip.");}
  const tolerance=Math.max(0.15,Math.min(1,o.length*0.02));
  if(output.duration<o.length-tolerance)throw Error("Converted audio was truncated. Reduce bitrate or trim it.");
  return {blob:new Blob([bytes],{type:formats[target]}),audio:{inputDuration:input.duration,duration:output.duration,sampleRate:output.sampleRate,channels:output.channels,codec:output.codec,bitrate:Math.round(bytes.length*8/output.duration/1000)}};
 }finally{for(const path of ["/input.media","/output.media"]){try{core.FS.unlink(path);}catch{}}}
}
