// EchoTwin | weak-perspective multi-view head fitting. All dimensions are in
// units of face height. Camera coordinates use +X right, +Y up and +Z near.
// A view's project array maps to the original image with a top-left origin.
const N=468
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x))
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const unit=a=>{const r=Math.hypot(...a)||1;return a.map(e=>e/r)}
const rotate=(r,x)=>r.map(row=>dot(row,x))
const transpose=r=>[0,1,2].map(i=>[r[0][i],r[1][i],r[2][i]])
const compose=(r,s)=>{let t=transpose(s);return r.map(row=>rotate(t,row))}
const median=xs=>xs.length?xs.sort((a,b)=>a-b)[xs.length>>1]:1
const finite=Number.isFinite
const aspect=d=>d?.width>0&&d?.height>0?d.width/d.height:1
const valid=p=>finite(p?.x)&&finite(p?.y)
const soft=(x,scale)=>1/(1+(x/scale)**2)
const indices=Array.from({length:N},(_,i)=>i)
const high=new Set([10,67,297,168,6,1,33,263,133,362,4,5,195,197,127,356,152,234,454,205,425,151,9,8,18,199,101,330,117,346,119,348])
const mobile=new Set([33,246,161,160,159,158,157,173,133,7,163,144,145,153,154,155,263,466,388,387,386,385,384,398,362,249,390,373,374,380,381,382,78,191,80,81,82,13,312,311,310,415,308,95,88,178,87,14,317,402,318,324,61,185,40,39,37,0,267,269,270,409,291,146,91,181,84,17,314,405,321,375])

