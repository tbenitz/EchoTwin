// Real-time microphone path. Only the worker's converted PCM reaches the output.
import capture from './capture.worklet'
import backend from './inference.worklet'
import {LivePipeline,LiveTake} from './pipeline.js'

const installed = new WeakSet()
function url(text){return URL.createObjectURL(new Blob([text],{type:'text/javascript'}))}
async function install(ctx){
 if(installed.has(ctx))return
 if(!ctx.audioWorklet)throw Error('AudioWorklet is unavailable. Use Chrome with the downloaded app or HTTPS.')
 // Chrome can reject a blob worklet when running directly from file://.
 try{await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,'+encodeURIComponent(capture))}
 catch(e){
  const file=url(capture)
  try{await ctx.audioWorklet.addModule(file)}
  catch{throw Error('Could not start audio capture in this browser. Try Record & change voice.')}
  finally{URL.revokeObjectURL(file)}
 }
 installed.add(ctx)
}

export async function startStream({V,profile,ctx,acceleration,monitor,getMic,signal,progress,onDone,onError,onStats}){
 let worker,encoder,src,mic,node,gain,meter,disposed=false,stopping=false
 const requests=new Map()
 let intake=[],encoding=false,received=0
 let pending=[],running=false,closed=false,flushSent=false,offset=0,provider='',waiting=0,lastRtf=0,timer
 const rate=ctx.sampleRate,take=new LiveTake(0,rate)
 function cleanup(){
  if(disposed)return
  disposed=true;clearTimeout(timer);signal.removeEventListener('abort',abort)
  mic?.getTracks().forEach(t=>{t.onended=null;t.stop()})
  src?.disconnect();node?.disconnect();meter?.disconnect();gain?.disconnect()
  if(node){node.port.onmessage=null;node.port.close()}
  worker?.terminate();encoder?.terminate();pending=[];intake=[]
  for(const reject of requests.values())reject(new DOMException('Stopped','AbortError'))
  requests.clear()
 }
 function abort(){cleanup()}
 function fail(e){if(!disposed){cleanup();onError(e)}}
 signal.addEventListener('abort',abort,{once:true})
 async function request(data,transfer=[],destination=worker){
  if(disposed)throw new DOMException('Stopped','AbortError')
  return new Promise((resolve,reject)=>{
   requests.set(destination,reject)
   destination.onmessage=({data:m})=>{
    if(m.progress){progress(m.progress);return}
    requests.delete(destination)
    if(m.error)reject(Error(m.error));else resolve(m.result)
   }
   destination.onerror=e=>{requests.delete(destination);reject(Error(e.message||'The live engine stopped.'))}
   destination.postMessage(data,transfer)
  })
 }
 function stop(){
  if(disposed||stopping)return
  stopping=true;node.port.postMessage({type:'finish'})
  onStats({finishing:true})
  clearTimeout(timer)
  timer=setTimeout(()=>fail(Error('Conversion took too long. Try converting a recording.')),60000)
 }
 try{
  await ctx.resume();await install(ctx)
  signal.throwIfAborted()
  V.release()
  const target=V.resolveProfile(profile)
  if(!target)throw Error('Choose a clone or Resonance voice first.')
  progress('Opening Resonance Live…')
  const assets=await V.streamAssets('compact',{signal,progress})
  signal.throwIfAborted()
  const text=await new Response(assets.worker.stream().pipeThrough(new DecompressionStream('gzip'))).text()
  const end=text.lastIndexOf('self.onmessage=async({data:l})')
  if(end<0||!text.includes('async function h8('))throw Error('The streaming runtime is missing. Re-extract the complete app.')
  signal.throwIfAborted()
  const script=url(text.slice(0,end)+backend+'\n})();')
  try{
   worker=new Worker(script)
   if((navigator.hardwareConcurrency||4)>=4&&(navigator.deviceMemory||8)>=4){
    try{encoder=new Worker(script)}catch{}
   }
  }finally{URL.revokeObjectURL(script)}
  progress('Warming up the conversion model…')
  const parallel=encoder?request({task:'encoder',graphs:{fbank:assets.graphs.fbank,asr:assets.graphs.asr},wasm:assets.wasm},[],encoder).catch(()=>{encoder.terminate();encoder=null}):Promise.resolve()
  const started=await request({task:'start',profile:target,precision:'compact',acceleration,graphs:assets.graphs,wasm:assets.wasm})
  await parallel
  signal.throwIfAborted()
  provider=started.provider
  const engine=new LivePipeline({backend:'stream'},rate,.16,'auto',async(pcm,opts)=>{
   const encoded=opts.encoded
   const out=await request({task:'block',pcm,reset:opts.reset,steps:opts.steps,encoded},encoded?[pcm.buffer,encoded.buffer]:[pcm.buffer])
   if(out.provider)provider=out.provider
   return out
  })
  // Encode block N+1 while the voice worker renders N. Never reorder
  // blocks or skip syllables under load. The serial path uses the same calls.
  async function enqueue(){
   if(encoding||disposed)return
   encoding=true
   try{
    while(intake.length&&!disposed){
     const block={pcm:intake.shift(),reset:received++===0}
     const result=encoder?await engine.prepare(block,{encode:(pcm,reset)=>request({task:'encode',pcm,reset},[],encoder)}):block
     if(disposed)return
     pending.push(result);pump()
    }
   }catch(e){fail(e)}finally{encoding=false;pump()}
  }
  async function pump(){
   if(running||disposed)return
   running=true
   try{
    while(pending.length&&!disposed){
     const block=pending.shift()
     const r=await engine.process(block,pending.length+intake.length)
     if(disposed)return
     take.append(r.converted,offset);offset+=r.converted.length
     node.port.postMessage({type:'audio',pcm:r.output},[r.output.buffer])
     lastRtf=r.rtf
     onStats({provider,count:r.blocks,rtf:lastRtf,latency:waiting+(intake.length+pending.length)*.16,steps:r.steps,input:r.input,output:r.outputRms,finishing:stopping})
    }
    if(closed&&!encoding&&!intake.length&&!flushSent&&!disposed){flushSent=true;node.port.postMessage({type:'flush'})}
   }catch(e){fail(e)}finally{running=false}
  }
  progress('Allow your microphone in Chrome…')
  mic=await getMic()
  if(disposed){mic.getTracks().forEach(t=>t.stop());signal.throwIfAborted()}
  src=ctx.createMediaStreamSource(mic)
  node=new AudioWorkletNode(ctx,'resonance-stream',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'})
  meter=ctx.createAnalyser();gain=ctx.createGain();gain.gain.value=monitor?1:0
  node.connect(meter).connect(gain).connect(ctx.destination)
  for(let t of mic.getTracks())t.onended=stop
  node.onprocessorerror=()=>fail(Error('Microphone processing stopped.'))
  node.port.onmessage=({data:m})=>{
   if(disposed)return
   if(m.type==='chunk'){
    intake.push(m.pcm);enqueue()
    if(intake.length+pending.length>=30&&!stopping){onStats({overload:true});stop()}
   }
   if(m.type==='metrics')waiting=m.queued/rate
   if(m.type==='mark'&&m.action==='finish'){take.stop(m.frame);src.disconnect();mic.getTracks().forEach(t=>t.stop())}
   if(m.type==='captureEnd'){closed=true;pump()}
   if(m.type==='drained'&&flushSent){
    const data=take.finish()
    if(!data.length||!data.some(x=>Math.abs(x)>.0002)){fail(Error('No converted speech detected. Check your input and speak for several seconds.'));return}
    const b=new AudioBuffer({length:data.length,numberOfChannels:1,sampleRate:16000})
    b.copyToChannel(data,0);cleanup();onDone(b)
   }
  }
  node.port.postMessage({type:'config',seconds:.16,bufferSeconds:.28,preserve:true})
  src.connect(node)
  timer=setTimeout(stop,600000)
  return {meter,stop,cancel:cleanup,provider,listen(on){gain.gain.setTargetAtTime(on?1:0,ctx.currentTime,.01)}}
 }catch(e){cleanup();throw e}
}
