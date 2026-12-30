// Estimate a typical voiced fundamental. Use to select a text reader, never to infer identity.
export function voicePitch(buffer){
 const src=buffer.getChannelData(0),rate=buffer.sampleRate,step=Math.max(1,Math.round(rate/8000)),hz=rate/step
 const size=Math.round(hz*.055),f=new Float32Array(size),periods=[]
 const low=Math.floor(hz/315),high=Math.ceil(hz/73)
 for(let at=0;at+size*step<src.length;at+=Math.max(Math.round(rate*.045),Math.floor(src.length/320))){
  let mean=0,power=0
  for(let i=0;i<size;i++){
   let z=0;for(let j=0;j<step;j++)z+=src[at+i*step+j]
   f[i]=z/step;mean+=f[i]
  }
  for(let i=0;i<size;i++){f[i]-=mean/size;power+=f[i]*f[i]}
  if(power/size<.00004)continue
  let best=0,lag=0
  for(let k=low;k<=high;k++){
   let ab=0,d=0
   for(let i=k;i<size;i++){let a=f[i],b=f[i-k];ab+=a*b;d+=a*a+b*b}
   let score=2*ab/d-.15*k/high
   if(score>best){best=score;lag=k}
  }
  if(best>.58&&lag>low&&lag<high)periods.push(hz/lag)
 }
 return periods.length>=4?Math.round(periods.sort((a,b)=>a-b)[periods.length>>1]):0
}
