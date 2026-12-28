// OneDock DJ local audio analysis. Scores are heuristic, not source separation.
export function analyseSections(buffer,bpm,beatOffset=0){
 const sr=buffer.sampleRate,channels=buffer.numberOfChannels,duration=buffer.duration;
 const step=Math.max(1,Math.floor(sr/11025)),samples=Math.floor(buffer.length/step),frames=Math.max(1,Math.floor(duration));
 const data=Array.from({length:channels},(_,c)=>buffer.getChannelData(c));
 const rms=new Float32Array(frames),centroid=new Float32Array(frames),side=new Float32Array(frames);
 for(let f=0;f<frames;f++){
  const start=f*11025,end=Math.min(samples,start+11025);let energy=0,weighted=0,weight=0,mid=0,stereo=0;
  for(let i=start;i<end;i+=2){const l=data[0]?.[Math.min(buffer.length-1,i*step)]||0,r=data[1]?.[Math.min(buffer.length-1,i*step)]||l;for(let c=0;c<channels;c++){const v=data[c]?.[Math.min(buffer.length-1,i*step)]||0;energy+=v*v;const a=Math.abs(v);weighted+=a*(c===0?700:c===1?1700:1200);weight+=a;}mid+=(l+r)*(l+r);stereo+=(l-r)*(l-r)}
  const n=Math.max(1,Math.ceil((end-start)/2));rms[f]=Math.sqrt(energy/(n*channels));centroid[f]=weight?weighted/weight:0;side[f]=stereo/(mid+stereo+1e-9);
 }
 const sorted=[...rms].sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length*.5)]||0,p85=sorted[Math.floor(sorted.length*.85)]||median;
 const threshold=Math.max(.0008,median*.68,p85*.12);
 let introEnd=0;while(introEnd<Math.min(frames*.35,frames)&&rms[introEnd]<threshold)introEnd++;
 let outroStart=frames-1;while(outroStart>frames*.65&&rms[outroStart]<threshold)outroStart--;
 const phraseBoundaries=[],barSeconds=bpm>0?240/bpm:0;
 if(barSeconds)for(const size of [8,16,32])for(let t=Math.max(0,beatOffset);t<duration;t+=barSeconds*size)phraseBoundaries.push({time:t,bars:size});
 const vocalFrames=Array.from(centroid,(c,i)=>c>600&&c<2700&&side[i]<.34&&rms[i]>threshold);
 const vocalLikelihood=vocalFrames.filter(Boolean).length/frames,breakdowns=[];
 for(let i=3;i<frames-8;i++){if(rms[i]<median*.72&&rms[i+1]<median*.72&&rms[i+2]<median*.72){let peak=0;for(let j=i+3;j<Math.min(frames,i+16);j++)peak=Math.max(peak,rms[j]);if(peak>Math.max(median*1.4,.004))breakdowns.push({start:i,drop:i+3,confidence:Math.min(1,peak/(median*2+1e-6))});}}
 return {duration,medianRms:median,introEnd,outroStart,vocalLikelihood,vocalFrames,breakdowns:breakdowns.slice(0,10),phraseBoundaries,frameRms:Array.from(rms),confidence:{sections:Math.min(1,frames/90),vocal:Math.min(.7,.25+Math.abs(vocalLikelihood-.5)),phrases:barSeconds?.65:0}};
}
export function phraseAlignedStart(analysis,desired){
 const times=(analysis?.phraseBoundaries||[]).map(p=>p.time).filter(t=>t<=analysis.duration-1);
 return times.length?times.reduce((best,t)=>Math.abs(t-desired)<Math.abs(best-desired)?t:best,times[0]):Math.max(0,desired);
}
