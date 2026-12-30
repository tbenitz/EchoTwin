// Eye reconstruction for the canonical 468-point face. The aperture and both lids
// share the same moving margins. Texture coordinates follow the globe underneath
// the lids, so the iris is occluded, not compressed, when the eyelids meet.
import * as T from 'three'

const spec=[
 {name:'Right', iris:468,
  upper:[33,246,161,160,159,158,157,173,133], lower:[33,7,163,144,145,153,154,155,133],
  above:[130,247,30,29,27,28,56,190,243], below:[130,25,110,24,23,22,26,112,243]},
 {name:'Left',iris:473,
  upper:[263,466,388,387,386,385,384,398,362],lower:[263,249,390,373,374,380,381,382,362],
  above:[359,467,260,259,257,258,286,414,463],below:[359,255,339,254,253,252,256,341,463]}
]
const inside=new Set(spec.flatMap(s=>[...s.upper,...s.lower]))
export function openEyes(indices){
 const result=[]
 for(let i=0;i<indices.length;i+=3){
   if(!inside.has(indices[i])&&!inside.has(indices[i+1])&&!inside.has(indices[i+2]))result.push(indices[i],indices[i+1],indices[i+2])
 }
 return result
}
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),lerp=(a,b,t)=>a+(b-a)*t
const smooth=(a,b,x)=>{const r=clamp((x-a)/(b-a));return r*r*(3-2*r)}
const SUB=4,COLS=8*SUB,ROWS=10,STRIDE=COLS+1,COUNT=STRIDE*(ROWS+1)

// Small per-eye texture space in iris radii, with its horizontal axis aligned
// to the two pupils. Only these two texture crops are uploaded to the GPU.
function estimateIris(canvas, upper, lower){
 const size=canvas.width,data=canvas.getContext('2d').getImageData(0,0,size,size).data
 const pixel=(x,y)=>4*(Math.floor(size*(.5+y/8))*size+Math.floor(size*(.5+x/8)))
 const lum=(x,y)=>{const q=pixel(x,y);return data[q]*.29+data[q+1]*.6+data[q+2]*.11}
 // Find the strongest sustained limbal boundary on both exposed sides of the
 // iris. A central prior regularizes the solution for occluded, dark eyes.
 const rays=[-.39,-.22,-.05,.08,.18,.28,.4,.51].flatMap(a=>[-1,1].map(k=>[Math.cos(a)*k,Math.sin(a)]))
 let best=-Infinity,cx=0,cy=0,r=1
 for(let h=-5;h<=5;h++)for(let v=-6;v<=6;v++)for(let j=-4;j<=4;j++){
   const x=h*.04,y=v*.04,R=1+j*.037
   let score=0
   for(const [a,b] of rays){
    const before=lum(x+a*(R-.08),y+b*(R-.08)),after=lum(x+a*(R+.086),y+b*(R+.086))
    score+=clamp(after-before,-37,107)
   }
   score=score/rays.length-h*h*.44-v*v*.11-j*j*.38
   if(score>best){best=score;cx=x;cy=y;r=R}
 }
 const bounds=(path,x)=>{
   for(let i=0;i<8;i++){
     const x0=path[i][0],x1=path[i+1][0]
     if((x>=x0)===(x<=x1))return lerp(path[i][1],path[i+1][1],clamp((x-x0)/(x1-x0||.001)))
   }
   return 0
 }
 // Independently estimate the two fields of visible sclera to preserve the
 // face's light direction when a moving iris reveals previously hidden white.
 const sample=(sign)=>{
   const pixelSet=[]
   for(let u=1.13;u<=1.5;u+=.04){
     const x=cx+sign*r*u,a=bounds(upper,x),b=bounds(lower,x)
     if(b-a<.18)continue
     for(let f=.36;f<.8;f+=.08){
       const y=lerp(a,b,f)
       pixelSet.push({i:pixel(x,y),v:lum(x,y)})
     }
   }
   pixelSet.sort((a,b)=>a.v-b.v)
   const mid=pixelSet.slice(Math.floor(.48*pixelSet.length),Math.ceil(.83*pixelSet.length))
   if(!mid.length)return new T.Color(.28,.23,.2)
   const tone=[0,1,2].map(k=>mid.reduce((s,t)=>s+data[t.i+k],0)/mid.length/255)
   return new T.Color().setRGB(...tone,T.SRGBColorSpace)
 }
 const left=sample(-1),right=sample(1)
 const lv=left.g,rv=right.g
 if(lv<rv*.37)left.lerp(right,.74)
 if(rv<lv*.37)right.lerp(left,.74)
 const ceiling=clamp((cy-bounds(upper,cx))/r,.24,.97),floor=clamp((bounds(lower,cx)-cy)/r,.27,.98)
 const fit=new T.Vector3(cx,cy,r),limits=new T.Vector2(ceiling,floor)
 return {fit,limits,left,right}
}
function sampleEye(d,im,s){
 const w=im.naturalWidth||im.width,h=im.naturalHeight||im.height
 const pp=d.points.map(p=>[p.x*w,p.y*h]),i=s.iris
 const dx=pp[473][0]-pp[468][0],dy=pp[473][1]-pp[468][1],angle=Math.atan2(dy,dx)
 const cos=Math.cos(angle),sin=Math.sin(angle),dist=(a,b)=>Math.hypot(pp[b][0]-pp[a][0],pp[b][1]-pp[a][1])
 const width=dist(s.upper[0],s.upper[8])
 const R=Math.max(1,clamp(dist(i+1,i+3)*.48,width*.145,width*.275))
 const cX=pp[i][0],cY=pp[i][1]-.073*R
 const crop=document.createElement('canvas'),size=R>43?512:256,scale=size/(8*R)
 crop.width=crop.height=size
 const ctx=crop.getContext('2d',{alpha:false})
 ctx.translate(size*.5,size*.5);ctx.rotate(-angle);ctx.scale(scale,scale)
 ctx.drawImage(im,-cX,-cY)
 const map=new T.CanvasTexture(crop);map.flipY=false;map.colorSpace=T.SRGBColorSpace
 map.anisotropy=2
 const coords=pp.map(([x,y])=>[.5+((x-cX)*cos+(y-cY)*sin)/(8*R),.5+((y-cY)*cos-(x-cX)*sin)/(8*R)])
 const row=arr=>arr.map(i=>coords[i].map(c=>(c-.5)*8))
 return {map,coords,fit:estimateIris(crop,row(s.upper),row(s.lower))}
}

