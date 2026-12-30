const cap=(v,l=0,h=1)=>Math.max(l,Math.min(v,h))
export const moods=['Neutral','Happy','Serious','Surprised','Sad','Curious']
const zero=()=>({browInnerUp:0,jawOpen:0,mouthPucker:0,eyeWide:0,mouthSmile:0,eyeSquint:0,browDown:0,mouthFrown:0,browOuterUp:0})
function ex(n){return Object.assign(zero(),[
 {},{mouthSmile:.95,eyeSquint:.45,browOuterUp:.26,jawOpen:.145},
 {browDown:.92,eyeSquint:.37,mouthFrown:.35},
 {jawOpen:.62,mouthPucker:.49,browInnerUp:.95,browOuterUp:.8,eyeWide:1},
 {mouthFrown:.74,browInnerUp:1,browDown:.1,browOuterUp:-.32,eyeSquint:.12},
 {browOuterUp:.45,browInnerUp:.45,mouthSmile:.32,eyeSquint:.13}][n])}
const {sin,cos,abs}=Math
export function pose(t,s,mouth,live,manual,mood=s.mood,prev=null,u=1){
 const amp=s.intensity*.01,asym=s.asymmetry*.01,speed=s.blink*.01,energy=mouth?.energy||0,shift=s.motion*.01
 let a=ex(mood)
 if(prev!=null){let b=ex(prev);for(let k in a)a[k]=b[k]+(a[k]-b[k])*u}
 const v=sin(t*1.63)+.5*sin(t*2.7),head=shift*(.54+energy*s.gesture*.014),d=sin(.47*t)+.3*sin(t*1.93)
 let p={yaw:manual.x+.06*head*d,pitch:manual.y+(.018*v+.009*cos(t*4.61)+energy*.018)*head,roll:head*(.022*cos(t*1.49)+.013*sin(.32*t))+(mood===5?-.052:0)*amp,breath:(sin(t*1.59)+sin(t*1.2)*.23)*s.breath*.01}
 const tB=t*speed, blink=at=>{const dt=(tB%17-at)/Math.max(.05,speed);return Math.exp(-(dt*dt)/(dt<0?.0043:.0105))}
 const bl=speed===0?0:cap(1.18*(blink(2.62)+blink(6.15)+blink(6.49)+blink(10.42)+blink(15.86)))
 let gaze=((Math.tanh(sin(t*2.25)*7)*.09+Math.tanh(cos(t*.97)*10)*.13)*(.99-s.contact*.009)+.025*sin(t*1.3))-.48*Math.tanh(2.05*Math.sin(p.yaw))*Math.max(0,Math.cos(p.yaw))*s.contact*.01
 let gy=.035*cos(t*.91)+.03*Math.tanh(sin(t*2.15)*9)+p.pitch
 const sp=s.lips*.01
 p.browInnerUp=a.browInnerUp*amp+.025*(1+v)+energy*.13*s.sensitivity*.01
 for(let side of ['Left','Right']){
  let l=side==='Left'?1:-1,mult=1+asym*l*.1
  for(let k of ['mouthSmile','mouthFrown','browDown','eyeSquint','browOuterUp','eyeWide'])p[k+side]=a[k]*amp*mult
  p['mouthSmile'+side]+=amp*.027*sin(t*1.4)+energy*.048
  p['browOuterUp'+side]+=energy*.2*s.sensitivity*.01+(mood===5?l*.56*amp:0)
  p['eyeBlink'+side]=cap(bl*(1+l*.025))
  p['eyeLookOut'+side]=Math.max(0,gaze*l);p['eyeLookIn'+side]=Math.max(0,-gaze*l)
  p['eyeLookUp'+side]=cap(gy);p['eyeLookDown'+side]=cap(-gy)
 }
 p.mouthPucker=a.mouthPucker*amp;p.jawOpen=a.jawOpen*amp
 const signature=s.cal?.signature
 if(!live&&signature){
   const match=[null,'smile',null,'brows','frown',null][mood]
   let ref=signature[match]
   if(ref)for(let k in ref)if(k in p&&Number.isFinite(ref[k]))p[k]=.62*p[k]+.38*cap(ref[k])*amp
   if(mouth){
     mouth={...mouth}
     const speech=signature.speech
     const g=k=>cap(Number.isFinite(speech?.[k])?speech[k]:.12)
     if(speech){
       mouth.jawOpen*=cap(.84+g('jawOpen')*1.42,.82,1.18)
       for(let side of ['Left','Right'])p['mouthSmile'+side]+=g('mouthSmile'+side)*.28*energy
     }
     for(let [type,amount] of [['pucker',mouth.mouthPucker],['wide',mouth.mouthStretchLeft],['jaw',mouth.jawOpen]]){
       let data=signature[type]
       if(data&&amount>0)for(let k in data)if(k in mouth&&k!=='mouthClose'&&Number.isFinite(data[k]))mouth[k]=mouth[k]*(1-.18*amount)+.18*amount*cap(data[k])
     }
   }
 }
 if(live){
  const f=s.trackStrength*.01
  for(let k in live.shapes)p[k]=cap((p[k]||0)*(k.startsWith('mouth')?.4:.22)+live.shapes[k]*f)
  for(let k of ['yaw','roll','pitch'])p[k]+=live[k]*f
 }
 if(mouth){
  for(let k in mouth)if(k!=='energy')p[k]=cap(mouth[k]*sp+(k==='mouthClose'?0:(p[k]||0)*.13))
 }
 return p
}
export function captureSignature(samples,cal){
 const signature={}
 // Store only measured channel relationships. Camera frames are discarded.
 for(let key of ['smile','frown','brows','pucker','jaw','speech','grin','wide']){
  let group=samples[key];if(!group?.length)continue
  let avg={},count=0
  for(let d of group){
   let p=Tracker.adjust(d,cal).shapes
   for(let k of Object.keys(p))if(!k.startsWith('eyeLook')&&!k.startsWith('eyeBlink'))avg[k]=(avg[k]||0)+p[k]
   count++
  }
  signature[key]=Object.fromEntries(Object.entries(avg).map(([k,v])=>[k,Math.round(1000*v/count)/1000]))
 }
 return signature
}
