import {isVideoSource,isVideoTarget,formats,MAX_FILE} from "./convert-core.js";
import {browserCore,inputFlags} from "./convert-audio.js";
export const videoPresets=Object.freeze({
 balanced:{resolution:720,bitrate:1500,fps:30},
 small:{resolution:480,bitrate:500,fps:24},
 high:{resolution:1080,bitrate:4000,fps:30},
 compact:{resolution:360,bitrate:250,fps:24},
});
export const defaultVideoOptions=Object.freeze({...videoPresets.balanced,start:0,end:null,rotation:0,aspect:"original",aspectMode:"fit",cropX:0,cropY:0,cropWidth:0,cropHeight:0,mute:false,stripMetadata:true,thumbnailTime:0,speed:1});
const rateList=[250,500,750,1000,1500,2500,4000,6000,8000];
const fpsList=[0,5,10,15,24,25,30,50,60];
const ratios={original:0,"16:9":16/9,"9:16":9/16,"1:1":1,"4:3":4/3,"3:4":3/4};
const configs={
 mp4:{codec:"libx264",audio:"aac",mux:"mp4"},mov:{codec:"libx264",audio:"aac",mux:"mov"},mkv:{codec:"libx264",audio:"aac",mux:"matroska"},
 webm:{codec:"libvpx",audio:"libvorbis",mux:"webm"},avi:{codec:"mpeg4",audio:"libmp3lame",mux:"avi"},mpeg:{codec:"mpeg2video",audio:"mp2",mux:"mpeg"},
 gif:{codec:"gif",mux:"gif"},png:{codec:"png",mux:"image2"},jpg:{codec:"mjpeg",mux:"image2"},
};
const num=(v,d)=>Number(v??d),positive=n=>Number.isFinite(Number(n))&&Number(n)>0?Number(n):null;
const even=v=>Math.max(2,Math.floor(v/2)*2);
const round=n=>Math.round(n*1000)/1000;
export function normalizeVideoOptions(raw={}){
 const o={resolution:num(raw.resolution,720),bitrate:num(raw.bitrate,1500),fps:num(raw.fps,30),start:num(raw.start,0),end:raw.end===null||raw.end===undefined||raw.end===""?null:Number(raw.end),rotation:num(raw.rotation,0),aspect:raw.aspect??"original",aspectMode:raw.aspectMode??"fit",cropX:num(raw.cropX,0),cropY:num(raw.cropY,0),cropWidth:num(raw.cropWidth,0),cropHeight:num(raw.cropHeight,0),mute:raw.mute===true,stripMetadata:raw.stripMetadata!==false,thumbnailTime:num(raw.thumbnailTime,0),speed:num(raw.speed,1)};
 if(![0,360,480,720,1080].includes(o.resolution)||!rateList.includes(o.bitrate)||!fpsList.includes(o.fps)||![0,90,180,270].includes(o.rotation)||!Object.hasOwn(ratios,o.aspect)||!["fit","crop","stretch"].includes(o.aspectMode)||![0.25,0.5,1,2,4].includes(o.speed))throw Error("Unsupported video settings.");
 if(![o.start,o.thumbnailTime].every(n=>Number.isFinite(n)&&n>=0&&n<=86400)||o.end!==null&&(!Number.isFinite(o.end)||o.end<=o.start||o.end>86400))throw Error("Enter valid trim and thumbnail times in seconds.");
 if(![o.cropX,o.cropY,o.cropWidth,o.cropHeight].every(n=>Number.isInteger(n)&&n>=0&&n<=8192)||Boolean(o.cropWidth)!==Boolean(o.cropHeight)||(!o.cropWidth&&(o.cropX||o.cropY))||o.cropWidth===1||o.cropHeight===1)throw Error("Enter both crop width and height (at least 2 px), or leave all crop fields blank.");
 return o;
}
export function resolveVideoSettings(target,raw,input){
 if(!isVideoTarget(target))throw Error("Unsupported video output.");
 const o=normalizeVideoOptions(raw),duration=positive(input.duration),frame=target==="png"||target==="jpg",gif=target==="gif";
 if(!duration)throw Error("Video duration could not be determined.");
 const w=Number(input.width),h=Number(input.height);
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w*h>9000000||Math.max(w,h)>4096)throw Error("Source video exceeds the supported 4K dimensions.");
 const rotation=Math.abs(Number(input.rotation)||0)%180;
 let width=rotation===90?h:w,height=rotation===90?w:h;
 const pixelAspect=positive(input.sar)||1;
 if(pixelAspect>4||pixelAspect<.25)throw Error("Unsupported source pixel aspect ratio.");
 let sar=rotation===90?1/pixelAspect:pixelAspect;
 const filters=[];
 if(o.cropWidth){if(o.cropX+o.cropWidth>width||o.cropY+o.cropHeight>height)throw Error("Crop rectangle is outside the source frame.");filters.push("crop="+o.cropWidth+":"+o.cropHeight+":"+o.cropX+":"+o.cropY+":exact=1");width=o.cropWidth;height=o.cropHeight;}
 if(o.rotation===90||o.rotation===270){filters.push("transpose="+(o.rotation===90?"clock":"cclock"));[width,height]=[height,width];sar=1/sar;}
 if(o.rotation===180)filters.push("hflip","vflip");
 const displayWidth=width*sar,displayHeight=height,sourceRatio=displayWidth/displayHeight,ratio=ratios[o.aspect]||sourceRatio;
 // Presets are bounding boxes, not forced upscales. For explicit aspect ratios,
 // fit within the source's longest display edge and the selected resolution box.
 const requested=o.resolution||1080,maxShort=gif?Math.min(requested,480):requested,maxLong=maxShort*16/9;
 let boxW=ratio>=1?maxLong:maxShort,boxH=ratio>=1?maxShort:maxLong;
 const sourceLong=Math.max(displayWidth,displayHeight);
 const noUpscale=o.aspectMode!=="fit";const maxW=Math.min(boxW,sourceLong,noUpscale?displayWidth:Infinity),maxH=Math.min(boxH,sourceLong,noUpscale?displayHeight:Infinity);
 let outW=even(Math.min(maxW,maxH*ratio)),outH=even(Math.min(maxH,maxW/ratio));
 if(o.aspect==="original"){
  const scale=Math.min(1,boxW/displayWidth,boxH/displayHeight);outW=even(displayWidth*scale);outH=even(displayHeight*scale);
 }
 if(outW*outH>2073600||Math.max(outW,outH)>1920||Math.min(outW,outH)>1080)throw Error("Output exceeds the 1080p resource limit.");
 if(o.aspect==="original"||o.aspectMode==="stretch"){filters.push("scale="+outW+":"+outH+":flags=bicubic");}
 else if(o.aspectMode==="crop"){
  const scale=Math.max(outW/displayWidth,outH/displayHeight),scaledW=Math.max(outW,Math.ceil(displayWidth*scale/2)*2),scaledH=Math.max(outH,Math.ceil(displayHeight*scale/2)*2);
  filters.push("scale="+scaledW+":"+scaledH+":flags=bicubic","crop="+outW+":"+outH);
 }else{
  const scale=Math.min(outW/displayWidth,outH/displayHeight),scaledW=Math.min(outW,even(displayWidth*scale)),scaledH=Math.min(outH,even(displayHeight*scale));
  filters.push("scale="+scaledW+":"+scaledH+":flags=bicubic","pad="+outW+":"+outH+":(ow-iw)/2:(oh-ih)/2:color=black");
 }
 filters.push("setsar=1");
 let fps=o.fps||Math.min(60,positive(input.fps)||30);
 if(gif)fps=Math.min(15,fps);
 if(target==="mpeg"){const permitted=[24,25,30,50,60];if(o.fps&&!permitted.includes(fps))throw Error("MPEG requires 24, 25, 30, 50 or 60 fps.");fps=permitted.reduce((a,b)=>Math.abs(a-fps)<=Math.abs(b-fps)?a:b);}
 fps=round(fps);
 if(!frame)filters.push("fps="+fps);
 if(!frame&&o.speed!==1)filters.push("setpts="+round(1/o.speed)+"*PTS");
 const start=frame?o.thumbnailTime:o.start;
 if(start>=duration)throw Error("Selected time is outside the video.");
 if(!frame&&o.end!==null&&o.end>duration+.05)throw Error("Trim end is beyond the video duration.");
 const length=frame?0:Math.min(o.end??duration,duration)-start;
 // Source processing budget: 4K input ≤30s, 1080p ≤120s, lower ≤300s.
 const pixels=Math.max(w*h,outW*outH);
 const maxLength=gif?15:pixels>1920*1080?30:pixels>1280*720?120:300;
 if(!frame&&(length<.05||length>maxLength))throw Error("Select a clip between 0.05 and "+maxLength+" seconds for this output and source size.");
 if(gif&&outW*outH*fps*length>100000000)throw Error("GIF is too large. Choose a shorter clip or smaller resolution.");
 return {...o,start,length,width:outW,height:outH,fps,filters,frame,gif,videoIndex:input.index};
}
function fraction(s){const [a,b]=String(s||"").split(/[:/]/).map(Number);return b>0&&a>0?a/b:0;}
function probeVideo(core,path,format,still=false){
 const stdout=[];let chars=0,error=false;
 core.reset();core.setLogger(({type,message})=>{if(type==="stdout"&&chars<100000){stdout.push(message);chars+=message.length;}if(type==="stderr"&&!/^Aborted/.test(message))error=true;});
 const flags=still?[]:format==="gif"?["-protocol_whitelist","file","-f","gif"]:inputFlags(format);
 core.ffprobe("-v","error","-max_alloc","134217728",...flags,"-show_entries","stream=index,codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,duration,sample_aspect_ratio:stream_disposition=attached_pic:stream_side_data=rotation:stream_tags=rotate:format=duration","-of","json",path);
 let d;try{d=JSON.parse(stdout.join("\n"));}catch{throw Error("Invalid or unsupported video container.");}finally{core.reset();}
 const v=d.streams?.find(s=>s.codec_type==="video"&&!s.disposition?.attached_pic);
 if(error||!v)throw Error("No readable video track found.");
 return {index:Number(v.index),width:Number(v.width),height:Number(v.height),fps:fraction(v.avg_frame_rate)||fraction(v.r_frame_rate),sar:fraction(v.sample_aspect_ratio)||1,rotation:Number(v.side_data_list?.find(s=>s.rotation!==undefined)?.rotation??v.tags?.rotate??0),duration:positive(v.duration)||positive(d.format?.duration),codec:v.codec_name,hasAudio:d.streams.some(s=>s.codec_type==="audio")};
}
export function buildVideoArgs(source,target,o,{palette=false}={}){
 if(!isVideoSource(source)||!isVideoTarget(target))throw Error("Unsupported video conversion.");
 const config=configs[target];if(!Number.isInteger(o.videoIndex)||o.videoIndex<0)throw Error("Invalid video stream.");
 const args=["-hide_banner","-loglevel","error","-max_alloc","134217728","-threads","1",...inputFlags(source)];
 if(o.start)args.push("-ss",String(o.start));args.push("-i","/input.media");
 if(palette)args.push("-t",String(o.length),"-map","0:"+o.videoIndex,"-an","-sn","-dn","-filter_threads","1","-vf",o.filters.join(",")+",palettegen=max_colors=128:stats_mode=diff","-frames:v","1","-update","1","-c:v","png","-threads","1","-f","image2","/palette.png");
 else{
  if(o.gif)args.push("-protocol_whitelist","file","-i","/palette.png");
  if(o.frame)args.push("-frames:v","1","-update","1");else args.push("-t",String(o.length/o.speed));
  if(o.gif)args.push("-filter_complex_threads","1","-filter_complex","[0:"+o.videoIndex+"]"+o.filters.join(",")+"[v];[v][1:v]paletteuse=dither=bayer:bayer_scale=3[out]","-map","[out]");
  else args.push("-map","0:"+o.videoIndex,"-filter_threads","1","-vf",o.filters.join(","));
  if(o.frame||o.gif||o.mute)args.push("-an");else {args.push("-map","0:a:0?","-c:a",config.audio,"-b:a","128k","-ar","48000","-ac","2");if(o.speed!==1){const tempo=o.speed<1?Array(Math.round(Math.log2(1/o.speed))).fill("atempo=0.5"):Array(Math.round(Math.log2(o.speed))).fill("atempo=2");args.push("-filter:a",tempo.join(","));}}
  args.push("-sn","-dn","-map_chapters","-1");
  if(o.stripMetadata)args.push("-map_metadata","-1","-map_metadata:s:v","-1","-map_metadata:s:a","-1");
  args.push("-c:v",config.codec,"-threads","1");
  if(config.codec==="libx264")args.push("-preset","ultrafast","-tune","zerolatency");
  if(!o.frame&&!o.gif){args.push("-pix_fmt","yuv420p","-b:v",o.bitrate+"k");if(config.codec!=="libvpx")args.push("-maxrate",o.bitrate+"k","-bufsize",o.bitrate*2+"k");}
  if(target==="mp4"||target==="mov")args.push("-movflags","+faststart");
  if(o.gif)args.push("-loop","0");
  if(target==="jpg")args.push("-q:v","3");
  args.push("-fs",String(MAX_FILE+1),"-f",config.mux,"/output."+(target==="jpg"?"jpg":target));
 }
 return args;
}
export async function convertVideo(file,source,target,options={},progress=()=>{},loadCore=browserCore){
 if(!file||!file.size||file.size>MAX_FILE||!isVideoSource(source)||!isVideoTarget(target))throw Error("Unsupported video conversion or file size.");
 normalizeVideoOptions(options);progress(12,"Loading video engine");
 const core=await loadCore(),path="/output."+target;
 try{
  progress(25,"Reading video");core.FS.writeFile("/input.media",new Uint8Array(await file.arrayBuffer()));
  const input=probeVideo(core,"/input.media",source),o=resolveVideoSettings(target,options,input);
  let last=25;core.setLogger(()=>{});const onProgress=({progress:p,time})=>{const fraction=Number(time)>0&&!o.frame?Number(time)/1e6/o.length:Number(p);const percent=Math.max(o.gif?48:30,Math.min(94,Math.floor((o.gif?48:30)+Math.max(0,fraction)*(o.gif?46:64))));if(Number.isFinite(percent)&&percent>last){last=percent;progress(percent,"Encoding video");}};core.setProgress(onProgress);
  if(o.gif){progress(30,"Generating GIF palette");core.setProgress(()=>{});core.reset();if(core.exec(...buildVideoArgs(source,target,o,{palette:true}))!==0)throw Error("GIF palette generation failed.");core.reset();core.setProgress(onProgress);progress(48,"Encoding GIF");}
  else progress(30,o.frame?"Extracting thumbnail":"Encoding video");
  core.reset();if(core.exec(...buildVideoArgs(source,target,o))!==0)throw Error("Video conversion failed. Try another format, lower resolution or bitrate.");
  progress(96,"Checking output");const bytes=core.FS.readFile(path);
  if(!bytes.length||bytes.length>MAX_FILE)throw Error("Output is empty or exceeds 50 MiB. Reduce bitrate or duration.");
  const output=probeVideo(core,path,target,o.frame);
  if(output.width!==o.width||output.height!==o.height)throw Error("Unexpected output dimensions.");
  if(!o.frame&&(!output.duration||output.duration<o.length/o.speed-Math.max(.2,2/o.fps)))throw Error("Video was truncated. Reduce bitrate or select a shorter clip.");
  if((o.mute||o.frame||o.gif)&&output.hasAudio)throw Error("Unexpected audio track in output.");
  if(!o.mute&&!o.gif&&!o.frame&&input.hasAudio&&!output.hasAudio)throw Error("Source audio was not retained.");
  return {blob:new Blob([bytes],{type:formats[target]}),video:{inputDuration:input.duration,duration:o.frame?0:output.duration,width:output.width,height:output.height,fps:o.frame?0:output.fps,hasAudio:output.hasAudio,codec:output.codec,bitrate:o.frame?0:Math.round(bytes.length*8/output.duration/1000)}};
 }finally{for(const name of ["/input.media",path,"/palette.png"]){try{core.FS.unlink(name);}catch{}}}
}
