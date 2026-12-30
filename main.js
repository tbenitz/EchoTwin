import {startStream} from './live/stream.js'
import {voicePitch} from './live/pitch.js'
import * as T from 'three'
import {Portrait} from './portrait2.js'
import {buildHead,pixels,cv,encodeCanvas} from './multi/bake.js'
import {smoothSpeech} from './mouth.js'
import {Character} from './models/character.js'
import {pose,moods,captureSignature} from './motion.js'
import {analyze,liveAnalyzer} from './tracking/speech.js'
import {writeTwin,openTwin,removeTwin,download,bundle,unpack,waveFile,choose,store} from './files.js'
import {encode} from './models/video.js'

const $=id=>document.getElementById(id),Q=s=>document.querySelector(s),A=JSON.parse($('assets').textContent),V=EchoVoice,I=i=>A.svg[i]||'',esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),cap=(v,l=0,h=1)=>Math.max(l,Math.min(v,h)),uid=()=>crypto.randomUUID()
$('assets').remove()
const blob=(k,type="image/png")=>new Blob([Uint8Array.fromBase64?Uint8Array.fromBase64(A[k]):Uint8Array.from(atob(A[k]),c=>c.charCodeAt(0))],{type})
const startLine='Hi, I’m Mira. Listen to my voice, and watch how my face moves when I speak.'
const defaults=()=>({name:'Mira Ellis',kind:'portrait',mood:0,intensity:72,blink:94,contact:81,turn:30,turntable:false,motion:66,gesture:72,breath:78,asymmetry:32,sensitivity:68,lips:100,delay:0,width:100,age:100,eyes:100,eyeColor:100,hair:100,skin:100,chin:100,shirt:100,mouthWidth:100,lipColor:100,teeth:100,glasses:false,zoom:100,quality:'balanced',hidden:[],colors:{},voice:'Bella',source:'auto',routeVersion:2,speed:100,pitch:0,tone:0,energy:100,precision:'compact',steps:3,acceleration:'auto',accent:'en-us',trackStrength:100,cal:null,personality:'Warm, observant and curious. Use short, conversational replies.',styles:[],ratio:'landscape',resolution:720,subtitle:false,backdrop:'#687593',memory:false,pronounce:''})
let S=defaults(),id=uid(),asset,actor,info,custom=[],thumbs=[],section='Avatar',sub='Expression',voicePage='Voices',performPage='Camera',busy=false,job,tm,wasSaved=false,updating=false,cut=0,prev=0,hold=0
let sourceAudio=null,playback,ctx,buffer,driver,when=0,pos=0,micDriver=null,live=null,cam,rec,camMode='',audioFileName,stream,video,faceFrame,rendering=false,thumbTask=0,stages=[],chat=[],profileFiles=[],api={url:'https://api.deepseek.com/chat/completions',model:'deepseek-chat',key:''}
const manual={x:0,y:0}
let streaming=null,takeReady=false,bypass=false,streamSlow=false
const readers=()=>V.presets.filter(v=>v.kind==='kitten')
const validReader=k=>k==='auto'||readers().some(v=>v.id===k)
function profileWithOptions(v){
 const p=V.readProfile(v)
 if(Number.isFinite(v.referenceHz)&&v.referenceHz>=70&&v.referenceHz<=330)p.referenceHz=v.referenceHz
 if(validReader(v.reader))p.reader=v.reader
 return p
}
function textReader(){
 if(!isClone())return S.voice
 if(validReader(S.source)&&S.source!=='auto')return S.source
 // Measured medians of the bundled English readers on a fixed test sentence.
 const hz=S.voice?.referenceHz
 if(hz)return hz<136?'Bruno':hz<174?'Hugo':hz<202?'Leo':hz<226?'Rosie':'Kiki'
 return preset()?.gender==='Female'?'Rosie':preset()?.gender==='Male'?'Bruno':'Hugo'
}
function sameVoice(a,b){
 return a===b||!!(a?.embedding&&b?.embedding&&a.name===b.name&&a.embedding.every((x,i)=>x===b.embedding[i]))
}
function rememberVoice(){
 try{
  const key=typeof S.voice==='string'?S.voice:custom.find(v=>v.id&&sameVoice(v,S.voice))?.id
  if(key)localStorage.setItem('EchoTwin.lastVoice.v2',JSON.stringify({key,reader:S.source}))
 }catch{}
}
function resumeVoice(){
 try{
  const {key,reader}=JSON.parse(localStorage.getItem('EchoTwin.lastVoice.v2')||'{}')
  const v=custom.find(p=>p.id===key)||V.presets.find(p=>p.id===key)?.id
  if(!v)return
  S.voice=v;S.source=validReader(reader)?reader:'auto'
  if(S.voice!=='Bella')invalidate()
  identity()
 }catch{}
}
function liveControls(){
 return '<div class="stack route">'+(isClone()?'<h4>'+I('audio-lines')+' '+esc(voiceName())+'</h4>'+desc('Mic and recordings go straight to this profile. For typed text, '+esc(textReader())+' reads first, then Resonance changes the voice.')+btn('liveVoice','mic','Start live conversion','primary')+desc('Use headphones. Compact · 74 MB on first use.'):desc('Select a clone or Resonance profile above for live microphone conversion. Built-in readers only speak text.'))+'</div>'
}
function restoreControls(){
 $('liveStrip').hidden=true;$('speech').hidden=false
 for(let el of [$('panel'),Q('header'),Q('nav')])el.inert=false
 micDriver=null;streaming=null;streamSlow=false;syncAudio();resize();panel(true)
}
function endConversion(){
 if(!streaming)return
 streaming.cancel();restoreControls()
}
async function startConversion(){
 if(!isClone())throw Error('Select a voice profile first.')
 if(streaming||busy)return
 const context=ac(),name=voiceName()
 stop();endMic()
 const session=await task('Opening live conversion…',o=>startStream({
  ...o,V,ctx:context,profile:S.voice,acceleration:S.acceleration,monitor:true,getMic:()=>media('microphone'),
  onError:e=>{restoreControls();fail(e)},
  onDone:b=>{
   restoreControls();invalidate();takeReady=true;bypass=false;sourceAudio=b;audioFileName='Live take · '+name;setAudio(b);notify('Converted take ready. Press Play or download WAV.')
  },
  onStats:m=>{
   if(m.overload)$('streamNote').textContent='Conversion fell behind. Keeping the captured speech and finishing the queue.'
   if(m.count){
    if(m.count>=4&&m.rtf>1&&!streamSlow){
     streamSlow=true;resize()
     $('streamNote').textContent='Preview reduced to help audio keep up. Stop & keep finishes queued speech.'
    }
    $('levelIn').value=Math.min(1,m.input*7)
    $('levelOut').value=Math.min(1,m.output*7)
    $('streamRate').textContent=m.provider+' · '+m.steps+' step'+(m.steps===1?'':'s')+' · '+(m.rtf*160).toFixed(0)+' ms / 160 ms · '+m.latency.toFixed(1)+' s queued'
   }
   if(m.finishing){$('keepLive').disabled=true;$('keepLive').textContent='Finishing…'}
  }
 }))
 if(!session)return
 streaming=session;micDriver=liveAnalyzer(session.meter);resize()
 $('speech').hidden=true;$('liveStrip').hidden=false
 $('liveName').textContent=name
 $('streamRate').textContent=session.provider+' · Listening'
 $('streamNote').textContent='Only converted audio is played. Use headphones to prevent feedback.'
 $('levelOut').value=$('levelIn').value=0
 $('keepLive').disabled=false;$('keepLive').textContent='Stop & keep'
 $('hearLive').checked=true
 for(let el of [$('panel'),Q('header'),Q('nav')])el.inert=true
 syncAudio()
}
$('keepLive').onclick=()=>streaming?.stop()
$('dropLive').onclick=endConversion
$('hearLive').onchange=e=>streaming?.listen(e.target.checked)
$('original').onclick=()=>{
 if(!sourceAudio||takeReady)return
 bypass=!bypass;invalidate()
 if(bypass)setAudio(sourceAudio)
 else $('say').click()
}

function notify(msg,ms=3600){const t=$('toast');t.hidden=false;t.textContent=msg;clearTimeout(tm);tm=setTimeout(()=>t.hidden=true,ms)}
function fail(e){if(e?.name==='AbortError')return notify('Cancelled');console.warn(e);let m=e.message||String(e);if($('modal').open){let x=$('dialogError')||document.createElement('p');x.id='dialogError';x.style='margin-top:12px;color:#ac3c52';x.textContent=m;$('modal').append(x)}else notify(m.slice(0,460),7200)}
window.addEventListener('unhandledrejection',e=>fail(e.reason))
function progress(x){$('loadText').textContent=x}
async function task(label,fn,cancellable=true){
 if(busy)return
 busy=true;$('panel').inert=true;Q('header').inert=true;Q('nav').inert=true;$('speech').inert=true;job=new AbortController();$('loading').hidden=false;$('cancel').hidden=!cancellable;progress(label)
 try{return await fn({signal:job.signal,progress})}catch(e){fail(e)}finally{$('loading').hidden=true;busy=false;$('panel').inert=false;Q('header').inert=false;Q('nav').inert=false;$('speech').inert=false;job=null}
}
function modal(title,html){const d=$('modal');d.innerHTML='<div class="ptitle"><h2>'+esc(title)+'</h2><button class="icon quiet" id="closeDialog" aria-label="Close">'+I('x')+'</button></div><div class="stack">'+html+'</div>';$('closeDialog').onclick=()=>d.close();if(!d.open)d.showModal()}
function close(){if($('modal').open)$('modal').close()}
$('modal').addEventListener('close',()=>{if(!$('modal').open)$('modal').replaceChildren()})
const fnam=()=>S.name.replace(/[^\w .-]/g,'').trim().slice(0,52)||'EchoTwin'
function dirty(){wasSaved=false;$('status').innerHTML=I('hard-drive')+'On device'}
function preset(){return V.presets.find(v=>v.id===S.voice)}
function isClone(){return typeof S.voice==='object'||preset()?.kind==='resonance'}
function voiceName(){return typeof S.voice==='object'?S.voice.name:preset()?.name||'Voice'}
function identity(){
 $('project').innerHTML='<span class="cut">'+esc(S.name)+'</span>'+I('pencil')
 $('stageName').textContent=S.name;$('stageVoice').innerHTML=I('audio-lines')+esc(voiceName())+' · '+(isClone()?'Resonance Live':'English')
 $('orbit').hidden=!actor?.head
 $('mesh').hidden=S.kind!=='portrait';$('mesh').classList.toggle('on',!!S.wire)
 $('percent').textContent=S.zoom+'%'
}
const scene=new T.Scene(),screen=$('screen'),stage=$('stage'),renderer=(()=>{try{
 return new T.WebGLRenderer({canvas:screen,antialias:true,alpha:false,powerPreference:'low-power',preserveDrawingBuffer:true})
 }catch(e){$('loading').textContent='WebGL 2 is unavailable. Open the downloaded file directly in Chrome with graphics acceleration enabled.';throw e}})()
