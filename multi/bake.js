import {fitHead} from './fit.js'
import {rearView,earUV} from './rear.js'
import {loft,clamp,lerp,ease,geometry,N,M,rim} from './shell.js'
const {min,max,abs,floor,sin,cos,PI,hypot,sign}=Math
export function cv(w,h){
 const cn=document.createElement('canvas');cn.width=w;cn.height=h;return cn.getContext('2d',{willReadFrequently:true})
}
export const encodeCanvas=(c,q=.946)=>new Promise((res,rej)=>c.canvas.toBlob(b=>b?res(b):rej(Error('Could not store this photo.')),'image/jpeg',q))
export async function pixels(file,size=1440){
 let b=await createImageBitmap(file),f=min(1,size/max(b.width,b.height)),w=Math.round(f*b.width),h=Math.round(f*b.height)
 let c=cv(w,h);c.drawImage(b,0,0,w,h);b.close();return c
}
const tick=()=>new Promise(r=>setTimeout(r,0))
function sample(view,u,v,c){
 const x=clamp(u*view.w-.5,0,view.w-1.01),y=clamp(v*view.h-.5,0,view.h-1.01)
 const ix=x|0,iy=y|0,i=(iy*view.w+ix)*4+c,d=view.rgb,w=view.w*4
 return lerp(lerp(d[i],d[i+4],x-ix),lerp(d[i+w],d[i+w+4],x-ix),y-iy)
}
function point(v,x,y,z){let [a,b,c,d,e,f,g,h]=v.project;return [a*x+b*y+c*z+d,e*x+f*y+g*z+h]}
function maskAt(mask,u,v){
 if(!mask)return 3
 return u<0||v<0||u>=1||v>=1?0:mask.data[(v*mask.height|0)*mask.width+(u*mask.width|0)]
}
function measure(base,front,views){
 let H=front.project[7],w=0,n=0,top=0
 const mask=front.mask,s=hypot(...front.project.slice(4,7))
 if(mask){
 for(let y=0;y<256;y++){
  let lo=256,hi=0
  for(let x=0;x<256;x++)if([1,3,5].includes(mask.data[y*256+x])){lo=min(lo,x);hi=max(hi,x)}
  if(hi-lo>9&&!top)top=y/256
  const py=(H-y/256)/s
  if(py>.15&&py<.54&&hi-lo>20){w+=(hi-lo)/256*front.w/front.h/s;n++}
 }}
 const skullWidth=base[454][0]-base[234][0]
 let width=clamp(.61*skullWidth/.817+.39*(n?w/n/.955:1),.87,1.19)
 let crown=top?clamp((H-top-front.project[6]*.4)/s,.69,1.07):.856
 let depth=clamp(.9+width*.1+(crown-.855)*.33,.92,1.14)
 return {crown,width,depth,earH:.305}
}
export function faceUV([x,y,z]){
 const u=x+Math.sign(x)*ease(.236,.41,abs(x))*(.035-z)*.51
 return [clamp(.5+u*.62,.002,.998),clamp(.5+.90*y,.002,.998)]
}
function raster(base,views,tri){
 const W=1280,H=960,c=cv(W,H),data=c.createImageData(W,H),buf=data.data
 const coords=base.map(p=>{let [x,y]=faceUV(p);return [x*W,(1-y)*H]})
 const mix=views.map((v,k)=>base.map(([x,y,z],i)=>{
  if(k===0)return 1-.972*ease(.232,.382,abs(x))*ease(-.068,-.265,z)
  if(v.dir[0]*x<0)return 0
  let w=ease(.208,.336,abs(x))*ease(.018,-.19,z)
  const a=clamp((abs(v.yaw)-.05)/.97,.08,1)
  return w*v.quality*a*a*5*clamp(v.visibility[i],.12,1)
 }))
 let ix=new Float64Array(views.length*3)
 for(let k=0;k<tri.length;k+=3){
  let a=tri[k],b=tri[k+1],f=tri[k+2]
  let [x,y]=coords[a],[x1,y1]=coords[b],[x2,y2]=coords[f]
  let lx=max(0,floor(min(x,x1,x2))-1),hx=min(W-1,max(x,x1,x2)+1),ly=max(0,floor(min(y,y1,y2))-1),hy=min(H-1,max(y,y1,y2)+1)
  let den=(x1-x)*(y2-y)-(x2-x)*(y1-y);if(abs(den)<.000001)continue
  for(let row=ly;row<=hy;row++)for(let col=lx;col<=hx;col++){
   let B=((col+.5-x)*(y2-y)-(row+.5-y)*(x2-x))/den,C=((row+.5-y)*(x1-x)-(col+.5-x)*(y1-y))/den,A=1-B-C
   if(A<-.00001||B<-.00001||C<-.00001)continue
   let i=(row*W+col)*4,r=0,g=0,h=0,total=0
   for(let j=0;j<views.length;j++){
    let v=views[j],uv=v.uv,s=mix[j],d=(A*s[a]+B*s[b]+C*s[f])
    if(d<.001)continue
    let u=A*uv[a][0]+B*uv[b][0]+C*uv[f][0],t=A*uv[a][1]+B*uv[b][1]+C*uv[f][1]
    if(j&&(!maskAt(v.mask,u,t)||maskAt(v.mask,u,t)===4))continue
    r+=d*sample(v,u,t,0);g+=d*sample(v,u,t,1);h+=d*sample(v,u,t,2);total+=d
   }
   buf[i]=r/total;buf[i+1]=g/total;buf[i+2]=h/total;buf[i+3]=255
  }
 }
 // Fill filtering gutters along every chart edge. Do not change interior samples.
 for(let pass=0;pass<14;pass++){
  const tmp=new Uint8ClampedArray(buf)
  for(let i=4*W;i<buf.length-4*W;i+=4){
   if(tmp[i+3])continue
   let j=tmp[i+7]?i+4:tmp[i-1]?i-4:tmp[i+4*W+3]?i+4*W:tmp[i-4*W+3]?i-4*W:-1
   if(j>=0){buf[i]=tmp[j];buf[i+1]=tmp[j+1];buf[i+2]=tmp[j+2];buf[i+3]=255}
  }
 }
 c.putImageData(data,0,0);return c
}
function earTexture(best,s,skin){
 const c=cv(200,290),data=c.createImageData(200,290),buf=data.data,v=best
 let e=v.ear
 if(!e){let [x,y]=point(v,s*.425,.005,-.475);e={x,y,w:.144*hypot(...v.project.slice(0,3)),h:.30*hypot(...v.project.slice(4,7))}}
 for(let y=0;y<290;y++)for(let x=0;x<200;x++){
  let X=x/200-.5,Y=y/290-.5,mirror=v.dir[0]*s<0?-1:1
  let u=e.x+(X*.88-s*Y*.27)*mirror*e.w,t=e.y+Y*e.h*.88
  const m=maskAt(v.mask,u,t)
  let value=sample(v,u,t,0),hue=value*.5+sample(v,u,t,1)*.35+sample(v,u,t,2)*.15
  let ok=ease(.34,.73,hue/max(12,skin[0]*.74))*(m===3?1:.72)*ease(.60,.34,hypot(X,Y))
  for(let l=0;l<3;l++)buf[4*(y*200+x)+l]=lerp(skin[l]*(.92+(l===0?.065:0)),sample(v,u,t,l),ok)
  buf[4*(y*200+x)+3]=255
 }
 c.putImageData(data,0,0);return c
}
function seedColor(v,landmark){
 let [u,t]=v.uv[landmark]
 return [0,1,2].map(k=>sample(v,u,t,k))
}
function prep(v){
 const W=v.mask.width,H=v.mask.height,mask=v.mask.data,d=new Int32Array(W*H).fill(-1)
 for(let i=W+1;i<d.length-W-1;i++){
  if([1,2,3,5].includes(mask[i])&&mask[i+1]&&mask[i-1]&&mask[i+W]&&mask[i-W])d[i]=i
 }
 function fill(a){
  const q=new Int32Array(a.length);let n=0
  for(let i=0;i<a.length;i++)if(a[i]>=0)q[n++]=i
  for(let j=0;j<n;j++){
   let i=q[j],x=i%W
   for(let k of [i-W,i+W,x?i-1:i,x<W-1?i+1:i])if(a[k]===-1){a[k]=a[i];q[n++]=k}
  }
 }
 fill(d);v.valid=d
}
// Choose the widest clean patch of photographed hair for unseen regions.
// An inscribed square stays inside the segmentation mask at every sample.
function hairPatch(v){
 const a=new Uint16Array(65536),m=v.mask.data
 let size=0,idx=0
 for(let y=1;y<255;y++)for(let x=1;x<255;x++){
  let i=y*256+x
  if(m[i]!==1)continue
  a[i]=1+min(a[i-1],a[i-256],a[i-257])
  if(a[i]>size){idx=i;size=a[i]}
 }
 return {size,v,u:(idx%256+.5-size*.5)/256,t:((idx>>8)+.5-size*.5)/256,r:size*.42/256}
}
function skullAtlas(patch,views,skin,shape,face,base){
 const swatch=views.map(hairPatch).sort((a,b)=>b.size-a.size)[0]
 const hasHair=swatch.size>8
 const front={w:face.canvas.width,h:face.canvas.height,rgb:face.getImageData(0,0,face.canvas.width,face.canvas.height).data}
 const edge=rim.map(i=>faceUV(base[i]))
 const cheek=[205,425].map(i=>({uv:faceUV(base[i]),mean:seedColor(views[0],i)}))
 const rear=views.find(v=>v.rear)
 const ping=x=>abs((x+49)%4-2)-1
 const W=1728,H=704,c=cv(W,H),data=c.createImageData(W,H),buf=data.data
 const g=geometry(patch),pos=g.attributes.position.array,norm=g.attributes.normal.array
 const values=new Float32Array(6)
 // Parameterized texture chart. Rank image samples by the angle between the
 // local surface normal and each camera. Reject background and covered skin.
 for(let y0=0;y0<H;y0++)for(let x0=0;x0<W;x0++){
  const a=x0/(W-1)*N,b=y0/(H-1)*M,i=min(N-1,a|0),j=min(M-1,b|0)
  const x1=a-i,y1=b-j,idx=3*(i*(M+1)+j),next=idx+3*(M+1)
  for(let k=0;k<6;k++){
   let q=k<3?pos:norm,h=k%3
   values[k]=lerp(lerp(q[idx+h],q[next+h],x1),lerp(q[idx+h+3],q[next+h+3],x1),y1)
  }
  let x=values[0],y=values[1],z=values[2],nx=values[3],ny=values[4],nz=values[5]
  let t=y0/(H-1)
  if(t>.954){nx=x*2;ny=(y-.21)*2;nz=-1}
  let R=0,G=0,B=0,sum=0
  for(let k=0;k<views.length;k++){
   let v=views[k],r=v.project,dir=v.dir
   let dot=nx*dir[0]+ny*dir[1]+nz*dir[2]
   let u=r[0]*x+r[1]*y+r[2]*z+r[3],h=r[4]*x+r[5]*y+r[6]*z+r[7]
   let side=x*dir[0]>0
   if(side&&v.ear){
    let q=ease(.19,.385,abs(x))*ease(.55,.17,abs(y))*ease(-.12,-.44,z)
    u+=q*v.dx;h+=q*v.dy
   }
   if(v.rear){dot+=.3*ease(-.39,-.83,z); if(z>-.44)continue}
   else if(z<-.7&&y<.34&&!side)continue
   let m=v.mask,ix=clamp(u*256|0,0,255),iy=clamp(h*256|0,0,255),id=iy*256+ix,kind=m.data[id]
   const nearest=v.valid[id]
   if(nearest<0)continue
   let dx=nearest%256-ix,dy=(nearest>>8)-iy
   let dist=abs(dx)+abs(dy)+256*(abs(u-clamp(u))+abs(h-clamp(h)))
   if(dot<-.10||dist>14||v.rear&&z>-.47)continue
   if(dist>0){
    u=(ix+dx+.5+clamp((u*256)%1-.5,-.42,.42))/256
    h=(iy+dy+.5+clamp((h*256)%1-.5,-.42,.42))/256
   }
   let w=(max(.01,dot+.18)**5)*v.quality/(1+.42*dist)
   if(!k)w*=1.18
   if(v.rear)w*=ease(-.455,-.775,z)
   if(!v.rear&&kind!==1)w*=1-.99*ease(-.48,-.64,z)
   if(v.rear&&kind!==1)w*=1-.96*ease(.28,.4,abs(x))
   R+=w*sample(v,u,h,0);G+=w*sample(v,u,h,1);B+=w*sample(v,u,h,2);sum+=w
  }
  let q=(y0*W+x0)*4
  let occ=1-.29*ease(-.29,-.45,y)*ease(0,-.4,z)
  if(sum>=.00003){buf[q]=R/sum*occ;buf[q+1]=G/sum*occ;buf[q+2]=B/sum*occ}
  // Reproject into regions occluded by the ears and continue hair growth
  // around the nape. Feather the falloff, leaving the visible source detail.
  const dy=sin(171*x+201*y+150*z)*.005+sin(391*y+228*z+513*x)*.003
  const earBand=ease(.256,.122,y)*ease(-.292,-.423,z)
  const posterior=ease(-.415,-.62,z)
  const notRear=rear?1-ease(-.57,-.79,z)*ease(.395,.22,abs(x)):1
  const occluded=max(earBand,posterior)*notRear
  const blend=max(occluded,ease(.0009,.00003,sum),ease(-.3,-.435,y)*notRear)
  if(blend>.001){
   let seam=ease(-.451,-.65,z),margin=lerp(.079,-.263,seam)-.027*cos(x*10)+1.5*dy
   const growth=hasHair?ease(margin-.072,margin+.035,y):0
   // Warp a reflected patch of real strands into gaps left by missing angles.
   const arc=Math.atan2(x,-z-.42),r=swatch.r
   let su=swatch.u+r*ping((arc*.53+.16*sin(y*4)+.032*sin(7*arc+8*y))*.44/max(r,.045))
   let st=swatch.t+r*ping((y-.17*cos(arc*1.37))*.45/max(r,.045))
   let ao=1-.45*Math.exp(-((y+.039)**2+(z+.482)**2)*50)
   for(let k=0;k<3;k++){
    // Carry pores and fine variation from the same side of the face.
    const C=cheek[x<0?0:1]
    let du=.036*ping(16*z+sin(10*y)),dv=.053*ping(17*y+sin(8*z))
    let detail=clamp(sample(front,C.uv[0]+du,1-C.uv[1]+dv,k)-C.mean[k],-24,24)
    let B=(skin[k]+detail*.55)*(.84+.013*sin(27*y+x*12)+dy*.8)*occ*ao
    if(growth)B=lerp(B,sample(swatch.v,su,st,k)*(.79+.20*ease(-.09,.4,y)),growth)
    buf[q+k]=lerp(buf[q+k],B,blend)
   }
  }
  // Match the complete face chart under the moving perimeter vertices.
  if(t<.091){
   const ri=x0*36/(W-1),ii=ri|0,L=edge[ii%36],R=edge[(ii+1)%36]
   let u=lerp(L[0],R[0],ri-ii),v=1-lerp(L[1],R[1],ri-ii),w=ease(.068,0,t)
   for(let k=0;k<3;k++)buf[q+k]=lerp(buf[q+k],sample(front,u,v,k),w)
  }
  buf[q+3]=255
 }
 g.dispose();c.putImageData(data,0,0);return c
}
export async function buildHead(entries,progress=()=>{},signal){
 const valid=entries.filter(e=>e.d&&!e.rear).sort((a,b)=>abs(a.d.yaw)-abs(b.d.yaw))
 const rear=entries.find(e=>e.rear)
 if(valid.length<2||abs(valid[0].d.yaw)>.34)throw Error('Choose a straight-on face and at least one angled face.')
 let d=valid[0].d
 progress('Fitting the cameras and triangulating facial landmarks…')
 const {base,views:all}=fitHead(d,valid.slice(1).map(e=>e.d)),views=[]
 if(!all.some(v=>v.quality>.08&&abs(v.yaw)>.24))throw Error('The angles are too similar. Include a left or right turn of at least 20°.')
 await tick()
 const add=async(e,v)=>{
  const c=await pixels(e.file,1440),w=c.canvas.width,h=c.canvas.height
  Object.assign(v,{w,h,rgb:c.getImageData(0,0,w,h).data,mask:e.mask})
  prep(v);views.push(v);c.canvas.width=1
 }
 for(let i=0;i<valid.length;i++){signal?.throwIfAborted();if(all[i].quality>.08)await add(valid[i],all[i])}
 const shape=measure(base,views[0],views)
 const skin=seedColor(views[0],205).map((v,i)=>.5*v+.5*seedColor(views[0],425)[i])
 for(let v of views)if(abs(v.yaw)>.2){
   const e=earUV(v,v.mask,shape)
   if(e){let [px,py]=point(v,sign(v.dir[0])*.438*shape.width,.003,-.467*shape.depth)
   v.ear=e;v.dx=clamp(e.x-px,-.13,.13);v.dy=clamp(e.y-py,-.09,.09)}
 }
 progress('Blending facial detail from '+views.length+' camera angles…');await tick()
 // If only one cheek was seen, reflect its virtual camera for the hidden side.
 // Keep the original face near the midline and preserve real captures in metadata.
 const cameras=views.slice()
 if(!views.some(v=>v.dir[0]>.22)||!views.some(v=>v.dir[0]<-.22)){
  let best=views.reduce((a,b)=>abs(b.dir[0])>abs(a.dir[0])?b:a)
  if(abs(best.dir[0])>.2){
   let p=best.project.slice();p[0]*=-1;p[4]*=-1
   const v={...best,quality:best.quality*.87,project:p,dir:[-best.dir[0],...best.dir.slice(1)]}
   v.uv=base.map(q=>point(v,...q))
   v.visibility=base.map(()=>.9)
   cameras.push(v)
  }
 }
 const face=raster(base,cameras,Tracker.triangles)
 const ears=[-1,1].map(s=>{
  const candidates=views.filter(v=>v.ear)
  const best=(candidates.length?candidates:views).reduce((a,b)=>b.dir[0]*s>a.dir[0]*s?b:a)
  return earTexture(best,s,skin)
 })
 if(rear){await add(rear,rearView(rear,rear.mask,shape));cameras.push(views[views.length-1])}
 signal?.throwIfAborted();progress('Projecting hair, ears and the back of the head…');await tick()
 const cap=skullAtlas(loft(base,shape),cameras,skin,shape,face,base)
 let pieces=await Promise.all([valid[0].file,encodeCanvas(face,.972),encodeCanvas(cap),...ears.map(c=>encodeCanvas(c))])
 const meta={format:'EchoTwinHead2',d:{...d,views:views.length,head:true},shape,skin,base,angles:views.map(v=>Math.round(v.yaw*180/PI)),rear:!!rear,media:pieces.map(x=>[x.size,x.type])}
 const json=new TextEncoder().encode(JSON.stringify(meta))
 return {file:new File(['ETHD0002',new Uint32Array([json.length]),json,...pieces],valid[0].file.name.replace(/\.[^.]*$/,'')+'.head',{type:'application/x-echotwin-head'}),d:meta.d}
}
export async function readHead(file,img){
 const size=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true)
 if(size>2e6||size>file.size)throw Error('Invalid 3D head header.')
 const meta=JSON.parse(await file.slice(12,12+size).text())
 if(meta.format!=='EchoTwinHead2'||meta.base.length!==468||meta.media.length!==5||!meta.base.every(p=>p.length===3&&p.every(q=>Number.isFinite(q)&&abs(q)<3)))throw Error('Invalid 3D head coordinates.')
 let n=size+12
 const pieces=meta.media.map(([l,t])=>{if(!Number.isInteger(l)||l<=0||n+l>file.size)throw Error('Incomplete head file.');let o=file.slice(n,n+l,t);n+=l;return o})
 const [image,face,cap,...ears]=await Promise.all(pieces.map(img))
 return {...meta,image,face,cap,ears,front:pieces[0]}
}
