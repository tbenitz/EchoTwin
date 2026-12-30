// EchoTwin speech poses. All times are in seconds on the audio playback clock.
// Blend the lower jaw and lip articulators separately because lip rounding
// precedes the vowel while a labial stop must still seal the mouth.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=(a,b,x)=>{const u=clamp((x-a)/(b-a));return u*u*(3-2*u)}
const HZ=80, STRIDE=9
const J=0,C=1,P=2,F=3,R=4,L=5,U=6,W=7,T=8
const shapes=new Map()
function pose(letters,...values){ for(const letter of letters)shapes.set(letter,values) }
//              jaw  shut pucker funnel roll lower upper wide tongue
pose('ɑaɐ',     .59,  0,    0, .03,  0, .32,.19,.17,.05)
pose('æ',       .55,  0,    0,   0,  0, .29,.24,.51,.06)
pose('ɒ',       .51,  0,  .18, .44,  0, .20,.17,  0,.03)
pose('əɚɘ',     .26,  0,  .09, .05,  0, .13,.09,.06,.03)
pose('ʌɜɝ',     .39,  0,  .07, .07,  0, .18,.11,.10,.04)
pose('eɛ',      .34,  0,    0,   0,  0, .18,.26,.54,.05)
pose('iɪɨᵻy',    .18,  0,    0,   0,  0, .14,.27,.72,.04)
pose('ɔ',       .43,  0,  .23, .60,  0, .16,.16,  0,.02)
pose('oøœɵ',    .32,  0,  .37, .58,  0, .11,.10,  0,.01)
pose('uʉʊʏ',    .19,  0,  .66, .40,  0, .06,.06,  0,  0)
pose('wʍɥ',     .11,  0,  .78, .27,  0, .02,.03,  0,  0)
pose('ɹrɻʁ',    .20,  0,  .26, .13,  0, .09,.13,.04,.11)
pose('lɫɭ',     .22,  0,  .01, .01,  0, .16,.20,.16,.68)
pose('θð',      .17,  0,    0,   0,  0, .12,.31,.20,.94)
pose('tdnɾɳɲ',  .13,  0,    0,   0,  0, .08,.16,.17,.43)
pose('kɡgŋxɣq', .22,  0,  .03, .01,  0, .14,.11,.09,.08)
pose('hɦʔ',     .28,  0,  .03, .05,  0, .10,.09,.03,.03)
pose('jʝ',      .16,  0,    0,   0,  0, .09,.17,.52,.07)
pose('szɕʑ',    .105, 0,    0, .01,  0, .09,.25,.46,.07)
pose('ʧʤʃʒʂʐ',  .16,  0,  .27, .31,  0, .11,.20,  0,.04)
pose('fvɱʋɸβ',  .105, 0,    0,   0,.69, .02,.39,.24,  0)
pose('mpb',     .038, 1,  .07,   0,  0,   0,  0,  0,  0)
pose(' ',          0, 0,    0,   0,  0,   0,  0,  0,  0)
function unpack(p,i=0,energy=0){
  return {jawOpen:p[i+J],mouthClose:p[i+C],mouthPucker:p[i+P],mouthFunnel:p[i+F],
    mouthRollLower:p[i+R],mouthLowerDownLeft:p[i+L],mouthLowerDownRight:p[i+L],
    mouthUpperUpLeft:p[i+U],mouthUpperUpRight:p[i+U],mouthStretchLeft:p[i+W],
    mouthStretchRight:p[i+W],tongueOut:p[i+T],energy}
}
const silence=()=>unpack(shapes.get(' '))
function timing(phones,duration){
  const out=[]
  let accentStart=null
  for(const event of phones||[]){
    const letter=String(event.phone??'').toLowerCase()
    const a=Math.max(0,+event.start),b=Math.min(duration,+event.end)
    if(!(b>a))continue
    if(letter==='ˈ'||letter==='ˌ'){accentStart=a;continue}
    if(/[ːˑ˞ʰʲʷʼ̩]/u.test(letter)){
      if(out.length)out[out.length-1].b=b
      continue
    }
    const blank=!/[\p{L}]/u.test(letter)
    if(blank&&letter.trim()===''&&b-a<.15)continue
    const value=shapes.get(letter)||shapes.get(blank?' ':'ə')
    const vowel=/[ɑaɐæɒəɚɘʌɜɝeɛiɪɨᵻyɔoøœɵuʉʊʏ]/.test(letter)
    const stress=accentStart!==null&&vowel
    const start=stress?Math.max(a-.24,accentStart):a
    if(vowel||blank)accentStart=null
    const e={a:start,b,value,blank,stress,vowel,letter}
    // Short inter-word gaps often still contain voiced speech. Let the
    // neighboring targets meet there, including repeated consonants.
    const prev=out.at(-1)
    if(prev && !prev.blank && !blank && start>prev.b && start-prev.b<.15)prev.b=e.a=(start+prev.b)/2
    out.push(e)
  }
  return out.some(e=>!e.blank)?out:[]
}
// Correct small offsets between TTS durations and the synthesized waveform.
// Sibilants, nasals and vowels provide strong cues even at unequal volume.
function align(events,energy,hiss){
  if(events.length<4)return 0
  const cues=[]
  for(const e of events){
    const kind=/[sʃʂʒzʤʧ]/.test(e.letter)?1:/[mnŋ]/.test(e.letter)?2:e.vowel?3:0
    if(!kind)continue
    const center=Math.round((e.a+e.b)*HZ/2)
    if(kind===1&&e.b-e.a>.17)cues.push([Math.round(e.a*HZ)+4,kind])
    else cues.push([center,kind])
  }
  if(cues.length<3)return 0
  const score=offset=>{
    let value=0
    for(const [i,kind] of cues){
      const k=i+offset
      if(k<1||k>=energy.length-1)continue
      const h=(hiss[k-1]+2*hiss[k]+hiss[k+1])*.25
      const e=(energy[k-1]+2*energy[k]+energy[k+1])*.25
      value+=kind===1?2.9*h:kind===2 ? .62*e-h : e-.92*h
    }
    return value/cues.length-.0015*Math.abs(offset)
  }
  const baseline=score(0)
  let best=baseline,shift=0
  for(let i=-12;i<=7;i++){
    const fit=score(i)
    if(fit>best){shift=i;best=fit}
  }
  return best>baseline+.055?shift/HZ:0
}
function articulate(events,n,frames,energy){
  const jawWeights=new Float32Array(n),lipWeights=new Float32Array(n)
  for(const {a,b,value:v,blank,stress,vowel} of events){
    const strength=blank ? .82 : vowel ? 1.08 : 1
    const pre=v[P]>.2 ? .103 : .059,post=.048
    const length=b-a, q=clamp(length/.062,.43,1)
    for(let i=Math.max(0,Math.floor((a-.11)*HZ)),end=Math.min(n,Math.ceil((b+.066)*HZ));i<end;i++){
      const x=i/HZ,k=i*STRIDE,edge=Math.min(length*.23,.018)
      const wj=ease(a-.068,a+edge,x)*(1-ease(b-edge,b+.049,x))*strength*q
      const wl=ease(a-pre,a+edge,x)*(1-ease(b-edge,b+post,x))*strength*q
      jawWeights[i]+=wj
      lipWeights[i]+=wl
      frames[k+J]+=wj*v[J]*(stress?1.09:1)
      frames[k+P]+=wl*v[P]
      frames[k+F]+=wl*v[F]
      frames[k+L]+=wj*v[L]
      frames[k+U]+=wl*v[U]
      frames[k+W]+=wl*v[W]
      // Contacts override the smooth vowel envelope, including brief stops.
      const hit=ease(a-.035,a-.003,x)*(1-ease(b-edge,b+.022,x))
      for(const j of [C,R,T])frames[k+j]=Math.max(frames[k+j],v[j]*hit)
    }
  }
  for(let i=0;i<n;i++){
    const k=i*STRIDE,e=energy[i],con=frames[k+C],roll=frames[k+R]
    const jw=1/Math.max(jawWeights[i],.52),lw=1/Math.max(lipWeights[i],.52)
    let voiced=0
    for(let j=Math.max(0,i-5);j<=Math.min(n-1,i+6);j++)
      voiced=Math.max(voiced,energy[j]*(1-Math.abs(i-j)/7))
    const active=ease(.006,.13,voiced)
    const gate=active*(.58+.42*ease(.01,.85,e))
    frames[k+J]=active*clamp(frames[k+J]*jw*(.68+.37*e)*(1-.80*con)*(1-.52*roll),0,.67)
    frames[k+P]*=lw*gate
    frames[k+F]*=lw*gate
    frames[k+L]*=jw*gate*(1-con)
    frames[k+U]*=lw*gate*(1-con)
    frames[k+W]*=lw*gate*(1-con*.84)
    frames[k+T]*=active*(1-con)
    frames[k+R]*=active
  }
}
// Hann-windowed radix-2 spectrum for speech with no phoneme timing. Analyze
// smoothed, tilt-corrected formant regions and broadband frication. This is
// an acoustic estimate and cannot reliably distinguish all consonant pairs.
function spectrum(rate,size){
  const re=new Float32Array(size),im=new Float32Array(size)
  const win=new Float32Array(size),rev=new Uint16Array(size)
  const cos=new Float32Array(size),sin=new Float32Array(size)
  for(let i=0;i<size;i++){
    const phase=2*Math.PI*i/size
    cos[i]=Math.cos(phase);sin[i]=-Math.sin(phase);win[i]=.5-.5*cos[i]
    rev[i]=(rev[i>>1]>>1)|((i&1)*(size>>1))
  }
  const bins=[110,350,520,760,1080,1550,2000,3000,3800,7300].map(hz=>Math.min(size/2,Math.round(hz*size/rate)))
  const bands=new Float32Array(bins.length-1)
  return function(read,start,stride=1){
    let rms=0
    for(let i=0;i<size;i++){
      const sample=read(start+i*stride)
      rms+=sample*sample
      re[rev[i]]=sample*win[i];im[i]=0
    }
    for(let half=1;half<size;half*=2){
      const span=half*2,inc=size/span
      for(let start=0;start<size;start+=span){
        for(let i=start,tw=0;i<start+half;i++,tw+=inc){
          const j=i+half,rr=re[j]*cos[tw]-im[j]*sin[tw],ii=re[j]*sin[tw]+im[j]*cos[tw]
          re[j]=re[i]-rr;im[j]=im[i]-ii;re[i]+=rr;im[i]+=ii
        }
      }
    }
    for(let i=0;i<bands.length;i++){
      let sum=0
      for(let k=bins[i];k<bins[i+1];k++)sum+=re[k]*re[k]+im[k]*im[k]
      bands[i]=Math.sqrt(sum/Math.max(1,bins[i+1]-bins[i]))
    }
    return {bands,rms:Math.sqrt(rms/size)}
  }
}
function acoustic(frame,k,b,e){
  const bass=b[0]+b[1],mid=b[2]+b[3],total=bass+mid+b[4]+1e-7
  const hiss=ease(.14,.85,(b[8]+.35*b[7])/(.16*total+.35*b[6]+1e-7))
  const front=ease(.13,.80,(b[5]+b[6])/(.26*total+b[4]+1e-7))*(1-hiss)
  const open=ease(.12,.68,(mid+.22*b[4])/total)
  const round=(1-front)*(1-hiss)*ease(.17,.69,(bass+.35*b[4])/total)
  const gate=ease(.05,.5,e)
  frame[k+J]=gate*((.126+.39*open+.08*e)*(.53+.47*e)*(1-hiss*.69))
  frame[k+P]=gate*round*.42
  frame[k+F]=gate*round*(.17+.20*open)
  frame[k+W]=gate*(front*.53+.32*hiss)
  frame[k+L]=gate*(.05+.18*open)
  frame[k+U]=gate*(.08+.15*front+.23*hiss)
  frame[k+T]=gate*.06*open
}
function normalize(rms){
  const hist=new Uint32Array(241)
  for(const x of rms)hist[clamp(Math.round(-40*Math.log10(x+1e-8)),0,240)]++
  let count=0,peak=0
  while(peak<240&&(count+=hist[peak])<rms.length*.05)peak++
  const reference=Math.max(.00022,10**(-peak/40))
  for(let i=0;i<rms.length;i++)rms[i]=clamp(((rms[i]/reference)**.58-.095)/.96)
}
// Symmetric low-pass smoothing with a small visual lead. Playback can seek
// directly to any frame without a stateful simulation or accumulating drift.
export function analyze(buffer){
  const rate=buffer.sampleRate,len=buffer.length,seconds=len/rate,n=Math.ceil(seconds*HZ)+1
  const l=buffer.getChannelData(0),r=buffer.numberOfChannels>1?buffer.getChannelData(1):l
  const read=i=>i<0||i>=len?0:(l[i]+r[i])*.5
  const events=timing(buffer.phonemes,seconds), raw=new Float32Array(n),frames=new Float32Array(n*STRIDE)
  const stride=Math.max(1,Math.round(rate/16000)),effective=rate/stride
  const size=effective<=10000?256:512,win=Math.floor(rate*.0125)
  let correction=0
  if(events.length){
    const hiss=new Float32Array(n)
    for(let i=0;i<n;i++){
      const center=Math.round(i*rate/HZ)
      let power=0,high=0
      for(let j=center-win;j<center+win;j+=stride){
        const v=read(j),dx=v-read(j-1)
        power+=v*v;high+=dx*dx
      }
      raw[i]=Math.sqrt(power*stride/(2*win))
      hiss[i]=ease(1600,3900,Math.sqrt(high/(power+1e-10))*rate/(2*Math.PI))
    }
    normalize(raw)
    for(let i=0;i<n;i++)hiss[i]*=ease(.015,.19,raw[i])
    correction=align(events,raw,hiss)
    for(const e of events){e.a+=correction;e.b+=correction}
    articulate(events,n,frames,raw)
  }else{
    const inspect=spectrum(effective,size),bins=new Float32Array(n*9)
    for(let i=0;i<n;i++){
      const {rms,bands}=inspect(read,Math.round(i*rate/HZ)-size/2*stride,stride)
      raw[i]=rms;bins.set(bands,9*i)
    }
    normalize(raw)
    for(let i=0;i<n;i++)acoustic(frames,i*STRIDE,bins.subarray(i*9,i*9+9),raw[i])
  }
  const blended=new Float32Array(frames.length),energy=new Float32Array(n)
  const kernel=events.length?[.06,.22,.44,.22,.06]:[.04,.11,.21,.28,.21,.11,.04]
  for(let i=0;i<n;i++){
    for(let j=0;j<kernel.length;j++){
      const m=clamp(i+j-(kernel.length>>1),0,n-1),w=kernel[j]
      energy[i]+=w*raw[m]
      for(let k=0;k<STRIDE;k++)blended[i*STRIDE+k]+=w*frames[m*STRIDE+k]
    }
    for(const k of [C,R,T])blended[i*STRIDE+k]=.29*blended[i*STRIDE+k]+.71*frames[i*STRIDE+k]
  }
  const p=new Float32Array(STRIDE)
  function at(secondsElapsed){
    if(!(secondsElapsed>=0&&secondsElapsed<seconds))return silence()
    const frame=Math.min((secondsElapsed+(events.length ? .009 : .028))*HZ,n-1),i=Math.min(n-2,Math.floor(frame)),u=frame-i
    const fade=ease(0,.022,secondsElapsed)*ease(0,.046,seconds-secondsElapsed)
    for(let j=0;j<STRIDE;j++){
      const k=i*STRIDE+j
      p[j]=(blended[k]*(1-u)+blended[k+STRIDE]*u)*fade
    }
    return unpack(p,0,(energy[i]*(1-u)+energy[i+1]*u)*fade)
  }
  at.offset=correction
  return at
}
export function liveAnalyzer(analyser){
  const rate=analyser.context.sampleRate,stride=Math.max(1,Math.round(rate/16000)),size=rate/stride<=10000?256:512
  analyser.fftSize=2**Math.ceil(Math.log2(size*stride))
  const samples=new Float32Array(analyser.fftSize),read=i=>samples[i]
  const inspect=spectrum(rate/stride,size),p=new Float32Array(STRIDE),out=new Float32Array(STRIDE)
  let top=.045,prior=0,last=performance.now()
  return function current(){
    const now=performance.now(),dt=clamp((now-last)/1000,.006,.25)
    last=now
    analyser.getFloatTimeDomainData(samples)
    const {rms,bands}=inspect(read,samples.length-size*stride,stride)
    top=Math.max(.012,rms,top*Math.exp(-dt*.55))
    const level=clamp((Math.max(0,rms-.0018)/top)**.59)
    acoustic(p,0,bands,level)
    const alpha=1-Math.exp(-dt/(level>prior ? .027 : .052))
    prior+=alpha*(level-prior)
    for(let i=0;i<STRIDE;i++)out[i]+=alpha*(p[i]-out[i])
    return unpack(out,0,prior)
  }
}