screen.addEventListener('webglcontextlost',e=>{e.preventDefault();job?.abort();stopInputs();V.release();notify('Graphics memory ran low. Close other tabs while Chrome restores the preview.',10000)})
screen.addEventListener('webglcontextrestored',()=>{S.quality='lite';resize();notify('Preview restored in Performance mode.')})
let camO=new T.OrthographicCamera(-1,1,1,-1,.01,30),camP=new T.PerspectiveCamera(25,1,.01,100)
scene.add(new T.HemisphereLight(0xfff9f4,0xb0b5cb,1.72))
for(let [x,y,z,h,c] of [[-2,4,3,1.88,0xfff5e8],[2,1.7,-2,2.21,0xe8eaff],[1,1,3,.65,0xd5ddff]]){
 let l=new T.DirectionalLight(c,h);l.position.set(x,y,z);scene.add(l)
}
const teeth=blob('teeth')
function resize(){
 if(rendering)return
 const w=stage.clientWidth,h=stage.clientHeight,scale=Math.min(window.devicePixelRatio||1,1.75,(streamSlow?460:streaming?760:({lite:780,balanced:1280,cinema:2048})[S.quality])/Math.max(w,h))
 if(w&&h)renderer.setSize(Math.round(w*scale),Math.round(h*scale),false)
}
function draw(t,p,closeup=false){
 if(!actor)return
 const r=screen.width/screen.height,z=S.zoom/100,ortho=S.kind==='portrait',camera=ortho?camO:camP
 if(ortho){
 let height=closeup?1.3:Math.max(2.16,1.44/r)/z
 camO.left=-height*r/2;camO.right=height*r/2;camO.top=height/2;camO.bottom=-height/2
 camO.position.set(0,closeup?.015:.005,4)
 }else{camP.aspect=r;camP.position.set(0,closeup?0:-.13,4);camP.zoom=closeup?1.32:z*Math.min(1,r*1.4)}
 camera.updateProjectionMatrix()
 renderer.setClearColor(S.backdrop)
 actor.update(p,t,S);renderer.render(scene,camera)
}
function portraitThumbs(){
 if(!actor||rendering)return
 let old=S.wire;S.wire=false
 renderer.setSize(206,164,false)
 thumbs=moods.map((m,k)=>{let pp=pose(0,{...S,intensity:88},null,null,{x:0,y:0},k);draw(0,pp,true);return screen.toDataURL('image/jpeg',.89)})
 S.wire=old;resize();frame(performance.now(),true)
}
async function loadFace(file,kind,d,next=null){
 if(!file||file.size>270e6)throw Error('Use a file under 270 MB for Chromebook memory.')
 const person=kind==='portrait'?new Portrait(scene):new Character(scene,renderer)
 let desc
 try{desc=await person.load(file,d,teeth)}
 catch(e){person.dispose();throw e}
 actor?.dispose();actor=person;info=desc;asset=file
 if(next){S=next;chat=next.memory?next.history||[]:[]}
 else{Object.assign(S,{kind,colors:{},hidden:[],zoom:100,wire:false,glasses:false});if(file.name)S.name=file.name.replace(/\.[^.]+$/,'').slice(0,52)}
 viewAngle();dirty();identity();resize();portraitThumbs();panel()
}
function clock(){return playback?cap(ctx.currentTime-when,0,buffer.duration):pos}
function performancePose(t,at){
 let sound=at!=null?driver?.(at-S.delay/1000):micDriver?.(),m=S.mood,from=prev,x=cap((performance.now()-cut)/360)
 if(at!=null&&stages.length){for(let j=0;j<stages.length;j++){if(stages[j].start>at)break;m=stages[j].mood;from=stages[j-1]?.mood??m;x=cap((at-stages[j].start)*4)}}
 const mview={...manual}
 if(sweep&&!rendering){
  let u=cap((performance.now()-sweep.time)/410)
  mview.x=wrap(manual.x-sweep.delta*(1-u*u*(3-2*u)))
  if(u>=1)sweep=null
 }
 if(actor.head&&S.turntable&&at!=null&&buffer?.duration)mview.x+=2*Math.PI*at/buffer.duration
 let p=pose(t,S,sound,rendering?null:live,mview,m,from,x*x*(3-2*x))
 if(actor.head&&sound&&!live&&!S.turntable){
  const tick=at??t,fade=at==null?1:cap(tick*2)*cap((buffer.duration-tick)*2)
  p.yaw+=fade*S.turn*.0085*(.72*Math.sin(tick*1.19)+.28*Math.sin(tick*2.18))
 }
 return p
}
// Keep a slow graphics driver from collecting a backlog of preview frames.
const gl=renderer.getContext()
let fence=null,last=0
screen.addEventListener('webglcontextlost',()=>{fence=null})
function frame(ms,once=false){
 if(!once)requestAnimationFrame(frame)
 if(!actor||rendering||(!once&&!playback&&(busy||$('modal').open||document.hidden))||(!once&&ms-last<1000/(streamSlow?12:streaming?22:S.quality==='lite'?23:S.quality==='cinema'?55:32)-1))return
 if(fence){
  if(!once&&gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)return
  gl.deleteSync(fence);fence=null
 }
 if(spinning&&actor?.head&&!once&&!busy)viewAngle(manual.x+cap(ms-last,0,96)*.00064,manual.y,true)
 last=ms
 const at=playback||hold?clock():null
 draw(ms*.001,performancePose(ms*.001,at));if(playback)wave()
 if(!gl.isContextLost()){fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush()}
}
let drag,spinning=false,sweep=null
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
function viewAngle(x=0,y=0,spin=false){
 sweep=null;spinning=spin;manual.x=wrap(x);manual.y=cap(y,-.47,.47)
 const a=Math.round(manual.x*180/Math.PI)
 $('heading').textContent=a?(a>0?'+':'')+a+'°':'Front'
 $('spin').setAttribute('aria-pressed',String(spin));$('spin').title=spin?'Pause rotation':'Rotate 360°'
}
function turnBy(delta){
 const time=performance.now(),u=sweep?cap((time-sweep.time)/410):1
 const remain=sweep?sweep.delta*(1-u*u*(3-2*u)):0
 viewAngle(manual.x+delta,manual.y)
 sweep={time,delta:remain+delta}
}
$('turnL').onclick=()=>turnBy(-Math.PI/6)
$('turnR').onclick=()=>turnBy(Math.PI/6)
$('heading').onclick=()=>{manual.y=0;turnBy(-manual.x)}
$('spin').onclick=()=>viewAngle(manual.x,manual.y,!spinning)
screen.onpointerdown=e=>{viewAngle(manual.x,manual.y);drag=[e.clientX,e.clientY,manual.x,manual.y];screen.setPointerCapture(e.pointerId)}
screen.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag[0];viewAngle(actor?.head?drag[2]+dx*5.5/Math.max(350,stage.clientWidth):cap(drag[2]+dx*.003,-.87,.87),drag[3]+(e.clientY-drag[1])*.003)}
screen.onlostpointercapture=()=>drag=null
screen.ondblclick=()=>reset()
function zoom(v){S.zoom=cap(v,60,220);identity();dirty()}
function reset(){viewAngle();zoom(100)}
screen.onwheel=e=>{e.preventDefault();zoom(S.zoom+(e.deltaY>0?-5:5))}
$('minus').onclick=()=>zoom(S.zoom-10);$('plus').onclick=()=>zoom(S.zoom+10);$('reset').onclick=reset
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen()
$('mesh').onclick=()=>{S.wire=!S.wire;identity()}
new ResizeObserver(()=>{resize();wave()}).observe(stage)
$('cancel').onclick=()=>job?.abort()
function ac(){ctx??=new AudioContext();ctx.resume();return ctx}
const fmt=x=>Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0')
function wave(){
 if(!buffer)return
 const w=$('wave'),g=w.getContext('2d'),at=clock()
 if(!w.clientWidth)return
 const W=w.clientWidth*2,H=68
 if(w.width!==W||w.height!==H){w.width=W;w.height=H}
 g.clearRect(0,0,W,H);g.lineWidth=4;g.lineCap='round'
 let a=buffer.getChannelData(0)
 for(let i=3;i<W;i+=8){let v=.05
 for(let j=0;j<20;j++)v=Math.max(v,Math.abs(a[Math.min(a.length-1,Math.floor((i+j*.4)/W*a.length))]||0))
 let h=cap(v**.68*1.15,.08,1)*26;g.strokeStyle=i/W<=at/buffer.duration?'#704fe6':'#c3c1d5';g.beginPath();g.moveTo(i,H/2-h);g.lineTo(i,H/2+h);g.stroke()
 }
 $('clock').textContent=fmt(at)+' / '+fmt(buffer.duration)
}
function syncAudio(){
 $('say').innerHTML=playback?I('pause')+'Pause':I('play')+(pos?'Resume':sourceAudio?(!buffer&&isClone()&&!bypass&&!takeReady?'Convert & play':'Play'):'Speak')
 $('counter').hidden=!!buffer;$('counter').textContent=$('line').value.length+' / 3,000'
 $('wav').hidden=$('transport').hidden=!buffer;$('halt').hidden=!playback&&!pos
 $('line').hidden=!!sourceAudio;$('audioLine').hidden=!sourceAudio
 $('original').hidden=!sourceAudio||takeReady||!isClone()
 $('original').textContent=bypass?'Use clone':'Original'
 $('audioFile').textContent=(takeReady?'':sourceAudio&&isClone()&&!bypass?voiceName()+' · ':'Original · ')+(audioFileName||'Recording')
 $('state').textContent=streaming?'Converting live':playback?'Speaking':cam?'Tracking':micDriver?'Listening':pos?'Paused':'Preview'
 wave()
}
function stop(pause=false){pos=pause?clock():0;hold=pause;if(playback){playback.onended=null;playback.stop();playback.disconnect();playback=null}syncAudio()}
function invalidate(){stop();buffer=driver=null;stages=[];syncAudio()}
function setAudio(b){buffer=b;driver=smoothSpeech(analyze(b));pos=0;hold=false;syncAudio()}
function play(){
 if(!buffer)return
 let a=ac();playback=a.createBufferSource();playback.buffer=buffer;playback.connect(a.destination)
 if(pos>=buffer.duration-.005)pos=0
 when=a.currentTime-pos;playback.start(0,pos);hold=false;playback.onended=()=>{playback?.disconnect();playback=null;pos=0;syncAudio()};syncAudio()
}
$('wave').onclick=e=>{let was=!!playback;stop();pos=cap(e.offsetX/$('wave').clientWidth)*buffer.duration;hold=true;if(was)play();syncAudio()}
$('line').oninput=()=>{invalidate();dirty()}
function useText(text){takeReady=bypass=false;sourceAudio=null;audioFileName='';if(text!==undefined)$('line').value=text;invalidate()}
$('textMode').onclick=()=>useText()
async function useAudio(file,convert=false){
 if(file.size>160e6)throw Error('Choose an audio file under 160 MB.')
 let b;try{b=await ac().decodeAudioData(await file.arrayBuffer())}catch{throw Error('Unable to read this audio. Try WAV, MP3 or WebM.')}
 if(b.duration>600)throw Error('Choose up to 10 minutes of audio.')
 takeReady=bypass=false;sourceAudio=b;audioFileName=file.name;invalidate()
 if(convert||isClone()){await prepare(true);if(buffer)play()}else{setAudio(sourceAudio);notify('Original audio ready. Select a clone to change the speaker.')}
}
$('audio').onclick=async()=>{let f=await choose('audio/*,.wav,.mp3,.m4a,.flac,.webm');if(f)await useAudio(f)}
function voiceOptions(o){return {...o,profile:S.voice,precision:S.precision,source:textReader(),steps:S.steps,acceleration:S.acceleration,accent:S.accent,pitch:S.pitch,speed:S.speed*.01}}
async function processAudio(b){
 if(!S.tone&&S.energy===100)return b
 let o=new OfflineAudioContext(b.numberOfChannels,b.length,b.sampleRate),a=o.createBufferSource(),filter=o.createBiquadFilter(),gain=o.createGain()
 a.buffer=b;filter.type='highshelf';filter.frequency.value=2400;filter.gain.value=S.tone;gain.gain.value=S.energy*.01
 a.connect(filter).connect(gain).connect(o.destination);a.start();let out=await o.startRendering();out.phonemes=b.phonemes;return out
}
async function prepare(convert=false){
 if(takeReady&&convert)throw Error('This live take is already converted. Load a fresh recording.')
 if(convert){bypass=false;invalidate()}
 if(buffer&&!convert)return buffer
 if(busy)return
 let done=await task('Rendering speech…',async o=>{
 let b;const text=$('line').value.trim()
 if(sourceAudio){
  if(convert&&!isClone())throw Error('Choose a Resonance Live voice or a cloned profile first.')
  const route=!takeReady&&!bypass&&isClone()
  b=route?await V.convert(sourceAudio,voiceOptions(o)):sourceAudio
 }else{
  if(!text)throw Error('Enter a line of dialogue first.')
  let lines=[],m=S.mood
  for(let line of text.split(/(\[(?:neutral|happy|serious|surprised|sad|curious)\])/i)){
   if(!line.trim())continue
   let i=moods.map(x=>x.toLowerCase()).indexOf(line.slice(1,-1).toLowerCase())
   if(i!==-1&&line.startsWith('[')){m=i;continue}
   for(let entry of S.pronounce.split('\n')){let [a,r]=entry.split('=');if(a?.trim()&&r?.trim())line=line.replaceAll(a.trim(),r.trim())}
   lines.push({text:line.trim(),mood:m})
  }
  if(!lines.length||lines.length>48)throw Error('Add dialogue and use up to 48 expression changes.')
  let clips=[],n=0;stages=[]
  for(const line of lines){
   const opt=voiceOptions(o)
   if(isClone()){
    const name=voiceName()
    opt.progress=m=>o.progress(name+' · '+(m.startsWith('Synthesizing')?'Preparing text rhythm with '+textReader():m))
   }
   const clip=await V.speak(line.text,opt);clips.push(clip);n+=clip.length
  }
  if(clips.length===1){b=clips[0];if(lines[0].mood!==S.mood)stages=[{start:0,mood:lines[0].mood}]}
  else{
   b=new AudioBuffer({numberOfChannels:1,length:n,sampleRate:clips[0].sampleRate});b.phonemes=[];let offset=0
   clips.forEach((c,i)=>{let t=offset/b.sampleRate;b.copyToChannel(c.getChannelData(0),0,offset);stages.push({start:t,mood:lines[i].mood});for(let e of c.phonemes||[])b.phonemes.push({...e,start:e.start+t,end:e.end+t});offset+=c.length})
  }
 }
 o.signal.throwIfAborted();return processAudio(b)
 })
 if(done){setAudio(done);syncAudio()}return done
}
$('say').onclick=async()=>{if(playback)return stop(true);ac();if(await prepare())play()}
$('halt').onclick=()=>stop()
$('wav').onclick=()=>{if(buffer)download(waveFile(buffer),fnam()+'.wav')}
const tabs={Avatar:'scan-face',Voice:'audio-lines',Perform:'mic',Video:'clapperboard',Library:'library',Settings:'settings',Help:'circle-question-mark'},names={Avatar:'Avatar studio',Voice:'Voice studio',Perform:'Live performance',Video:'Video studio',Library:'Character library',Settings:'Settings'}
const btn=(id,icon,title,cl='')=>'<button id="'+id+'" class="'+cl+'">'+I(icon)+title+'</button>',sec=(...xs)=>'<section class="sect">'+xs.join('')+'</section>',row=(...xs)=>'<div class="row">'+xs.join('')+'</div>',between=(x,y)=>'<div class="between">'+x+y+'</div>',head=x=>'<h4>'+x+'</h4>',desc=x=>'<p>'+x+'</p>',sm=x=>'<span class="small">'+x+'</span>',opts=(items,x)=>items.map(v=>{let [id,n]=Array.isArray(v)?v:[v,v];return '<option value="'+esc(id)+'" '+(id==x?'selected':'')+'>'+esc(n)+'</option>'}).join(''),sel=(title,k,arr)=>'<label><span>'+title+'</span><select data-setting="'+k+'">'+opts(arr,S[k])+'</select></label>',check=(k,n)=>'<label class="row"><input type="checkbox" data-setting="'+k+'" '+(S[k]?'checked':'')+'>'+n+'</label>',seg=(name,items,current)=>'<div class="seg">'+items.map(item=>'<button data-seg="'+name+'" class="'+(current===item?'on':'')+'">'+item+'</button>').join('')+'</div>'
function range(label,k,min=0,max=100,suffix='%',step=1){let v=S[k];return '<label class="range">'+between(label,'<output>'+v+suffix+'</output>')+'<input type="range" data-setting="'+k+'" data-unit="'+esc(suffix)+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'" style="--pct:'+(v-min)/(max-min)*100+'%"></label>'}
function thumb(k=0){return '<img class="thumb" alt="" src="'+(thumbs[k]||'')+'">'}
function nav(){Q('nav').innerHTML=Object.entries(tabs).map(([n,i])=>(n==='Settings'?'<div class="grow"></div>':'')+'<button data-tab="'+n+'" class="'+(section===n?'on':'')+'">'+I(i)+n+'</button>').join('')}
function goto(n){if(n==='Help')return help();section=n;nav();panel()}
Q('nav').onclick=e=>{let n=e.target.closest('button')?.dataset.tab;if(n)goto(n)}
function avatarPanel(){
 let top=sec(between(row(thumb(),'<div class="grow"><h4 class="cut" style="max-width:146px">'+esc(S.name)+'</h4><span class="small check">'+I('circle-check')+(S.kind==='portrait'?(actor?.d?.views>1?actor.d.views+(actor.head?' views · 360°':' views mapped'):'478 landmarks'):info?.procedural?'Estimated face rig':info?.expressions+' expressions')+'</span></div>'),btn('change','replace','Change','sm')),
 btn('builder','images','Build 3D head from photos','primary'),
 '<div class="newrow row">'+btn('photo','image-plus','Photos')+btn('scanner','camera','Webcam')+btn('model','box','3D model')+'</div>')
 let body=seg('avatar',['Expression','Look','Motion'],sub)
 if(sub==='Expression'){
 body+=between(head('Expression'),sm(moods[S.mood]))+'<div class="tilegrid">'+moods.map((n,k)=>'<button class="tile '+(S.mood===k?'on':'')+'" data-mood="'+k+'">'+thumb(k)+esc(n)+(S.mood===k?'<i>'+I('check')+'</i>':'')+'</button>').join('')+'</div>'+range('Intensity','intensity')
 }else if(sub==='Look'){
 body+=btn('rename','pencil','Rename character')
 body+=S.kind==='portrait'?[range('Face width','width',65,135),range('Chin length','chin',70,130),range('Eye size','eyes',65,135),range('Iris tint','eyeColor',30,170),range('Mouth width','mouthWidth',70,130),range('Lip tint','lipColor',25,175),range('Teeth brightness','teeth',60,140),range('Skin warmth','skin',30,170),range('Maturity shading','age',45,155),range('Hair warmth','hair',30,170),range('Clothing tint','shirt',20,180),check('glasses','Round glasses'),btn('refine','scan-face',actor.head?'Rebuild from front photo':'Build with this photo'),desc(actor.head?'Rebuild starts with this front photo. Add the other views again to change your 3D head.':'Add angled photos of this person to build a 3D head.'),'<label class="between">Backdrop<input type="color" data-setting="backdrop" value="'+esc(S.backdrop)+'"></label>'].join(''):
 head('Materials & accessories')+desc('Toggle a material to show or hide its parts. Select a swatch to change its color.')+info.parts.map((n,i)=>'<div class="row part"><input type="checkbox" data-part="'+i+'" '+(!S.hidden.includes(n)?'checked':'')+'><span class="grow cut" title="'+esc(n)+'">'+esc(n)+'</span><input type="color" data-color="'+i+'" value="'+esc(S.colors[n]||info.colors[n])+'"></div>').join('')+'<label class="between">Backdrop<input type="color" data-setting="backdrop" value="'+esc(S.backdrop)+'"></label>'
 }else body+=(actor?.head?range('Turns during speech','turn'):'')+range('Lip movement','lips',0,160)+range('Lip-sync delay','delay',-300,300,' ms',5)+range('Eye contact','contact')+range('Blink frequency','blink',0,190)+range('Head movement','motion',0,160)+range('Breathing','breath',0,180)+range('Speaking gestures','gesture',0,170)+range('Emotional response','sensitivity',0,180)+range('Asymmetry','asymmetry')+range('Tracking strength','trackStrength',0,150)
 return top+sec(body)+sec(between(row(I('scan-face'),head('Face calibration')),btn('calibrate','',S.cal?'Recalibrate':'Calibrate','light sm')),desc(S.cal?'Personalized tracking and speech motion are active.':'Map your expressions with your webcam.'),S.cal?btn('uncalibrate','rotate-ccw','Remove calibration','sm'):'')
}
function optionVoices(){
 const active=custom.findIndex(v=>sameVoice(S.voice,v))
 let tags=custom.map((p,i)=>['custom'+i,p.name+(custom.some((o,j)=>j!==i&&o.name===p.name)?' · '+(i+1):'')])
 if(typeof S.voice==='object'&&active===-1)tags.unshift(['current',S.voice.name+' · this twin'])
 let out=tags.length?'<optgroup label="My voice profiles">'+opts(tags,active<0?'current':'custom'+active)+'</optgroup>':''
 for(const [k,n] of [['kitten','Offline · KittenTTS'],['resonance','Resonance Live · English']])out+='<optgroup label="'+n+'">'+opts(V.presets.filter(p=>p.kind===k).map(p=>[p.id,p.name+(p.kind==='kitten'?' · '+p.gender:'')]),S.voice)+'</optgroup>'
 return out
}
function speakerSelector(){return '<div class="stack"><label><span>Output voice</span><select id="voiceSelect">'+optionVoices()+'</select></label>'+desc(isClone()?'Resonance Live · '+(S.precision==='compact'?'74 MB Compact':'184 MB Studio')+' on first use. Existing profiles work without the speaker encoder.':'KittenTTS · Runs offline with the included English voices.')+'</div>'}
function voicePanel(){
 let out=sec(seg('voice',['Voices','Clone','Tuning'],voicePage),speakerSelector(),liveControls())
 if(voicePage==='Voices')return out+
 sec(btn('newVoice','mic','Clone a voice','primary'),btn('importVoice','upload','Import Resonance .fast.json'),isClone()?btn('backupVoice','download','Export voice profile'):'')+
 sec(head('My voice profiles'),custom.length?custom.map((p,i)=>'<div class="row">'+btn('cv'+i,sameVoice(p,S.voice)?'check':'audio-lines','<span class="cut">'+esc(p.name)+'</span>',sameVoice(p,S.voice)?'light grow':'grow')+btn('rv'+i,'trash-2','','icon quiet')+'</div>').join(''):desc('New and imported voices appear here.'))+
 sec(head('Built-in text voices'),'<div class="tilegrid" style="grid-template-columns:1fr 1fr">'+readers().map(v=>'<button data-v="'+v.id+'" class="'+(S.voice===v.id?'light':'')+'">'+I('audio-lines')+v.name+'</button>').join('')+'</div>',desc('Selecting a built-in voice replaces the current output profile.'))
 if(voicePage==='Clone')return out+sec(head('Reference recordings'),desc('Use one speaker you have permission to clone. Start with 20–45 seconds of clean speech. Your audio stays on this device.'),row(btn('reference','upload','Choose files','grow'),btn('recordRef','mic','Record','grow')),'<p id="refLabel">'+esc(profileFiles.map(f=>f.name).join(', ')||'No reference selected')+'</p>',
 '<input id="refName" type="text" maxlength="64" placeholder="Name this voice">',
 '<label><span>Profile method</span><select id="analysis">'+opts([['quick','Quick · up to 8 seconds'],['detailed','Detailed · 3 passages'],['thorough','Thorough · 6 passages'],['train','Train · Voice adapter']],'detailed')+'</select></label>',
 desc('First profile downloads a 387 MB encoder. Training uses WebGPU or a slower CPU fallback and needs 30 seconds of clean speech. For best coverage use 5–10 minutes. It fits an adapter on the shared model.'),
 '<label class="row"><input id="permission" type="checkbox">I have permission to use this voice.</label>',btn('train','audio-lines','Create & use voice','primary'),
 btn('importVoice','upload','Import .fast.json instead'))+sec(head('Voice changer'),desc('Select a Resonance voice, then record or upload speech below the preview. Convert it here to preserve your delivery.'),btn('convert','refresh-cw','Convert loaded audio'),btn('models','hard-drive','Manage model files'))
 return out+sec(head('Delivery'),range('Speed','speed',70,140),range('Pitch','pitch',-6,6,' st'),range('Tone','tone',-8,8,' dB'),range('Energy','energy',45,140),sel('English pronunciation','accent',[['en-us','United States'],['en-gb','United Kingdom']]),'<label><span>Pronunciation · original=replacement</span><textarea rows="2" data-setting="pronounce" placeholder="EchoTwin=Echo Twin">'+esc(S.pronounce)+'</textarea></label>')+
 sec(head('Resonance Live'),isClone()?sel('Text reader · before conversion','source',[['auto','Auto · '+(S.source==='auto'?textReader():'match reference')],...readers().map(v=>v.id)]):'',sel('Conversion model','precision',[['compact','Compact · 74 MB'],['studio','Studio · 184 MB']]),range('Flow steps','steps',1,8,''),
 sel('Acceleration','acceleration',[['auto','Automatic'],['gpu','Prefer WebGPU'],['cpu','CPU · WASM']]),S.voice?.adapter?'<label class="range">Training strength<input type="range" id="strength" min="0" max="100" value="'+S.voice.strength+'"></label>':'',btn('models','hard-drive','Manage model files'))+
 sec(head('Saved delivery styles'),btn('style','plus','Save current style'),S.styles.map((v,i)=>row(btn('style'+i,'','<span class="cut">'+esc(v.name)+'</span>','grow'),btn('delStyle'+i,'trash-2','','quiet icon'))).join(''))
}
function livePanel(){return sec(seg('perform',['Camera','Conversation'],performPage))+(performPage==='Camera'?sec(head('Microphone'),speakerSelector(),liveControls(),desc('Animate only moves the lips. Record & change converts a complete take after you finish.'),btn('monitor',micDriver?'square':'mic',micDriver?'Stop microphone':'Animate from microphone'),btn('talk','audio-lines','Record & change voice'),btn('shutdown','circle-stop','Stop all inputs'))+
 sec(head('Live puppet'),desc('Your camera drives the eyes, head and expressions. Play speech to drive the mouth from audio at the same time.'),btn('puppet',cam?'square':'camera',cam?'Stop camera':'Start camera','primary'),btn('calibrate','scan-face',S.cal?'Recalibrate':'Calibrate expressions'),range('Tracking strength','trackStrength',0,150),'<p id="camStatus">'+(cam?'Looking for a face…':'Camera is off')+'</p>'):sec(head('AI conversation'),desc('Connect a chat-completions API that accepts browser requests. Only chat text and persona go to your chosen server. The API key stays in this tab.'),'<label><span>Personality</span><textarea rows="3" data-setting="personality">'+esc(S.personality)+'</textarea></label>',check('memory','Save conversation with this twin'),'<input id="apiURL" type="url" placeholder="Endpoint" value="'+esc(api.url)+'"><input id="apiModel" placeholder="Model" value="'+esc(api.model)+'"><input id="apiKey" type="password" autocomplete="off" placeholder="API key if required" value="'+esc(api.key)+'"><div class="log" id="log">'+chat.map(m=>'<p><strong>'+esc(m.role==='user'?'You':S.name)+'</strong><br>'+esc(m.content)+'</p>').join('')+'</div><textarea id="question" rows="2" placeholder="Talk to your character…"></textarea>',btn('send','send','Send & speak','primary'),btn('clearChat','trash-2','Clear conversation')))}