function euler(pitch,yaw,roll){
 const a=Math.sin(pitch),b=Math.cos(pitch),c=Math.sin(yaw),d=Math.cos(yaw),e=Math.sin(roll),f=Math.cos(roll)
 return [[f*d,f*c*a-e*b,f*c*b+e*a],[e*d,e*c*a+f*b,e*c*b-f*a],[-c,d*a,d*b]]
}
function axes(d){
 const m=d.matrix
 if(m?.length===16){
  const x=unit([m[0],m[4],m[8]]),z=unit(cross(x,[m[1],m[5],m[9]]))
  if(dot(z,z)>.95)return [x,cross(z,x),z]
 }
 return euler(+d.pitch||0,+d.yaw||0,+d.roll||0)
}
// Undo the first camera's pose, preserving the exact image-plane constraints
// even on a slightly turned or tilted portrait.
function seed(d){
 const p=d.points,r=axes(d),rt=transpose(r),a=aspect(d)
 if(!(p?.length>=N)||!indices.every(i=>valid(p[i])&&finite(p[i].z)))throw Error('Use a clear face for the front photo.')
 let q=indices.map(i=>rotate(rt,[(p[i].x-.5)*a,.5-p[i].y,-a*p[i].z]))
 const h=q[10][1]-q[152][1]
 if(!(h>.045))throw Error('Move closer and keep your face upright in the front photo.')
 const mid=median([10,151,9,8,6,1,4,5,2,0,17,152].map(i=>q[i][0]))
 // MediaPipe's origin is near the face plane. Estimate the origin directly
 // along the depth axis to avoid a yaw-dependent shift on off-centre photos.
 const z=median([6,8,10,152,234,454,4,33,263].map((i,j)=>q[i][2]-[.025,.071,.037,-.01,-.39,-.39,.215,-.06,-.06][j]*h))
 const origin=[mid,(q[10][1]+q[152][1])*.5,z]
 const xyz=q.map(x=>sub(x,origin).map(v=>v/h))
 const c=rotate(r,origin)
 return {xyz,camera:{d,r,a,s:h,x:c[0],y:c[1],quality:1,error:0}}
}
function topology(base){
 const f=globalThis.Tracker?.triangles||[]
 const normals=indices.map(()=>[0,0,0]),links=indices.map(()=>new Set())
 for(let t=0;t+2<f.length;t+=3){
  const i=f[t],j=f[t+1],k=f[t+2]
  if(i>=N||j>=N||k>=N)continue
  let n=cross(sub(base[j],base[i]),sub(base[k],base[i]))
  for(const a of [i,j,k])for(let b=0;b<3;b++)normals[a][b]+=n[b]
  for(const [a,b] of [[i,j],[i,k],[k,j]]){links[a].add(b);links[b].add(a)}
 }
 // Model normals around the eyelids, lips and nostrils can flip at rest.
 // Blend in the coarse orientation for the fit only.
 let sign=normals[1][2]<0?-1:1
 return {links:links.map(x=>Array.from(x)),normals:base.map(([x,y,z],i)=>{
  const n=unit(normals[i]),prior=unit([x*1.45,y*.62,Math.max(.07,.43+z)])
  return unit(prior.map((v,j)=>v+sign*.85*n[j]))
 })}
}
function solve(mat,rhs){
 // Positive-definite normal equations with Tikhonov damping.
 let n=rhs.length
 for(let j=0;j<n;j++){
  for(let k=0;k<=j;k++){
   let value=mat[j][k]
   for(let i=0;i<k;i++)value-=mat[j][i]*mat[k][i]
   mat[j][k]=j===k?Math.sqrt(Math.max(1e-12,value)):value/mat[k][k]
  }
  for(let k=0;k<j;k++)rhs[j]-=mat[j][k]*rhs[k]
  rhs[j]/=mat[j][j]
 }
 for(let i=n-1;i>=0;i--){
  for(let k=i+1;k<n;k++)rhs[i]-=mat[k][i]*rhs[k]
  rhs[i]/=mat[i][i]
 }
 return rhs
}
function addRow(A,b,row,y,w){
 for(let j=0;j<b.length;j++){
  const coefficient=w*row[j]
  b[j]+=coefficient*y
  for(let k=0;k<=j;k++)A[j][k]+=coefficient*row[k]
 }
}
function diagonal(diag){return diag.map((v,i)=>diag.map((_,j)=>i===j?v:0))}
function detected(d,i){return d.points?.[i]||d.anchors?.[i]}
function residual(cam,x,i){
 const p=detected(cam.d,i),r=cam.r
 if(!valid(p))return null
 return [((p.x-.5)*cam.a-cam.x)/cam.s-dot(r[0],x),(.5-p.y-cam.y)/cam.s-dot(r[1],x)]
}
const visible=(n,r)=>clamp((dot(n,r[2])+.15)/.75)
function camera(d,base,normals){
 const a=aspect(d),initial=axes(d),p=indices.filter(i=>valid(detected(d,i)))
 let c={d,r:initial,a,s:1,x:0,y:0,error:1,quality:0}
 if(p.length<2)return c
 let sw=0,m=[0,0,0,0],correct=0,sideways=0,energy=0
 const samples=p.map(i=>{
  const u=detected(d,i),z=rotate(initial,base[i])
  // Avoid fitting the invisible far side to hallucinated profile landmarks.
  const w=p.length<40?1:(high.has(i)?2.4:mobile.has(i) ? .28 : 1)*(.08+.92*visible(normals[i],initial))
  const sample=[z[0],z[1],(u.x-.5)*a,.5-u.y]
  sw+=w
  for(let j=0;j<4;j++)m[j]+=sample[j]*w
  return {sample,i,w}
 })
 m=m.map(x=>x/sw)
 for(let {sample,w} of samples){
  const [x,y,u,v]=sample.map((x,i)=>x-m[i])
  correct+=w*(u*x+v*y);sideways+=w*(v*x-u*y);energy+=w*(x*x+y*y)
 }
 const r0=Math.atan2(sideways,correct),sc=Math.hypot(correct,sideways)/Math.max(energy,1e-9)
 if(!finite(sc)||sc<.026||sc>10)return c
 c.r=compose(euler(0,0,r0),initial)
 c.s=sc;c.x=m[2]-sc*(Math.cos(r0)*m[0]-Math.sin(r0)*m[1])
 c.y=m[3]-sc*(Math.cos(r0)*m[1]+Math.sin(r0)*m[0])
 // Joint robust refinement of rotation, isotropic scale and principal point.
 // Hard profiles with only a few anchors keep the user-supplied pose.
 if(p.length>=4){
  const prior=c.r
  for(let step=0;step<7;step++){
   const penalty=sw*(p.length<20?.022:.0014)
   const A=diagonal([penalty,penalty,.0015*sw,1e-5,1e-5,1e-5])
   const delta=compose(prior,transpose(c.r))
   const b=[penalty*(delta[2][1]-delta[1][2])/2,penalty*(delta[0][2]-delta[2][0])/2,.0015*sw*(delta[1][0]-delta[0][1])/2,0,0,0]
   for(const {i,w} of samples){
    const [x,y,z]=rotate(c.r,base[i]),[u,v]=residual(c,base[i],i)
    const wt=w*soft(Math.hypot(u,v),.028+.08/(1+step*2))
    addRow(A,b,[0,z,-y,x,1,0],u,wt)
    addRow(A,b,[-z,0,x,y,0,1],v,wt)
   }
   const q=solve(A,b)
   c.r=compose(euler(...q.slice(0,3).map(x=>clamp(x,-.082,.082))),c.r)
   c.x+=q[4]*c.s;c.y+=q[5]*c.s;c.s*=clamp(1+q[3],.88,1.12)
   if(Math.hypot(...q)<1e-6)break
  }
 }
 const distances=samples.filter(m=>m.w>.2).map(({i})=>Math.hypot(...residual(c,base[i],i)))
 c.error=median(distances)
 c.quality=soft(c.error,.04)*clamp((.11-c.error)/.05)*(p.length<30 ? .67 : 1)
 if(!finite(c.quality)||!finite(c.s)||c.s<.025||c.s>10)return {...c,r:initial,s:1,x:0,y:0,quality:0,error:1}
 return c
}
function refine(seed,front,cams,{normals,links}){
 // At each vertex, intersect the visible viewing rays. The depth prior
 // stabilizes shallow baselines, duplicate angles and sparse landmarks.
 const move=seed.map((x,i)=>{
  const A=diagonal([.16,.16,.16]),b=[0,0,0]
  for(let j=0;j<2;j++)addRow(A,b,front.r[j],0,mobile.has(i)?11:3.2)
  let sum=0
  for(const c of cams){
   if(c.quality<.04)continue
   const err=residual(c,x,i)
   if(!err)continue
   const baseline=Math.sqrt(Math.max(0,1-dot(front.r[2],c.r[2])**2))
   const vis=visible(normals[i],c.r)
   const w=c.quality*clamp(baseline*4)*(.015+.985*vis)*soft(Math.hypot(...err),.069)*(mobile.has(i) ? .58 : 1)
   for(let k=0;k<2;k++)addRow(A,b,c.r[k],err[k],w)
   sum+=w
  }
  if(sum<1e-5)return [0,0,0]
  const q=solve(A,b),length=Math.hypot(...q),limit=mobile.has(i) ? .044 : .082
  return q.map(v=>v*clamp(limit/Math.max(length,1e-9)))
 })
 // Regularize only the displacements to retain the individual facial detail
 // of the best lit reference image, including the thin lip and eyelid folds.
 let smooth=move
 for(let step=0;step<3;step++)smooth=move.map((v,i)=>{
  let adj=links[i]
  if(!adj.length)return v
  let influence=mobile.has(i) ? .83 : .59
  return v.map((x,k)=>x*(1-influence)+influence*adj.reduce((s,j)=>s+smooth[j][k],0)/adj.length)
 })
 // Prevent thin eyelid and lip folds from collapsing if a side photo has a
 // mismatched expression. Ordinary fits stay within these strain bounds.
 const output=seed.map((x,i)=>x.map((v,j)=>v+smooth[i][j]))
 for(let pass=0;pass<2;pass++)for(let i=0;i<N;i++)for(const j of links[i]){
  if(i>=j)continue
  const rest=Math.hypot(...sub(seed[i],seed[j])),edge=sub(output[i],output[j])
  const length=Math.hypot(...edge),limit=mobile.has(i)||mobile.has(j) ? .24 : .37
  if(!(rest>1e-6&&length>1e-6))continue
  const factor=.5*(clamp(length,rest*(1-limit),rest*(1+limit))/length-1)
  for(let k=0;k<3;k++){output[i][k]+=factor*edge[k];output[j][k]-=factor*edge[k]}
 }
 return output
}
function pack(cam,base,normals,isFront){
 const {a,r,s,x,y,quality,error}=cam
 const project=[...r[0].map(t=>t*s/a),x/a+.5,...r[1].map(t=>-t*s),.5-y]
 const visibility=normals.map(n=>visible(n,r))
 const uv=base.map((v,i)=>{
  const px=dot(r[0],v)*s/a+project[3],py=project[7]-dot(r[1],v)*s
  const p=detected(cam.d,i)
  if(!valid(p))return [px,py]
  const amount=isFront?1:visibility[i]*clamp((.094-Math.hypot((p.x-px)*a,p.y-py)/s)/.043)
  return [px+(p.x-px)*amount,py+(p.y-py)*amount]
 })
 return {project,dir:r[2].slice(),quality,error,yaw:Math.atan2(-r[2][0],r[2][2]),pitch:Math.asin(clamp(r[2][1],-1,1)),roll:Math.atan2(r[1][0],r[0][0]),uv,visibility}
}
export function fitHead(frontDetection,sideDetections=[]){
 const {xyz,camera:front}=seed(frontDetection),topo=topology(xyz)
 const sides=sideDetections.map(d=>d||{})
 let base=xyz,cams=[]
 for(let step=0;step<3&&sides.length;step++){
  cams=sides.map(d=>camera(d,base,topo.normals))
  base=refine(xyz,front,cams,topo)
 }
 // Re-center after triangulation. Update the camera transforms accordingly.
 const y0=(base[152][1]+base[10][1])*.5,h=base[10][1]-base[152][1]
 const origin=[0,y0,0]
 base=base.map(x=>sub(x,origin).map(v=>v/h))
 const views=[front,...cams].map((c,i)=>pack({...c,s:c.s*h,x:c.x+c.s*dot(c.r[0],origin),y:c.y+c.s*dot(c.r[1],origin)},base,topo.normals,i===0))
 return {base,views}
}
