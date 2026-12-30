// Orthographic registration of a rear photograph from the scalp silhouette,
// ears and nape. Segmentation and texture coordinates share a top-left origin.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const quantile=(a,f=.5)=>a.length?a.slice().sort((x,y)=>x-y)[Math.floor(f*(a.length-1))]:0
const range=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const valid=m=>m?.data&&m.width>=8&&m.height>=8&&m.data.length>=m.width*m.height
const pixels=(mask,x,y)=>x<0||x>=1||y<0||y>=1?0:mask.data[Math.floor(y*mask.height)*mask.width+Math.floor(x*mask.width)]
function project(x,y,s,aspect,roll,confidence){
 const a=Math.cos(roll),b=Math.sin(roll)
 return {project:[-a*s/aspect,-b*s/aspect,0,x,b*s,-a*s,0,y],dir:[0,0,-1],quality:confidence,yaw:Math.PI,pitch:0,roll,rear:true}
}
function islands(mask){
 // Connected face-class islands in a rear mask usually correspond to an ear.
 // The neck can also be classified as face, so geometry is checked below.
 const {width:w,height:h,data}=mask,bits=new Uint8Array(w*h),out=[]
 for(let i=0;i<bits.length;i++){
  if(bits[i]||data[i]!==3)continue
  const q=[i];bits[i]=1
  let l=w,r=-1,t=h,b=-1,sx=0,sy=0
  for(let k=0;k<q.length;k++){
   let p=q[k],x=p%w,y=(p/w)|0
   l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
   sx+=x+.5;sy+=y+.5
   for(let j of [x>0?p-1:-1,x<w-1?p+1:-1,p-w,p+w])if(j>=0&&j<bits.length&&!bits[j]&&data[j]===3){
    q.push(j);bits[j]=1
   }
  }
  if(q.length>=4)out.push({x:sx/q.length/w,y:sy/q.length/h,w:(r-l+1)/w,h:(b-t+1)/h,area:q.length/w/h})
 }
 return out
}
export function rearView({width,height},mask,shape={}){
 const a=width>0&&height>0?width/height:1
 const W=shape.width||1,H=shape.crown||.863
 const fallback=project(.5,.49,Math.min(.53,.64*a),a,0,.2)
 if(!valid(mask))return fallback
 const {width:w,height:h,data}=mask
 const rows=range(h,y=>{
  let l=w,r=-1,n=0,clothes=0,hair=0
  for(let i=0;i<w;i++){
   const c=data[i+y*w]
   if(c===1||c===2||c===3){l=Math.min(l,i);r=i;n++}
   if(c===1)hair++
   if(c===4)clothes++
  }
  return {x:(l+r+1)/(2*w),y:(y+.5)/h,n:n/w,width:(r-l+1)/w,clothes:clothes/w,hair:hair/w}
 })
 const first=rows.findIndex((r,i)=>r.n>.024&&rows[i+1]?.n>.028&&rows[i+2]?.n>.03)
 if(first<0)return fallback
 const top=first/h,collar=rows.find(r=>r.y>top+.06&&r.clothes>.14)?.y||1
 const upper=rows.filter(r=>r.y>top&&r.y<top+(collar-top)*.77&&r.n>.03&&r.n>r.width*.32)
 if(upper.length<5)return fallback
 const breadth=quantile(upper.map(r=>r.width),.86),sWidth=breadth*a/(.97*W)
 const cx=quantile(upper.filter(r=>r.width>breadth*.72).map(r=>r.x))
 let scale=sWidth
 if(collar<1){
  const fromHeight=(collar-top)/(H+.565)
  scale=clamp(sWidth,.77*fromHeight,1.25*fromHeight)
 }
 if(!(scale>.04))return fallback
 const components=islands(mask).filter(c=>c.area*a>scale*scale*.002&&c.w*a<.22*scale&&c.h>.105*scale&&c.h<.49*scale&&Math.abs(c.y-top-H*scale)<scale*.28)
 const ear=side=>components.filter(c=>{
  let lateral=(c.x-cx)*a/scale*side
  return lateral>.25*W&&lateral<.62*W
 }).sort((x,y)=>y.area-x.area)[0]
 const left=ear(-1),right=ear(1)
 let cxFinal=cx,cy=top+H*scale,roll=0,confidence=.53
 if(left&&right){
  const dx=(right.x-left.x)*a,dy=right.y-left.y
  const span=Math.hypot(dx,dy)/(.807*W)
  const midY=(left.y+right.y)*.5,eyeHeight=(midY-top)/H
  if(span>.65*scale&&span<1.42*scale&&Math.abs(dy)<.43*dx){
   roll=-Math.atan2(dy,dx)
   scale=span*.37+eyeHeight*.47+scale*.16
   cxFinal=.94*(left.x+right.x)*.5+.06*cx
   cy=midY*.89+(top+H*scale)*.11
   confidence=.97
  }
 }
 if(confidence<.9){
  // Height from a short haircut's hair-to-neck boundary helps when the
  // subject has one hidden ear. Ignore this cue for longer hairstyles.
  let ys=[]
  for(let j=-6;j<=6;j++){
   let x=cx+j*scale*.021/a,seen=0
   for(let k=first;k<h;k++){
    let y=(k+.5)/h,kind=pixels(mask,x,y)
    if(kind===1)seen++
    else if(seen>.34*scale*h&&[2,3].includes(kind)&&y>top+(H+.05)*scale){ys.push(y);break}
   }
  }
  const nape=quantile(ys)
  if(ys.length>7&&nape>top+(H+.08)*scale&&nape<top+(H+.49)*scale){
   scale=.53*scale+.47*(nape-top)/(H+.31)
   confidence=.7
  }
  const one=left||right
  if(one&&Math.abs(one.y-top-H*scale)<.17*scale){
   scale=.48*scale+.52*(one.y-top)/H
   confidence=Math.max(confidence,.75)
  }
  cy=top+H*scale
 }
 if(top===0||cxFinal-scale*.42*W/a<0||cxFinal+scale*.42*W/a>1)confidence*=.63
 return project(cxFinal,cy,scale,a,roll,confidence)
}