function videoPanel(){return sec(head('Direct your script'),desc('Type below the preview. Insert an expression before a line to change the performance. Each cue starts a new speech segment.'),'<div class="tags">'+moods.map(m=>'<button class="sm" data-cue="'+m+'">'+m+'</button>').join('')+'</div>',btn('demoScript','file-text','Try a directed script'),btn('preview','play','Preview performance'))+sec(head('Video output'),actor?.head?check('turntable','One full turn during speech'):'',sel('Framing','ratio',[['landscape','Landscape · 16∶9'],['square','Square · 1∶1'],['vertical','Portrait · 9∶16']]),sel('Short edge','resolution',[[360,'360p · Draft'],[540,'540p · Small'],[720,'720p · Standard'],[1080,'1080p · High']]),desc('Render frame by frame with embedded sound. Keep this tab visible. Length and resolution affect export time.'),btn('videoExport','film','Render WebM','primary'),btn('audioExport','download','Download WAV'),btn('snapshot','image','Save current frame'))}
function libraryPanel(){return sec(btn('openTwin','upload','Import .echotwin','primary'),btn('duplicate','copy','Save a new copy'),desc('Each copy keeps the face, active voice, script and settings together on this device.'))+sec(head('Starter characters'),row(...['mira','ellis'].map((k,i)=>'<button class="grow" style="height:62px" data-demo="'+k+'"><img class="thumb" src="data:image/png;base64,'+A[k]+'">'+(i?'Evan':'Mira')+'</button>')))+sec(head('Saved twins'),'<div class="list" id="saves"></div>')}
function settingsPanel(){return sec(head('Chromebook performance'),sel('Preview quality','quality',[['lite','Performance · 780 px'],['balanced','Balanced · 1280 px'],['cinema','Cinematic · 2048 px']]),desc('Performance lowers the preview resolution and frame rate. Export quality is set separately under Video.'),sel('Voice acceleration','acceleration',[['auto','Automatic'],['gpu','Prefer WebGPU'],['cpu','CPU · WASM']]),btn('free','cpu','Release idle models'))+sec(head('Offline files'),desc('Face tracking, two starter characters and eight English voices are included. Additional Resonance models download once and stay in browser storage when available.'),btn('models','hard-drive','Manage model files'),btn('credits','book-open','Credits & licenses'))+sec(head('Your data'),desc('Local storage belongs to this browser. Moving the app or clearing site data can affect saved profiles. Export your important twins and keep the files private.'),btn('privacy','circle-question-mark','How to use EchoTwin'))}
function panel(keep=false){
 const scroll=keep?(Q('.panelbody')?.scrollTop||0):0
 $('panel').innerHTML='<div class="ptitle"><h2>'+names[section]+'</h2>'+(section==='Avatar'?'<button id="resetAvatar" class="icon quiet" title="Reset look and movement">'+I('rotate-ccw')+'</button>':btn('guide','circle-question-mark','','icon quiet'))+'</div><div class="panelbody">'+({Avatar:avatarPanel,Voice:voicePanel,Perform:livePanel,Video:videoPanel,Library:libraryPanel,Settings:settingsPanel})[section]()+'</div>'
 Q('.panelbody').scrollTop=scroll
 if(section==='Library')refreshLibrary()
 if($('log'))$('log').scrollTop=$('log').scrollHeight
}
function record(){
 let settings=structuredClone(S);delete settings.history;settings.wire=false
 if(S.memory)settings.history=chat.slice(-20)
 return {id,updated:Date.now(),settings,asset,thumbnail:thumbs[0],d:actor.d||null,line:$('line').value,version:1,voiceRuntime:'EchoVoice 1 · KittenTTS Nano + Resonance Live MeanVC2',requirements:isClone()?S.precision:'kitten'}
}
function clean(raw){
 const settings=defaults()
 for(let k of Object.keys(settings)){
  let v=raw[k];if(v==null)continue
  if(k==='voice'){if(typeof v==='object')settings[k]=profileWithOptions(v);else if(V.presets.some(x=>x.id===v))settings[k]=v;else throw Error('The selected voice is missing. Import its .fast.json profile first.');continue}
  if(k==='cal'){if(v.bias&&v.gain)settings[k]=v;continue}
  if(k==='colors'){settings.colors=Object.fromEntries(Object.entries(v).filter(([key,x])=>/^#[0-9a-f]{6}$/i.test(x)&&key!=='__proto__'));continue}
  if(typeof settings[k]==='string'&&typeof v==='string')settings[k]=v.slice(0,k==='name'?64:6000)
  if(typeof settings[k]==='number'&&Number.isFinite(v))settings[k]=cap(v,-300,2000)
  if(typeof settings[k]==='boolean')settings[k]=!!v
  if(Array.isArray(settings[k])&&Array.isArray(v))settings[k]=v.slice(0,500)
 }
 if(!validReader(settings.source)||(!raw.routeVersion&&settings.source==='Bella'))settings.source='auto'
 if(!/^#[0-9a-f]{6}$/i.test(settings.backdrop))settings.backdrop='#687593'
 if(!['lite','balanced','cinema'].includes(settings.quality))settings.quality='balanced'
 if(![360,540,720,1080].includes(settings.resolution))settings.resolution=720
 if(!moods[settings.mood])settings.mood=0
 settings.zoom=cap(settings.zoom,60,220);settings.kind=settings.kind==='portrait'?'portrait':'model'
 settings.styles=settings.styles.filter(x=>x&&typeof x.name==='string')
 if(settings.memory&&Array.isArray(raw.history))settings.history=raw.history.filter(m=>['user','assistant'].includes(m?.role)&&typeof m.content==='string').slice(-20).map(({role,content})=>({role,content:content.slice(0,4000)}))
 return settings
}
async function save(copy=false){
 if(busy)return
 if(copy){id=uid();S.name=(S.name.slice(0,49)+' copy');identity()}
 let r=record();await writeTwin(r);wasSaved=true;$('status').innerHTML=I('circle-check')+'Saved on device';notify('Saved '+S.name+' in your character library.')
 if(section==='Library')refreshLibrary()
}
$('save').onclick=()=>save()
async function refreshLibrary(){
 let list=$('saves');if(!list)return
 let all=(await store('twins','getAll')).sort((a,b)=>b.updated-a.updated)
 list.innerHTML=all.length?all.map((v,i)=>'<div class="row blob"><img class="thumb" src="'+esc(v.thumbnail)+'"><div class="grow"><h4 class="cut">'+esc(v.settings.name)+'</h4>'+sm(new Date(v.updated).toLocaleDateString())+'</div>'+btn('load'+i,'','Open','sm')+btn('del'+i,'trash-2','','icon quiet')+'</div>').join(''):desc('Your saved twins will appear here.')
 all.forEach((v,i)=>{let b=$('load'+i);if(!b)return
 b.onclick=()=>task('Opening twin…',async()=>{await restore(await openTwin(v));wasSaved=true;$('status').innerHTML=I('circle-check')+'Saved on device'},false)
 $('del'+i).onclick=async()=>{if(confirm('Remove this saved copy of '+v.settings.name+' from this browser?')){await removeTwin(v);if(id===v.id)dirty();refreshLibrary()}}})
}
async function restore(r){
 if(r.version!==1)throw Error('Unsupported twin version.')
 let next=clean(r.settings);stopInputs();stop();const d=r.d
 if(d&&(!Array.isArray(d.points)||d.points.length!==478||d.points.some(v=>![v.x,v.y,v.z].every(Number.isFinite))||!Number.isFinite(d.width)||!Number.isFinite(d.height)))throw Error('Invalid face data.')
 await loadFace(r.asset,next.kind,d,next)
 id=r.id;useText(String(r.line||'').slice(0,3000));sub='Expression';goto('Avatar')
 if(typeof S.voice==='object'&&!custom.some(v=>sameVoice(v,S.voice)))custom.push({...S.voice,id:uid()})
}
async function importTwin(file){
 const f=file||await choose('.echotwin');if(!f)return
 await task('Opening avatar and voice…',async o=>{const r=await unpack(f,progress);o.signal.throwIfAborted();await restore(r);notify('Twin restored. Save to keep a local copy.')})
}
function exportDialog(){
 modal('Export '+S.name,desc('Take your avatar, selected voice, calibration, delivery styles and script together. Keep this file private. It includes the face image or model and any fitted head textures. Raw voice references and API keys stay out.')+
 '<div class="row blob">'+thumb()+'<div class="grow"><h4 class="cut">'+esc(S.name)+'</h4>'+sm(esc(voiceName())+' · '+(S.kind==='portrait'?(actor.head?'3D head':'Portrait'):'3D model'))+'</div></div>'+
 (isClone()?'<label class="row"><input type="checkbox" id="includeGraphs" checked>Include '+esc(S.precision)+' voice models for offline playback (+'+(S.precision==='studio'?184:74)+' MB)</label>':desc('This voice is included in EchoTwin. No extra models are required.'))+btn('downloadTwin','download','Download .echotwin','primary')+
 head('Separate exports')+row(btn('glb','box','GLB','grow'),info.isVRM?btn('vrm','box','VRM','grow'):'',btn('saveAudio','audio-lines','WAV','grow'),btn('movie','video','Video','grow'))+
 desc(S.kind==='portrait'?(actor.head?'GLB includes your textured head, neck and facial morph targets. Use .echotwin for animated gaze and voice.':'Portrait GLB includes a front-facing mesh and facial morph targets. Use .echotwin for full playback and voice.'):'GLB and VRM exports preserve the source rig and edited materials.'))
 $('downloadTwin').onclick=()=>{let incl=$('includeGraphs')?.checked;close();task('Packing avatar and voice…',async o=>{
 let rec=record(),files=incl?await V.modelFiles(S.precision,o):[]
 if(isClone()&&typeof S.voice==='string')rec.settings.voice=V.resolveProfile(S.voice)
 download(bundle(rec,files),fnam()+'.echotwin');notify('Twin file prepared. Import it from Library.')
 })}
 for(let k of ['glb','vrm'])if($(k))$(k).onclick=()=>{close();task('Preparing 3D model…',async()=>{let f=await actor[k==='vrm'?'exportVRM':'exportGLB'](S);download(f,fnam()+'.'+k)},false)}
 $('saveAudio').onclick=()=>{close();audioExport()};$('movie').onclick=()=>{close();goto('Video')}
}
$('export').onclick=exportDialog
function rename(){modal('Rename character','<input id="renameInput" type="text" maxlength="52" value="'+esc(S.name)+'">'+btn('applyName','check','Apply','primary'));$('renameInput').select();$('renameInput').onkeydown=e=>{if(e.key==='Enter')$('applyName').click()};$('applyName').onclick=()=>{let n=$('renameInput').value.trim();if(!n)return;S.name=n;identity();dirty();panel(true);close()}}
$('project').onclick=rename
function change(){
 modal('Change avatar',desc('Choose a new face for the selected voice. Save your current twin first if you want to keep both.')+
 '<div class="row newrow">'+btn('newPhoto','image-plus','Photos')+btn('newScan','camera','Webcam')+btn('newModel','box','3D model')+'</div>'+btn('newLibrary','library','Open character library')+btn('newBundle','upload','Import .echotwin'))
 for(let [id,f] of Object.entries({newPhoto:uploadPhoto,newScan:()=>camera('scan'),newModel:uploadModel,newLibrary:()=>goto('Library'),newBundle:()=>importTwin()}))$(id).onclick=()=>{close();f()}
}
const photoTypes='image/png,image/jpeg,image/webp'
async function singlePortrait(f){
 stop();stopInputs()
 await task('Fitting a 3D face mesh…',async()=>{
  try{await loadFace(f,'portrait');notify('Mapped 478 landmarks. Choose Look → Build with this photo to add more angles.')}
  finally{Tracker.dispose()}
 },false)
}
async function uploadPhoto(){
 let ff=await choose(photoTypes,true)
 if(!ff?.length)return
 if(ff.length===1)return singlePortrait(ff[0])
 return reviewPhotos(ff)
}
async function refine(){
 const f=actor.head?.front||asset
 await reviewPhotos([new File([f],fnam()+'.jpg',{type:f.type})])
}
async function reviewPhotos(files=[]){
 stop();stopInputs()
 const entries=[]
 let notice=''
 const isFront=e=>e.d&&Math.abs(e.d.yaw)<.34&&e.role==='face'
 function gallery(){
  let usable=entries.filter(e=>e.role==='face'||e.role==='profile')
  let front=usable.filter(isFront).sort((a,b)=>Math.abs(a.d.yaw)-Math.abs(b.d.yaw))[0],rear=entries.find(e=>e.role==='rear')
  let left=usable.some(e=>e.d.yaw<-.24&&e!==front),right=usable.some(e=>e.d.yaw>.24&&e!==front)
  const good=front&&(left||right),label=(ok,name)=>'<span class="'+(ok?'got':'')+'">'+I(ok?'circle-check':'circle-dot')+name+'</span>'
  modal('Build a 3D head',desc('Select 2–10 photos of the same person. Include a straight-on portrait and a 30–60° turn. Keep the whole head in frame, with even lighting and relaxed, closed lips.')+
   '<div class="coverage">'+label(front,'Front')+label(left,'Left')+label(right,'Right')+label(rear,'Back')+'</div>'+
   '<div id="photos">'+entries.map((e,i)=>{
    const choices=[...(e.auto?[['face',e===front?'Front':(e.auto.yaw<0?'← ':'→ ')+Math.round(Math.abs(e.auto.yaw)*180/Math.PI)+'°']]:[]),['rear','Back of head'],['profile','Side profile…'],['skip','Skip photo']]
    return '<div class="pic '+(e.role==='skip'?'dim':'')+'"><img src="'+e.thumb+'" alt="'+esc(e.file.name)+'"><button class="icon del" data-drop="'+i+'" aria-label="Remove photo">'+I('x')+'</button><select aria-label="Photo '+(i+1)+' view" data-pic="'+i+'">'+opts(choices,e.role)+'</select></div>'
   }).join('')+'</div>'+btn('addPics','images',entries.length?'Add more photos':'Choose photos','addPics')+
   desc(esc(notice||(entries.some(e=>!e.auto&&e.role==='skip')?'No face detected in a skipped photo. Select Back of head or Side profile if it belongs in your set.':!front?'Add a clear front view with both eyes open.':!good?'Add at least one photo turned 20° or more.':'Both sides and a back view give the best coverage. Choose Back of head for the rear photo. Unseen areas are estimated.')))+
   btn('createHead','box','Build 3D head','primary')+sm('Photos are processed on this device. Only use images you have permission to animate.'))
  $('createHead').disabled=!good
  $('addPics').disabled=entries.length>=10
  $('addPics').onclick=async()=>{let more=await choose(photoTypes,true);if(more?.length)await add(more)}
  $('photos').onclick=e=>{
   const b=e.target.closest('[data-drop]');if(!b)return
   entries.splice(+b.dataset.drop,1);notice='';gallery()
  }
  $('photos').onchange=event=>{
   const s=event.target,e=entries[s.dataset.pic];if(!e)return
   notice=''
   if(s.value==='profile')return anchors(e)
   if(s.value==='rear'&&rear&&e!==rear)rear.role=rear.auto?'face':'skip'
   e.role=s.value;e.d=e.auto;gallery()
  }
  $('createHead').onclick=async()=>{
   close()
   let result=await task('Preparing photo set…',async({signal,progress})=>{
    try{
     const chosen=entries.filter(e=>e.role!=='skip').map(e=>({...e,rear:e.role==='rear'}))
     for(let [i,e] of chosen.entries()){
      signal.throwIfAborted()
      if(!e.mask){
       progress('Separating the head and hair · '+(i+1)+' of '+chosen.length)
       const c=await pixels(e.file,1024)
       e.mask=await Tracker.segment(c.canvas);c.canvas.width=1
       if(!e.mask?.data)throw Error('Could not separate the background. Try a plain backdrop.')
      }
     }
     Tracker.dispose()
     signal.throwIfAborted()
     let built=await buildHead(chosen,progress,signal)
     signal.throwIfAborted()
     progress('Setting up the eyelids, gaze and speech rig…')
     sub='Expression'
     await loadFace(built.file,'portrait',built.d)
     notify('3D head ready · '+built.d.views+' views. Drag to turn or press the orbit button.',5200)
     return true
    }catch(err){
     notice=err.name==='AbortError'?'Build cancelled. Your photos are still here.':err.message
     return false
    }finally{Tracker.dispose()}
   })
   if(!result)gallery()
  }
 }
 async function add(ff){
  close();notice=''
  const n=Math.min(10-entries.length,ff.length),issues=[]
  if(n<ff.length)issues.push('You can use up to 10 views per build.')
  await task('Locating the face in each view…',async({signal,progress})=>{
   try{
    await V.release();await Tracker.init()
    for(let [i,f] of ff.slice(0,n).entries()){
     signal.throwIfAborted()
     progress('Reading camera angle · '+(i+1)+' of '+n)
     try{
      const c=await pixels(f),cn=c.canvas,w=cn.width,h=cn.height
      if(Math.min(w,h)<90)throw Error('Photo too small')
      const d=Tracker.detect(cn)
      let small=cv(Math.round(w*300/Math.max(w,h)),Math.round(h*300/Math.max(w,h)))
      small.drawImage(cn,0,0,small.canvas.width,small.canvas.height)
      const normalized=await encodeCanvas(c,.976)
      entries.push({file:new File([normalized],f.name,{type:'image/jpeg'}),d,auto:d,width:w,height:h,thumb:small.canvas.toDataURL('image/jpeg',.88),role:d?'face':'skip'})
      cn.width=1
     }catch(ex){issues.push(f.name+' · '+ex.message)}
    }
   }finally{Tracker.dispose()}
  })
  notice=issues.join(' ')
  gallery()
 }
 async function anchors(e){
  const marks=[],labels=['tip of the nose','lowest point of the chin','outer corner of the visible eye']
  modal('Align a side profile',desc('For a full side view with just one eye visible. Mark the three points in order.')+'<h4 id="markNext"></h4><canvas id="profile"></canvas>'+row(btn('cancelMark','','Back'),btn('undoMark','rotate-ccw','Undo'),btn('okMark','check','Use profile','primary grow')))
  const canvas=$('profile'),p=canvas.getContext('2d'),image=await createImageBitmap(e.file)
  if(!canvas.isConnected){image.close();return}
  canvas.width=e.width;canvas.height=e.height
  function redraw(){
   p.drawImage(image,0,0);let r=9*canvas.width/canvas.clientWidth
   marks.forEach(({x,y},k)=>{p.beginPath();p.arc(x*e.width,y*e.height,r,0,Math.PI*2);p.fillStyle='#694be9';p.fill();p.strokeStyle='white';p.lineWidth=r*.14;p.stroke();p.fillStyle='white';p.font='bold '+(r*1.4)+'px sans-serif';p.textAlign='center';p.textBaseline='middle';p.fillText(k+1,x*e.width,y*e.height)})
   $('markNext').textContent=marks.length===3?'Check your alignment':(marks.length+1)+' of 3 · Click the '+labels[marks.length]
   $('okMark').disabled=marks.length!==3
   $('undoMark').disabled=!marks.length
  }
  canvas.onclick=ev=>{if(marks.length>=3)return;let b=canvas.getBoundingClientRect();marks.push({x:(ev.clientX-b.left)/b.width,y:(ev.clientY-b.top)/b.height});redraw()}
  $('cancelMark').onclick=()=>{image.close();gallery()};$('undoMark').onclick=()=>{marks.pop();redraw()}
  $('okMark').onclick=()=>{
   let [nose,chin,eye]=marks
   if(chin.y<=nose.y||eye.y>=nose.y||Math.abs(nose.x-eye.x)<.015){$('markNext').textContent='Check the points. Mark nose, chin, then eye.';return}
   let right=nose.x>eye.x
   e.d={width:e.width,height:e.height,yaw:(right?1:-1)*Math.PI*.492,anchors:{1:nose,152:chin,[right?33:263]:eye}}
   e.role='profile';image.close();gallery()
  }
  redraw()
 }
 if(files.length)await add(files);else gallery()
}
async function uploadModel(){let f=await choose('.glb,.vrm');if(f)await task('Reading the face rig…',async()=>{await loadFace(f,'model');notify(info.procedural?'No mouth rig found. Using an estimated jaw and lips.':'Model ready. Edit materials under Look.')},false)}
async function starter(k){
 await task('Opening character…',async()=>{
 let s=defaults();if(k==='ellis')Object.assign(s,{name:'Evan Brooks',voice:'Jasper'});if(isClone())Object.assign(s,{voice:S.voice,source:S.source,precision:S.precision,steps:S.steps})
 stopInputs();await loadFace(k==='mira'?blob('head','application/x-echotwin-head'):blob(k),'portrait',k==='mira'?null:A.fits[k],s);id=uid();useText(startLine.replace('Mira',k==='ellis'?'Evan':'Mira'));sub='Expression';goto('Avatar')
 },false)
}
async function audioExport(){let b=await prepare();if(b)download(waveFile(b),fnam()+'.wav')}
async function exportVideo(){
 if(busy)return
 stop();let b=await prepare();if(!b)return
 stopInputs();let size=+S.resolution,long=Math.round(size*16/18)*2
 let [w,h]=S.ratio==='landscape'?[long,size]:S.ratio==='square'?[size,size]:[size,long]
 await task('Preparing video…',async o=>{
 rendering=true
 const original=S.wire;S.wire=false
 try{
 renderer.setSize(w,h,false)
 let video=await encode({audio:b,canvas:screen,render:t=>draw(t,performancePose(t,t)),fps:S.quality==='cinema'?30:24,...o})
 download(video,fnam()+'.webm');notify('Video rendered with audio.')
 }finally{rendering=false;S.wire=original;resize()}
 })
}
async function manage(){
 const installed=await V.cached()
 modal('Offline voice models',desc('The first time you use a Resonance feature, EchoTwin fetches and verifies its models. You can also import the optional packs without a connection.')+
 '<div class="note">'+head('Installed · '+Math.round(V.models.filter(m=>installed.includes(m.name)).reduce((n,m)=>n+m.bytes,0)/1e6)+' MB')+
 V.models.map(m=>between('<a href="'+m.url+'" target="_blank" rel="noreferrer">'+m.name+'</a>',sm((installed.includes(m.name)?'✓ ':'')+(m.bytes/1e6).toFixed(1)+' MB'))).join('')+'</div>'+
 btn('install','upload','Import packs or ONNX files','primary')+btn('clearModels','trash-2','Clear downloaded models'))
 $('install').onclick=async()=>{let files=await choose('.onnx,.echopack',true);if(!files?.length)return;close()
 await task('Importing models…',async o=>{for(let f of files){progress('Checking '+f.name);await V.install(f,o)}notify('Models verified and installed.')})}
 $('clearModels').onclick=async()=>{if(confirm('Remove downloaded models? Your voice and character profiles will remain.')){V.release();await V.clearCache();close();notify('Model cache cleared.')}}
}
function activate(v){
 if(!v)throw Error('Voice profile is unavailable.')
 if(takeReady)useText()
 bypass=false;S.voice=v
 S.source=validReader(v.reader)?v.reader:'auto'
 rememberVoice();invalidate();identity();dirty();panel(true)
}
async function addVoice(p){
 let id=uid();p={...profileWithOptions(p),id};custom.unshift(p);let message=p.name+' saved and selected.'
 try{await store('voices','put',p)}catch(e){message='Voice active for this session. Export a backup to keep it.'}
 profileFiles=[];voicePage='Voices';activate(p);notify(message)
}
async function importProfile(){
 let f=await choose('.json');if(!f)return
 if(f.size>4e6)throw Error('Choose a Resonance .fast.json profile.')
 await task('Opening voice profile…',async()=>addVoice(JSON.parse(await f.text())),false)
}
async function train(){
 if(!$('permission').checked)throw Error('Confirm permission for this voice first.')
 if(!profileFiles.length)throw Error('Choose one to five files or record a reference.')
 let opts={name:$('refName').value.trim()||profileFiles[0].name.replace(/\.[^.]*$/,'').slice(0,64)||'My voice',analysis:$('analysis').value,acceleration:S.acceleration}
 stopInputs();stop();Tracker.dispose()
 await task('Building a local profile…',async o=>{
  const p=await V.createProfile(profileFiles,{...opts,...o})
  o.progress('Matching the text reader to the reference…')
  try{
   const ref=profileFiles[0]
   if(ref&&ref.size<65000000){
    const sample=await new OfflineAudioContext(1,1,16000).decodeAudioData(await ref.arrayBuffer())
    p.referenceHz=voicePitch(sample)
   }
  }catch{}
  o.signal.throwIfAborted()
  await addVoice(p)
 })
}
function style(){
 modal('Save delivery style','<input id="styleName" placeholder="Style name" maxlength="36">'+btn('styleApply','save','Add style','primary'))
 $('styleApply').onclick=()=>{let name=$('styleName').value.trim();if(!name)return
 S.styles.push({name,...Object.fromEntries(styleKeys.map(k=>[k,S[k]]))});close();dirty();panel(true)}
}
const styleKeys=['speed','pitch','tone','energy','steps','accent','precision','pronounce']
async function converse(){
 let prompt=$('question').value.trim();if(!prompt)return
 const u=new URL(api.url)
 if(u.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(u.hostname))throw Error('Enter an HTTPS or localhost endpoint.')
 let messages=[{role:'system',content:S.personality},...chat.slice(-12),{role:'user',content:prompt}]
 let answer=await task('Waiting for the chat service…',async({signal})=>{
 let r=await fetch(u,{method:'POST',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json',...(api.key?{Authorization:'Bearer '+api.key}:{})},body:JSON.stringify({model:api.model,messages,max_tokens:260}),signal})
 if(!r.ok)throw Error('Chat service returned '+r.status+'. Check the endpoint, key and model.')
 let x=(await r.json()).choices?.[0]?.message?.content;if(!x)throw Error('Chat service returned no dialogue.');return String(x).slice(0,3000)
 })
 if(answer){chat.push({role:'user',content:prompt},{role:'assistant',content:answer});panel(true);useText(answer);dirty();$('say').click()}
}
function endCamera(){
 cam?.getTracks().forEach(t=>t.stop());cam=video=live=null;camMode='';$('cameraMini').hidden=true;$('cameraMini').replaceChildren();Tracker.stopLive();syncAudio()
}
function endMic(){stream?.getTracks().forEach(t=>t.stop());stream=micDriver=null;syncAudio()}
function stopInputs(){endConversion();endCamera();endMic()}
async function media(type){
 if(!navigator.mediaDevices?.getUserMedia)throw Error('Open the downloaded HTML directly in Chrome to use the camera or microphone.')
 try{return await navigator.mediaDevices.getUserMedia(type==='camera'?{video:{facingMode:'user',width:{ideal:1280},height:{ideal:720}}}:{audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}})}
 catch{throw Error('Chrome could not open the '+type+'. Check permissions and close other apps using it.')}
}
async function monitor(){
 if(micDriver){endMic();panel(true);return}
 stop();let a=ac();stream=await media('microphone');let node=a.createMediaStreamSource(stream),meter=a.createAnalyser();node.connect(meter);micDriver=liveAnalyzer(meter);syncAudio();panel(true)
}
async function recordMic(target){
 if(target==='change'&&!isClone())throw Error('Select a Resonance Live voice or a clone first.')
 stop();endMic();ac();let mic=stream=await media('microphone'),chunks=[],keep=false,t0=Date.now(),r
 try{r=rec=new MediaRecorder(mic)}catch(e){endMic();throw e}
 let meter=ac().createAnalyser();ac().createMediaStreamSource(mic).connect(meter);micDriver=liveAnalyzer(meter);syncAudio()
 r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
 modal(target==='ref'?'Record a reference':'Record speech',desc(target==='ref'?'Speak naturally in a quiet room. Vary your pace and leave short pauses.':'Your recording stays on this device.')+'<h2 id="timer">0:00</h2><audio id="review" controls hidden style="width:100%"></audio>'+btn('endRecording','circle-stop','Finish recording','primary')+btn('useMic','check','Use recording','light'))
 $('useMic').hidden=true
 let t=setInterval(()=>{if($('timer'))$('timer').textContent=fmt((Date.now()-t0)/1000);if(Date.now()-t0>599000&&r.state==='recording')r.stop()},200),url
 $('modal').onclose=()=>{clearInterval(t);if(r.state==='recording')r.stop();endMic();if(url)URL.revokeObjectURL(url);$('modal').onclose=null;rec=null}
 r.onstop=()=>{clearInterval(t);endMic();if(!$('review'))return
 let f=new File(chunks,'Microphone.webm',{type:r.mimeType})
 $('review').hidden=$('useMic').hidden=false;$('endRecording').hidden=true;$('review').src=url=URL.createObjectURL(f)
 $('useMic').onclick=async()=>{close()
 if(target==='ref'){profileFiles=[f];if($('refLabel'))$('refLabel').textContent='Microphone recording · '+fmt((Date.now()-t0)/1000)}
 else await useAudio(f,target==='change')
 }}
 r.start(1000);$('endRecording').onclick=()=>{if(r.state==='recording')r.stop()}
}
$('mic').onclick=()=>recordMic('speech')
async function camera(mode){
 endCamera()
 let c=cam=await media('camera'),v=video=document.createElement('video');camMode=mode
 v.id='camVideo';v.className='cam';v.muted=true;v.playsInline=true;v.srcObject=c
 try{await v.play()}catch(e){endCamera();throw e}
 if(mode==='live'){
 $('cameraMini').hidden=false;$('cameraMini').replaceChildren(v);v.title='Click to stop camera';v.onclick=()=>{endCamera();panel(true)};panel(true);syncAudio()
 let missing=0
 async function next(){
  if(c!==cam)return
  try{let d=await Tracker.live(v);if(c!==cam)return
  if(d){let r=Tracker.adjust(d,S.cal);if(live){
    for(let k of ['pitch','yaw','roll'])r[k]=live[k]*.5+r[k]*.5
    for(let k in r.shapes)r.shapes[k]=live.shapes[k]*.33+r.shapes[k]*.67
   }
   live=r;missing=0
  }else if(++missing>5)live=null
  if($('camStatus'))$('camStatus').textContent=d?'Tracking 478 points · 51 expression channels':'Keep your whole face visible.'
  setTimeout(next,S.quality==='lite'?85:44)
  }catch(e){if(c===cam){endCamera();panel();fail(e)}}
 }
 next();return
 }
 const scan=mode==='scan',steps=scan?[['front','Look straight at the camera with your lips together.'],['left','Turn your head slightly left, about 30°.'],['right','Now turn your head slightly right.']]:[['neutral','Relax your face and look straight ahead.'],['smile','Give a broad, natural smile.'],['brows','Raise both eyebrows.'],['jaw','Open your mouth as if saying “ah”.'],['pucker','Round your lips for “oo”.'],['blink','Press Capture and close your eyes briefly.'],['puff','Puff out your cheeks.'],['frown','Turn your mouth corners down.'],['wide','Say “ee” with a wide smile.'],['grin','Laugh naturally.'],['speech','Say “Blue skies appear over the mountains.”']]
 let step=0,data={},shots=[]
 modal(scan?'Scan your face':'Calibrate expressions','<div id="cameraBox"></div><h4 id="stepNo"></h4><p id="direction"></p>'+btn('capture','scan-face','Capture','primary')+btn('skip','','Finish now','quiet'))
 $('cameraBox').append(v);$('modal').onclose=()=>{endCamera();$('modal').onclose=null;panel(true)}
 function guide(){$('stepNo').textContent='Step '+(step+1)+' of '+steps.length;$('direction').textContent=steps[step][1];$('skip').hidden=!step}
 guide()
 async function complete(){
  if(!step)return;close()
  if(scan){endCamera();if(shots.length===1)await singlePortrait(shots[0]);else await reviewPhotos(shots)}
  else{S.cal=Tracker.calibrate(data);S.cal.signature=captureSignature(data,S.cal);dirty();notify('Personal tracking ranges saved to this twin.');panel(true)}
 }
 $('skip').onclick=complete
 $('capture').onclick=async()=>{
  let button=$('capture'),k=steps[step][0];$('dialogError')?.remove();button.disabled=true;button.textContent='Hold still…';$('skip').disabled=true
  try{
   if(scan){
    const cn=document.createElement('canvas');cn.width=v.videoWidth;cn.height=v.videoHeight;cn.getContext('2d').drawImage(v,0,0)
    let d=await Tracker.live(cn);if(!d)throw Error('Face not detected. Try more light.')
    if(!step&&Math.abs(d.yaw)>.33)throw Error('Start with your head facing forward.')
    if(step&&Math.abs(d.yaw)<.24)throw Error('Turn your head a little farther and capture again.')
    if(step===2&&data.left.yaw*d.yaw>0)throw Error('Turn to the opposite side for the last photo.')
    shots.push(new File([await new Promise(r=>cn.toBlob(r,'image/jpeg',.96))],(step?k:'My avatar')+'.jpg',{type:'image/jpeg'}))
    data[k]=d
   }else{
    const arr=[],duration=k==='speech'?3700:k==='blink'?1700:850
    let first=0,waiting=performance.now()
    button.textContent='Finding your face…'
    do{
      let d=await Tracker.live(v);if(c!==cam)return
      const now=performance.now()
      if(d){
        if(!first){first=now;button.textContent=k==='blink'?'Close your eyes now':k==='speech'?'Read the line now':'Hold this expression…'}
        arr.push(d)
      }
      if(first&&arr.length>=3&&now-first>=duration)break
      if(!first&&now-waiting>6500||first&&now-first>duration+4500)break
      await new Promise(r=>setTimeout(r,58))
    }while(c===cam)
    if(arr.length<2)throw Error('Face not detected. Look into the camera and try again.')
    data[k]=arr
   }
   if(c!==cam)return
   if(++step===steps.length)return complete()
   guide()
  }catch(e){if(c===cam)fail(e)}finally{button.disabled=false;button.textContent='Capture';if($('skip'))$('skip').disabled=false}
 }
}
function help(){
 let topics=[
 ['Start with a voice','Press Speak for the built-in demo. Edit the script to generate new speech. Pick one of eight offline voices in Voice. Upload audio or make a microphone recording to animate from an existing performance.'],
 ['Make your avatar','Choose Build 3D head from photos and add a front view plus one or more 30–60° turns of the same person. Use consistent lighting and a neutral expression. Select Back of head on a rear view. For an undetected full profile, choose Side profile and mark three points. A single photo creates a front-only portrait. Webcam captures up to three angles.'],
 ['Check your 3D head','The face is fitted to landmarks from multiple images. The skull, neck, ears and unseen surfaces are estimates. Long hair, hats and glasses can cause seams. Drag or use the arrows to turn, click Front or the angle to recenter, and use the orbit button to inspect all sides. Adjust turns under Motion. Video can add a full turn over one speech clip.'],
 ['Import 3D characters','Choose 3D model and open a self-contained GLB or VRM. ARKit and VRM facial rigs give the best results. Unrigged meshes use estimated movement. Look lets you recolor parts and hide accessories where materials are separate.'],
 ['Clone or train a voice','Open Voice → Clone. Record or upload one speaker, name the voice and create a profile. Use your own voice or get permission. A quick profile encodes the reference. Training fits a small adapter. Similarity varies. You can also import Resonance Live .fast.json profiles.'],
 ['Convert speech','Select an output profile under Voice or Perform. Start live conversion sends your mic directly through Compact Resonance in 160 ms blocks. Use headphones. Stop & keep saves the converted take in the player. If it falls behind, record a complete take instead. Uploaded and recorded audio convert automatically when a profile is active. Original lets you compare.'],
 ['Typed scripts','For typed text, KittenTTS supplies timing and pronunciation. Resonance converts the result to your selected profile. Some delivery from the reader can remain. Under Voice → Tuning you can change the reader. Auto uses the reference pitch when available. Live and uploaded speech bypass the reader.'],
 ['Perform live','Calibrate your expressions first. Choose Perform → Start camera. Your head, eyes, mouth and brows drive the avatar. The microphone can also animate your lips. Chat is optional and requires a compatible endpoint.'],
 ['Save, move and export','Save stores a local copy. Export twin includes the active voice and face. Check the offline option for a clone. On another device open EchoTwin, then Library → Import. The .echotwin file contains private face and voice data. WAV, GLB, source VRM and WebM exports are separate.'],
 ['Run offline','Use Settings → Manage model files to install the cloning and conversion packs. Cloning needs the speaker encoder to create new voices. Conversion runs Compact or Studio. The smaller profile file needs matching models on the next device.'],
 ['Chromebook tips','Extract the complete ZIP, then open index.html in Chrome. Keep the runtime folder next to it. Close large tabs while training. Try Performance preview quality, Compact conversion, two steps and CPU if graphics acceleration fails. Export your work before clearing browser storage.']
 ]
 modal('Using EchoTwin',topics.map(([n,v],i)=>'<details '+(!i?'open':'')+'><summary>'+n+'</summary><p>'+v+'</p></details>').join(''))
}
function resetAvatar(){
 let d=defaults()
 for(let k of ['mood','intensity','blink','contact','turn','turntable','motion','gesture','breath','asymmetry','sensitivity','lips','delay','width','age','eyes','eyeColor','hair','skin','chin','shirt','mouthWidth','lipColor','teeth','glasses','hidden','colors','backdrop','trackStrength'])S[k]=d[k]
 reset();portraitThumbs();panel()
}
const actions={
 liveVoice:startConversion,change,builder:()=>reviewPhotos(),photo:uploadPhoto,model:uploadModel,scanner:()=>camera('scan'),calibrate:()=>camera('calibration'),uncalibrate:()=>{S.cal=null;dirty();panel(true)},refine,resetAvatar,rename,
 newVoice:()=>{voicePage='Clone';panel()},importVoice:importProfile,backupVoice:()=>download(new Blob([JSON.stringify(typeof S.voice==='object'?profileWithOptions(S.voice):V.resolveProfile(S.voice))],{type:'application/json'}),fnam()+'.fast.json'),
 reference:async()=>{let ff=await choose('audio/*,.mp3,.wav,.m4a,.webm,.flac',true);if(ff?.length){profileFiles=ff;$('refLabel').textContent=ff.map(f=>f.name).join(', ')}},
 recordRef:()=>recordMic('ref'),train,models:manage,convert:async()=>{if(!sourceAudio)throw Error('Use Record or Upload audio below the preview first.');stop();ac();if(await prepare(true))play()},
 style,puppet:()=>cam?(endCamera(),panel(true)):camera('live'),monitor,talk:()=>recordMic('change'),shutdown:()=>{stopInputs();panel(true)},send:converse,clearChat:()=>{chat=[];panel(true);dirty()},
 demoScript:()=>useText('[Happy] It’s good to see you. [Curious] Did you hear that? [Surprised] Oh, it’s already snowing!'),preview:()=>$('say').click(),videoExport:exportVideo,audioExport,snapshot:()=>screen.toBlob(b=>download(b,fnam()+'.png'),'image/png'),
 openTwin:()=>importTwin(),duplicate:()=>save(true),free:()=>{if(busy)return;stopInputs();Tracker.dispose();V.release();notify('Idle models released.')},credits:()=>modal('Credits & licenses','<pre>'+esc(V.credits+'\n'+A.credits)+'</pre>'),privacy:help,guide:help
}
$('panel').onclick=async e=>{
 const b=e.target.closest('button');if(!b)return
 const {seg,mood,v,demo,cue}=b.dataset,key=b.id
 if(seg){if(seg==='avatar')sub=b.textContent;if(seg==='voice')voicePage=b.textContent;if(seg==='perform')performPage=b.textContent;panel();return}
 if(mood!=null){prev=S.mood;cut=performance.now();S.mood=+mood;dirty();panel(true);return}
 if(v)return activate(v)
 if(demo)return starter(demo)
 if(cue){if(sourceAudio)useText();let l=$('line');l.setRangeText(' ['+cue+'] ',l.selectionStart,l.selectionEnd,'end');l.focus();l.oninput();return}
 if(/^cv\d+$/.test(key))return activate(custom[+key.slice(2)])
 if(/^rv\d+$/.test(key)){
  let i=+key.slice(2),p=custom[i];if(confirm('Remove '+p.name+' from your saved voice list? Existing twins keep their copies.')){if(p.id)await store('voices','delete',p.id);custom.splice(i,1);panel(true)}return
 }
 if(/^style\d+$/.test(key)){let s=S.styles[+key.slice(5)];for(let k of styleKeys)if(typeof S[k]===typeof s[k])S[k]=s[k];invalidate();dirty();panel(true);return}
 if(/^delStyle\d+$/.test(key)){S.styles.splice(+key.slice(8),1);dirty();panel(true);return}
 if(Object.hasOwn(actions,key))await actions[key]()
}
$('panel').oninput=e=>{
 let t=e.target,{setting:k,part,color}=t.dataset
 if(t.id.startsWith('api')){api[{apiKey:'key',apiURL:'url',apiModel:'model'}[t.id]]=t.value;return}
 if(t.id==='voiceSelect'){let v=t.value;if(v!=='current')activate(v.startsWith('custom')?custom[+v.slice(6)]:v);return}
 if(t.id==='strength'){S.voice.strength=+t.value;if(S.voice.id)store('voices','put',S.voice).catch(()=>{});invalidate();dirty();return}
 if(part!=null){let n=info.parts[part];S.hidden=S.hidden.filter(v=>v!==n);if(!t.checked)S.hidden.push(n);dirty()}
 if(color!=null){S.colors[info.parts[color]]=t.value;dirty()}
 if(!k)return
 S[k]=t.type==='checkbox'?t.checked:typeof S[k]==='number'?Number(t.value):t.value
 if(t.type==='range'){
 t.parentElement.querySelector('output').value=t.value+t.dataset.unit;t.style.setProperty('--pct',100*(+t.value-t.min)/(t.max-t.min)+'%')
 }
 if(k==='source'){
  rememberVoice()
  if(typeof S.voice==='object'){
   S.voice.reader=S.source
   const saved=custom.find(p=>sameVoice(p,S.voice))
   if(saved){saved.reader=S.source;store('voices','put',saved).catch(()=>{})}
  }
  panel(true)
 }
 if([...styleKeys,'source','acceleration'].includes(k))invalidate()
 if(k==='quality')resize();if(k==='precision')panel(true)
 dirty()
}
$('panel').onchange=e=>{if(sub==='Look'&&section==='Avatar'){clearTimeout(thumbTask);thumbTask=setTimeout(()=>{if(!busy){portraitThumbs();if(section==='Avatar')panel(true)}},250)}}
window.addEventListener('pagehide',()=>{stopInputs();V.release();Tracker.dispose()})
window.addEventListener('keydown',e=>{if(!streaming&&e.code==='Space'&&e.target===document.body&&!$('modal').open&&!busy){e.preventDefault();$('say').click()}})