const shade=`
 uniform vec2 etGaze;
 uniform vec3 etFit;
 uniform vec2 etLimits;
 uniform vec3 etLeft, etRight;
 uniform vec3 etIris;
 uniform vec2 etLids;
 varying vec3 etEye;
 vec3 etRead(vec2 p){return texture2D(map,vec2(.5)+p*.125).rgb;}
 vec3 etOrb(vec2 p, vec3 source){
   p=(p-etFit.xy)/etFit.z;
   float travel=length(etGaze);
   float pulse=max(smoothstep(.0,.126,travel),smoothstep(.2,.85,etLids.y));
   // Inverse corneal rotation. Foreshortening happens along the gaze axis.
   vec2 q=p-etGaze;
   q+=.096*etGaze*dot(etGaze,q);
   float r=length(q);
   float origin=length(p);
   float rim=(1.-smoothstep(.0,.17,etEye.y))+.54*smoothstep(.83,1.,etEye.y);
   float shade=1.-.12*(1.-smoothstep(.0,.225,etEye.y))-.052*(1.-smoothstep(.0,.185,1.-etEye.y));
   float tint=1.-smoothstep(.85,1.055,r);
   // Replace the uncovered strip of sclera using a neighbouring sample from
   // this photograph. The edges remain the subject's own tear ducts.
   vec3 white=mix(etLeft,etRight,smoothstep(-1.4,1.4,p.x));
   
   // Shadow from the upper lid and falloff at the canthi keep newly exposed
   // sclera consistent with the photographed, shaded part of each eye.
   float diffuse=.81+.25*smoothstep(.08,.57,etEye.y);
   diffuse*=1.-.47*rim-.13*(1.-etEye.z)-.038*abs(p.y);
   float socket=1.-smoothstep(.89,1.53,origin);
   vec2 sampleAt=vec2((p.x<0.?-1.:1.)*(1.26+.13*p.x),p.y*.255+.056);
   vec2 tile=sampleAt*.125+.5;
   vec3 grain=texture2D(map,tile).rgb-textureLod(map,tile,2.42).rgb;
   white=max(vec3(.002),white*diffuse+clamp(grain,vec3(-.026),vec3(.023))*.51*socket);
 
   float uncover=1.-smoothstep(1.04,1.41,origin);
   vec3 bg=mix(source,white,uncover);
   // Reuse sectors of the same iris if part of it was behind the photographed
   // lid. Angular reflection preserves the circular limbus and pupil.
   float available=(q.y<0.?etLimits.x:etLimits.y)*max(.54,1.-.26*q.x*q.x);
   float a=clamp(available-.035,.19,.93);
   float angle=clamp(q.y/max(.01,r),-1.,1.);
   float extension=smoothstep(a-.16,a,abs(q.y));
   float vertical=sign(angle)*a*.49;
   float horizontal=sqrt(max(.0,1.-vertical*vertical));
   vec3 leftIris=etRead((vec2(-abs(horizontal),vertical)*r)*etFit.z+etFit.xy);
   vec3 rightIris=etRead((vec2(abs(horizontal),vertical)*r)*etFit.z+etFit.xy);
   vec3 inferred=mix(leftIris,rightIris,smoothstep(-.27,.27,q.x));
   vec3 iris=mix(etRead(q*etFit.z+etFit.xy),inferred,extension);
   float limbus=smoothstep(.76,.95,r)*(1.-smoothstep(.95,1.05,r));
   iris*=1.-.18*limbus;
   vec3 color=mix(source,mix(bg,iris,1.-smoothstep(.939,1.05,r)),pulse);
   float colored=tint*smoothstep(.16,.34,r)*(1.-smoothstep(.42,.91,max(max(color.r,color.g),color.b)));
   color*=mix(vec3(1.),etIris,colored);
   float upper=1.-smoothstep(0.,.11,etEye.y);
   float lower=1.-smoothstep(0.,.075,1.-etEye.y);
   float occlusion=clamp(etLids.x*.85+.2+pulse*.56,0.,1.);
   color*=mix(1.,shade,occlusion);
   color*=1.-.17*upper*etLids.x-.22*rim*pulse;
   color+=.022*lower*etEye.z*(1.-etLids.x)*vec3(.95,.85,.78);
   return color;
 }
`
const fragment=`
 vec3 etBase=texture2D(map,vMapUv).rgb;
 if(abs(etEye.x)<.5){
   diffuseColor.rgb*=etOrb((vMapUv-vec2(.5))*8.,etBase);
 }else{
   // The lash line stays attached to the moving margin. The fold between the
   // lashes and the brow unfolds over the eye when it closes.
   float margin=1.-smoothstep(0.,.11,etEye.y);
   float top=step(.5,etEye.x);
   float wide=etEye.z;
   float close=etLids.x*smoothstep(.0,.57,wide);
   float ridge=top*smoothstep(.066,.245,etEye.y)*(1.-smoothstep(.66,1.,etEye.y));
   if(close>.001&&ridge>.001){
      vec2 p=(vMapUv-.5)*8.;
      vec2 lidUV=vec2(.5)+vec2(p.x*.93,-1.48+.124*p.x*p.x-.19*etEye.y)*.125;
      vec3 fold=textureLod(map,lidUV,2.44).rgb;
      vec3 soft=textureLod(map,vMapUv,2.9).rgb;
      vec3 skin=mix(soft,fold,.61);
      etBase=mix(etBase,skin,.96*close*ridge);
   }
   etBase*=1.+.15*close*ridge-.22*close*margin-.11*top*margin;
   diffuseColor.rgb*=etBase;
 }
`
function surface(root,s,map,fit){
 const idx=[],layout=new Float32Array(COUNT*9)
 for(let k=0;k<3;k++){
  for(let j=0;j<=ROWS;j++)for(let i=0;i<=COLS;i++){
   const id=k*COUNT+j*STRIDE+i
   layout[3*id]=[1,-1,0][k];layout[3*id+1]=j/ROWS;layout[3*id+2]=Math.sin(Math.PI*i/COLS)
   if(i<COLS&&j<ROWS){
     if(k<2&&j===ROWS-1){
       // No T-junctions along the existing low-poly face border.
       const edge=id+STRIDE-(i%SUB),right=i%SUB>=SUB/2
       idx.push(id,id+1,edge+(right?SUB:0))
       if(i%SUB===SUB/2)idx.push(id,edge+SUB,edge)
     }else idx.push(id,id+1,id+STRIDE,id+STRIDE,id+1,id+STRIDE+1)
   }
  }
 }
 const geom=new T.BufferGeometry()
 geom.setIndex(idx)
 for(let [attr,n] of [['position',3],['uv',2],['color',3]])geom.setAttribute(attr,new T.BufferAttribute(new Float32Array(COUNT*3*n),n).setUsage(T.DynamicDrawUsage))
 geom.setAttribute('etLayout',new T.BufferAttribute(layout,3))
 const mat=new T.MeshBasicMaterial({map,vertexColors:true,side:T.DoubleSide})
 const gaze=new T.Vector2(),iris=new T.Vector3(1,1,1),lids=new T.Vector2()
 mat.onBeforeCompile=shader=>{
   shader.uniforms.etFit={value:fit.fit};shader.uniforms.etLimits={value:fit.limits}
   shader.uniforms.etLeft={value:fit.left};shader.uniforms.etRight={value:fit.right}
   shader.uniforms.etGaze={value:gaze};shader.uniforms.etIris={value:iris};shader.uniforms.etLids={value:lids}
   shader.vertexShader='attribute vec3 etLayout; varying vec3 etEye;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\netEye=etLayout;')
   shader.fragmentShader=shader.fragmentShader.replace('#include <map_pars_fragment>','#include <map_pars_fragment>\n'+shade).replace('#include <map_fragment>',fragment)
 }
 mat.customProgramCacheKey=()=>'EchoTwin-FittedEye-v1'
 const mesh=new T.Mesh(geom,mat)
 mesh.name='Cornea and eyelids '+s.name;mesh.frustumCulled=false
 root.add(mesh)
 return {geom,gaze,iris,lids}
}
const evalAttr=(attr,a,to)=>{
 const f=attr.array,[i,j,k,l]=a.ids,[u,v,w,x]=a.coef
 for(let n=0;n<3;n++)to[n]=u*f[i*3+n]+v*f[j*3+n]+w*f[k*3+n]+x*f[l*3+n]
}
class FittedEye{
 constructor(root,B,d,im,s){
  this.spec=s
  const {map,coords,fit}=sampleEye(d,im,s)
  Object.assign(this,surface(root,s,map,fit))
  this.cols=[]
  this.span=Math.max(.025,Math.hypot(...B[s.upper[0]].map((v,i)=>v-B[s.upper[8]][i])))
  for(let col=0;col<=COLS;col++){
   const j=Math.min(7,Math.floor(col/SUB)),u=col/SUB-j
   const arcs=[s.upper,s.lower,s.above,s.below].map((row,k)=>{
    const ids=[row[Math.max(0,j-1)],row[j],row[j+1],row[Math.min(8,j+2)]]
    // Curved inner margins, but piecewise linear outer borders that must
    // coincide exactly with the neighboring face triangles.
    const a=u*u,b=a*u
    const coef=k<2?[(2*a-b-u)*.5,(3*b-5*a+2)*.5,(4*a-3*b+u)*.5,(b-a)*.5]:[0,1-u,u,0]
    const sample=q=>ids.reduce((sum,id,n)=>sum+coef[n]*coords[id][q],0)
    return {ids,coef,pos:[0,0,0],rgb:[1,1,1],x:sample(0),y:sample(1)}
   })
   this.cols.push({arcs,d:Math.sin(Math.PI*col/COLS),shift:col/COLS-.5})
  }
 }
 update(p,s,position,color){
  const side=this.spec.name,sign=side==='Left'?1:-1
  const blink=clamp(p['eyeBlink'+side]||0),squeeze=clamp(p['eyeSquint'+side]||0),wide=clamp(p['eyeWide'+side]||0)
  const dir=(a,b)=>(p['eyeLook'+a+side]||0)-(p['eyeLook'+b+side]||0)
  const yaw=Math.abs(p.yaw||0)
  const gx=sign*dir('Out','In'),gy=dir('Down','Up')
  // End the sustained counter-rotation as a head turns to full profile.
  const look=1.-.89*smooth(.75,1.5,yaw)
  const x=.83*Math.tanh(gx*1.62)*look,y=.55*Math.tanh(gy*1.37)
  const tint=((s.eyeColor??100)-100)*.01
  this.gaze.set(x,y);this.lids.set(blink,wide)
  this.iris.set(clamp(1-tint*.89,.26,2),clamp(1+tint*.35,.53,1.41),clamp(1+tint*1.88,.21,2.6))
  const {position:P,uv:U,color:C}=this.geom.attributes
  const E=this.span,upperIds=this.spec.upper,y0=position.getY(upperIds[0]),y1=position.getY(upperIds[8])
  for(let col=0;col<=COLS;col++){
   const {arcs,d,shift}=this.cols[col]
   for(let a of arcs){
    evalAttr(position,a,a.pos)
    if(color)evalAttr(color,a,a.rgb)
   }
   const [A,B]=arcs
   const closeAt=.865+.035*shift
   const top=clamp(lerp((.14*squeeze-.215*wide)+y*.31,closeAt,blink),-.265,.9)
   const bottom=clamp(lerp(1-.23*squeeze+.074*wide+y*.099,closeAt,blink),top,1.115)
   // The eyelids trace the convex globe from the upper and lower rims.
   const bulge=E*.143*d
   const target=lerp(y0,y1,col/COLS)-.086*E*d
   const settle=.76*blink*blink*(target-lerp(A.pos[1],B.pos[1],closeAt))
   const atx=f=>lerp(A.pos[0],B.pos[0],f),aty=f=>lerp(A.pos[1],B.pos[1],f)+settle,atz=f=>lerp(A.pos[2],B.pos[2],f)+bulge*f*(1-f)
   for(let k=0;k<2;k++){
     const a=arcs[k],b=arcs[k+2],f=k?bottom:top
     const X=atx(f),Y=aty(f),Z=atz(f)
     const unfolding=k?.36*(1-bottom):1.66*top
     for(let j=0;j<=ROWS;j++){
       const id=k*COUNT+j*STRIDE+col,t=j/ROWS,q=clamp(t+unfolding*d*t*(1-t)*(1-t))
       P.setXYZ(id,lerp(X,b.pos[0],t),lerp(Y,b.pos[1],t),lerp(Z,b.pos[2],t)+.045*E*d*t*(1-t)*(k?.5:1.))
       U.setXY(id,lerp(a.x,b.x,q),lerp(a.y,b.y,q))
       C.setXYZ(id,lerp(a.rgb[0],b.rgb[0],t),lerp(a.rgb[1],b.rgb[1],t),lerp(a.rgb[2],b.rgb[2],t))
     }
   }
   for(let j=0;j<=ROWS;j++){
     const id=COUNT*2+j*STRIDE+col,v=j/ROWS,f=lerp(top,bottom,v)
     P.setXYZ(id,atx(f),aty(f),atz(f))
     const u=f
     U.setXY(id,lerp(A.x,B.x,u),lerp(A.y,B.y,u))
     C.setXYZ(id,1,1,1)
   }
  }
  P.needsUpdate=U.needsUpdate=C.needsUpdate=true
 }
}
export class Eyes{
 constructor(root,base,detection,image){
  this.surfaces=spec.map(s=>new FittedEye(root,base,detection,image,s))
 }
 // Exporters that restore the unsplit 468-point face can transfer the
 // current blink into each morph target before serializing it.
 bakeLids(attribute){
   for(const eye of this.surfaces){
     const local=eye.geom.attributes.position
     for(let k=0;k<2;k++){
       const ids=k?eye.spec.lower:eye.spec.upper
       for(let j=0;j<ids.length;j++){
          const v=k*COUNT+j*SUB
          attribute.setXYZ(ids[j],local.getX(v),local.getY(v),local.getZ(v))
       }
     }
   }
   return attribute
 }
 update(pose,settings,position,uv,color){
  for(const eye of this.surfaces)eye.update(pose,settings,position,color)
 }
}