// Estimate a source rectangle from a visible near-side pinna. Scan across the
// mask in the person's local horizontal direction. A thick continuous skin run
// only identifies the cheek and is never used alone to infer an ear.
export function earUV(view,mask,shape={}){
 if(!valid(mask)||!view?.project||view.rear||Math.abs(view.yaw)<.20||view.quality<.18)return null
 const p=view.project,side=view.yaw>0?-1:1
 const W=shape.width||1,D=shape.depth||1,H=shape.earH||.31
 const su=Math.hypot(p[0],p[1],p[2]),sv=Math.hypot(p[4],p[5],p[6])
 if(su*mask.width<45||sv*mask.height<45)return null
 const x0=p[3]+p[0]*side*.435*W-p[2]*.465*D
 const y0=p[7]+p[4]*side*.435*W-p[6]*.465*D
 const c=Math.cos(view.roll||0),s=Math.sin(view.roll||0)
 const at=(x,y)=>pixels(mask,x0+su*(side*c*x+s*y),y0+sv*(-side*s*x+c*y))
 const runs=[]
 for(let row=-36;row<=35;row++){
  let y=row*.008,inside=false,start=null
  for(let j=40;j>=-38;j--){
   const x=j*.008,hit=at(x,y)===3
   if(hit&&!inside){inside=true;start=x}
   if(!hit&&inside){
    let width=start-x,center=(start+x)*.5
    if(width>.025&&width<.288&&Math.abs(center)<.22&&start>-.075&&at(x-.014,y)!==3){
     runs.push({y,start,end:x,width});break
    }
    inside=false
   }
  }
 }
 if(runs.length<7)return null
 let top=quantile(runs.map(z=>z.y),.05)-.014
 let bottom=quantile(runs.map(z=>z.y),.95)
 if(bottom-top<.080||bottom-top>H*1.42||top>.02||top<-.30)return null
 const observed=quantile(runs.map(z=>z.width),.85)
 const predicted=.105+.18*Math.abs(Math.sin(view.yaw))
 let width=clamp(.75*observed+.25*predicted+.02,.122,.255)
 let height=clamp(.82*H+.18*(bottom-top+.105),.28,.39)
 let outward=quantile(runs.map(z=>z.start),.84)
 let centerX=outward-.48*width,centerY=top+height*.5+.013
 const x=x0+su*(side*c*centerX+s*centerY),y=y0+sv*(-side*s*centerX+c*centerY)
 const w=width*su,h=height*sv
 if(x-w/2<0||x+w/2>1||y-h/2<0||y+h/2>1||at(centerX,centerY)!==3)return null
 return {x,y,w,h}
}
