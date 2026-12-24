import {MAX_FILE,MAX_BATCH,MAX_TOTAL,isVideoSource} from "./convert-core.js";
const largeImages=new Set(["png","jpg","webp","bmp"]);
export function localLimits(premium=false){return {batch:premium?25:MAX_BATCH,total:premium?200*1024**2:MAX_TOTAL,file:MAX_FILE,largeImage:premium?100*1024**2:MAX_FILE};}
export function inputLimit(source,premium=false){const limits=localLimits(premium);return largeImages.has(source)?limits.largeImage:limits.file;}
export const VIDEO_PREMIUM_MESSAGE="Video format conversion and audio extraction require Convert Premium.";
export const canAccessSource=(source,premium=false)=>premium||!isVideoSource(source);
export const isVideoFilename=name=>/\.(?:mp4|m4v|mov|webm|mkv|avi|mpeg|mpg|3gp|3g2)$/i.test(name);
export function checkInput(file,source,items,premium=false){
 if(!canAccessSource(source,premium))throw Error(VIDEO_PREMIUM_MESSAGE);
 const limits=localLimits(premium);
 if(items.length>=limits.batch)throw Error("Batch limit reached ("+limits.batch+" files).");
 if(!file.size||file.size>inputLimit(source,premium))throw Error("File exceeds the "+inputLimit(source,premium)/1024**2+" MiB limit for this format.");
 if(items.reduce((n,x)=>n+x.file.size,0)+file.size>limits.total)throw Error("Batch exceeds "+limits.total/1024**2+" MiB.");
}
export const presetFields="format-source format-target image-quality image-width image-height image-aspect image-flatten image-background batch-format doc-rotation doc-dpi doc-compression doc-ocr audio-format audio-bitrate audio-sample-rate audio-channels audio-normalize audio-strip video-format video-bitrate video-resolution video-fps video-mute video-strip archive-format archive-level archive-create-format".split(" ");
