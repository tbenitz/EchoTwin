/*! webm-muxer
MIT License

Copyright (c) 2022 Vanilagy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import {Muxer,StreamTarget} from 'webm-muxer';

// The muxer patches the header, duration and seek table after encoding. Preserve
// each immutable media region as a Blob rather than growing a giant ArrayBuffer.
function sink(){
 let runs=[];
 const target=new StreamTarget({chunked:true,chunkSize:1<<20,onData(data,position){
    const end=position+data.byteLength;
    if(!data.byteLength)return;
    const out=[];
    for(const r of runs){
      if(r.end<=position||r.start>=end){out.push(r);continue}
      if(r.start<position)out.push({start:r.start,end:position,blob:r.blob.slice(0,position-r.start)});
      if(r.end>end)out.push({start:end,end:r.end,blob:r.blob.slice(end-r.start)});
    }
    out.push({start:position,end,blob:new Blob([data])});runs=out;
 }});
 return {target,finish(){
   const parts=[];let pos=0;
   for(const r of runs.sort((a,b)=>a.start-b.start)){
     if(r.start>pos)parts.push(new Uint8Array(r.start-pos));
     parts.push(r.blob);pos=r.end;
   }
   return new Blob(parts,{type:'video/webm'});
 }};
}

// Windowed sinc resampling in one 20 ms Opus packet at a time. Interpolating
// from the absolute output sample position avoids drift across long scripts.
function packetizer(audio,n){
 const channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
 const ratio=audio.sampleRate/48000,phases=256,taps=24,radius=taps/2;
 const weights=new Float32Array(phases*taps);
 const cutoff=Math.min(1,1/ratio)*.965;
 if(ratio!==1)for(let i=0;i<phases;i++){
    let sum=0;
    for(let k=0;k<taps;k++){
       const x=k+1-radius-i/phases,z=Math.PI*cutoff*x;
       const w=(Math.abs(z)<1e-10?1:Math.sin(z)/z)*(.5+.5*Math.cos(Math.PI*x/radius));
       weights[i*taps+k]=w;sum+=w;
    }
    for(let k=0;k<taps;k++)weights[i*taps+k]/=sum;
 }
 return (start,count)=>{
    const data=new Float32Array(n*count);
    for(let c=0;c<channels.length;c++){
       const src=channels[c],offset=(c%n)*count,gain=1/Math.ceil((channels.length-c%n)/n);
       for(let i=0;i<count;i++){
          let val;
          if(ratio===1)val=src[start+i]||0;
          else{
             const t=(start+i)*ratio,at=Math.floor(t),base=Math.floor((t-at)*phases)*taps;
             let sum=0;
             for(let k=0,j=at-radius+1;k<taps;k++,j++)if(j>=0&&j<src.length)sum+=src[j]*weights[base+k];
             val=sum;
          }
          if(Number.isFinite(val))data[offset+i]+=Math.min(1,Math.max(-1,val*gain));
       }
    }
    return new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:count,numberOfChannels:n,
      timestamp:Math.round(start*1e6/48000),data});
 };
}

export async function encode({audio,canvas,render,fps=24,signal,progress=()=>{}}){
 if(!globalThis.VideoEncoder||!globalThis.VideoFrame||!globalThis.AudioData||!globalThis.AudioEncoder)
   throw Error('WebCodecs is unavailable here. Open the downloaded app directly in Chrome.');
 if(!audio?.length||!(audio.duration>0)||!audio.numberOfChannels)throw Error('Render a voice track before exporting.');
 const width=canvas.width,height=canvas.height,channels=Math.min(2,audio.numberOfChannels);
 fps=Math.max(1,Math.min(60,Number(fps)||24));
 const frames=Math.ceil(audio.duration*fps),total=Math.round(audio.duration*48000);
 const vcfg={codec:'vp8',width,height,framerate:fps,bitrate:Math.round(Math.min(16500000,Math.max(850000,width*height*fps*.21))),latencyMode:'quality'};
 const acfg={codec:'opus',sampleRate:48000,numberOfChannels:channels,bitrate:channels===1?96000:160000};
 let fail,vc,ac,nv=0,na=0;
 function check(){
    if(signal?.aborted)throw new DOMException('Video export cancelled.','AbortError');
    if(fail)throw fail;
 }
 check();progress('Preparing video and audio…');
 const [v,a]=await Promise.all([VideoEncoder.isConfigSupported(vcfg),AudioEncoder.isConfigSupported(acfg)]);
 if(!v.supported||!a.supported)throw Error('VP8 / Opus encoding is unavailable at this size. Try a smaller video in Chrome.');
 check();
 const writer=sink(),mux=new Muxer({target:writer.target,firstTimestampBehavior:'offset',
    video:{codec:'V_VP8',width,height,frameRate:fps},audio:{codec:'A_OPUS',sampleRate:48000,numberOfChannels:channels}});
 const packet=packetizer(audio,channels),error=e=>{fail=e};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 async function space(codec,limit){
    const t=performance.now();
    while(codec.encodeQueueSize>=limit){
       check();
       if(performance.now()-t>45000)throw Error('The video encoder stalled. Try a smaller frame size.');
       await wait(5);
    }
    check();
 }
 try{
    vc=new VideoEncoder({error,output(chunk,meta){try{mux.addVideoChunk(chunk,meta);nv++}catch(e){error(e)}}});
    ac=new AudioEncoder({error,output(chunk,meta){try{mux.addAudioChunk(chunk,meta);na++}catch(e){error(e)}}});
    vc.configure(vcfg);ac.configure(acfg);
    let sample=0,lastYield=performance.now(),lastUpdate=-1e9;
    for(let i=0;i<frames;i++){
      await space(vc,3);
      const t=i/fps,next=Math.min(audio.duration,(i+1)/fps),stamp=Math.round(t*1e6);
      render(t);
      check();
      const frame=new VideoFrame(canvas,{timestamp:stamp,duration:Math.max(1,Math.round(next*1e6)-stamp),alpha:'discard'});
      try{vc.encode(frame,{keyFrame:i%Math.round(fps*2)===0})}finally{frame.close()}
      const through=i+1===frames?total:Math.min(total,Math.ceil(next*48000));
      while(sample<through){
        await space(ac,6);
        const n=Math.min(960,total-sample),pcm=packet(sample,n);
        try{ac.encode(pcm)}finally{pcm.close()}
        sample+=n;
      }
      const now=performance.now();
      if(now-lastUpdate>125||i===frames-1){
        progress('Rendering '+Math.floor((i+1)*100/frames)+'% · Frame '+(i+1)+' of '+frames);
        lastUpdate=now;
      }
      if(now-lastYield>48){await wait(0);lastYield=performance.now()}
    }
    check();progress('Finishing WebM…');
    await Promise.all([vc.flush(),ac.flush()]);check();
    if(nv!==frames||!na)throw Error('Chrome did not encode all frames. Try a smaller frame size.');
    mux.finalize();check();
    return writer.finish();
 }finally{
    for(const coder of [vc,ac])if(coder&&coder.state!=='closed')coder.close();
 }
}
