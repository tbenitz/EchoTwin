// EchoTwin • Pose in head space. The upper arch stays fixed, the mandible
// carries the lower teeth and a separate tip deforms along the tongue.
import * as T from 'three'
const hi=[[78,191,80,81,82,13,312,311,310,415,308],[76,183,42,41,38,12,268,271,272,407,306],[62,184,74,73,72,11,302,303,304,408,292],[61,185,40,39,37,0,267,269,270,409,291]]
const lo=[[78,95,88,178,87,14,317,402,318,324,308],[76,96,89,179,86,15,316,403,319,325,306],[62,77,90,180,85,16,315,404,320,307,292],[61,146,91,181,84,17,314,405,321,375,291]]
const rim=[...hi[0],...lo[0].slice(1,10).reverse()]
const cheekBands=[[57,186,92,165,167,164,393,391,322,410,287],[57,43,106,182,83,18,313,406,335,273,287]]
const sat=(x,l=0,h=1)=>Math.min(h,Math.max(l,x))
const smooth=(a,b,x)=>{const k=sat((x-a)/(b-a));return k*k*(3-2*k)}
const mix=(a,b,x)=>a+(b-a)*x
const {sin,cos,abs,pow,PI}=Math
function patch(name,map,nx,ny){
 const g=new T.PlaneGeometry(1,1,nx,ny)
 const m=new T.MeshBasicMaterial({map,side:T.DoubleSide,vertexColors:true})
 const obj=new T.Mesh(g,m)
 obj.name=name;obj.frustumCulled=false
 g.setAttribute('color',new T.Float32BufferAttribute(new Float32Array((1+nx)*(1+ny)*3).fill(1),3))
 g.attributes.position.setUsage(T.DynamicDrawUsage);g.attributes.color.setUsage(T.DynamicDrawUsage)
 return obj
}
function dirty(mesh){
 const a=mesh.geometry.attributes
 a.position.needsUpdate=true;a.color.needsUpdate=true
}
function lineAt(pos,row,x){
 let i=1
 while(i<10 && pos.getX(row[i])<x)i++
 let a=row[i-1],b=row[i],u=sat((x-pos.getX(a))/Math.max(.001,pos.getX(b)-pos.getX(a)))
 return mix(pos.getY(a),pos.getY(b),u)
}
const NS=64,NT=9,NU=24,NV=16
// Incisor, lateral incisor, canine, premolars. Texture locations match the
// included natural enamel reference, lengths are fractions of half-arch.
const cuts=[0,.309,.514,.671,.792,.889,.962,1]
const edges=[.430,.414,.413,.403,.394,.381,.369]
function enamel(q,lower){
 const s=q<0?-1:1,x=abs(q)
 const split=lower?[0,.228,.43,.62,.76,.868,.955,1]:cuts
 let i=0
 while(i<6 && split[i+1]<x)i++
 const u=(x-split[i])/(split[i+1]-split[i]),a=sin(PI*u)
 const imageX=.507+s*.479*mix(cuts[i],cuts[i+1],u)
 return {q,u,a,i,x,imageX,edge:edges[i]-.013*pow(1-a,4)}
}
export class Mouth{
 constructor(root,base,detection,image,teethImage){
  this.base=base
  const mean=(a,b,k)=>(base[a][k]+base[b][k])*.5
  this.cx=mean(13,14,0)
  this.cy=mean(13,14,1)
  this.cz=mean(13,14,2)
  this.slope=sat((base[291][1]-base[61][1])/(base[291][0]-base[61][0]),-.31,.31)
  this.depthSlope=sat((base[291][2]-base[61][2])/(base[291][0]-base[61][0]),-.22,.22)
  this.size=sat((base[291][0]-base[61][0])*.5,.108,.219)
  this.scale=sat(this.size/.162,.78,1.18)
  const tex=new T.Texture(teethImage)
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=2;tex.needsUpdate=true
  this.parts=[
   patch('Upper teeth',tex,NS,NT),
   patch('Mouth cavity',null,rim.length,5),
   patch('Tongue',tex,NU,NV),
   patch('Lower teeth',tex,NS,NT)]
  root.add(...this.parts)
  this.dental=[false,true].map((lower,side)=>{
   let data=[],uv=this.parts[side?3:0].geometry.attributes.uv
   for(let x=0;x<=NS;x++){
    const a=enamel(2*x/NS-1,lower)
    data.push(a)
    for(let y=0;y<=NT;y++){
     const f=lower?y/NT:1-y/NT
     uv.setXY(y*(NS+1)+x,a.imageX,1-mix(a.edge,.244+.038*a.x*a.x,f))
    }
   }
   return data
  })
  const uv=this.parts[2].geometry.attributes.uv
  for(let i=0;i<uv.count;i++){
   let x=2*uv.getX(i)-1,v=uv.getY(i)
   uv.setXY(i,.515+.21*x,.352+.086*v+.025*x*x)
  }
  this.mids=hi[0].map((i,k)=>{
   const j=lo[0][k]
   return [mean(i,j,0),mean(i,j,1),mean(i,j,2)]
  })
  
 }
 update(p={},s={},pos,uv,color){
  const B=this.base,{cx,cy,cz,size,scale}=this
  const param=k=>sat(p[k]||0),val=k=>((s[k]??100)-100)*.01
  const closure=Math.pow(sat(param('mouthClose')/.85),1.45),pressure=Math.max(param('mouthPressLeft'),param('mouthPressRight'),closure)
  const jaw=param('jawOpen')*(1-.42*closure)
  const pucker=param('mouthPucker'),funnel=param('mouthFunnel')
  const round=sat(pucker+.96*funnel),roll=param('mouthRollLower')*(1-closure),upperRoll=param('mouthRollUpper')
  const tip=param('tongueOut')*(1-closure)
  const dx=(param('mouthLeft')-param('mouthRight'))*.029
  const jawX=(param('jawLeft')-param('jawRight'))*.028
  const jawZ=param('jawForward')*.027
  const sx=1+val('width')*.34,sy=1+val('chin')*.25
  const shout=param('mouthShrugUpper')*.014,shrug=param('mouthShrugLower')*.018
  const blend=(k,r)=>mix(param(k+'Right'),param(k+'Left'),r)
  const pivot=.318*jaw,c=cos(pivot),sine=sin(pivot)
  const swingY=-sine*.331+.12*(1-c),swingZ=-.129*sine-.331*(1-c)+jawZ
  const effectiveOpen=smooth(.005,.12,jaw+roll)
  // Each of the four lip rings has a different stiffness. Solve both inner
  // contours around a common seal, then diffuse the motion through the skin.
  for(let j=0;j<=10;j++){
   const side=smooth(1,9,j),q=j*.2-1,sign=Math.sign(q)
   const smile=blend('mouthSmile',side),frown=blend('mouthFrown',side)
   const spread=blend('mouthStretch',side),upper=blend('mouthUpperUp',side),lower=blend('mouthLowerDown',side)
   const pinch=blend('mouthDimple',side)
   const profile=sin(j*PI/10),medial=pow(Math.max(0,profile),.78)
   const narrow=smooth(.84-.22*pucker,.10,abs(q))
   const aperture=mix(medial,narrow,sat(round*1.24))
   const lipSpan=1+val('mouthWidth')*.53+.128*smile-.052*frown+.13*spread
   const center=this.mids[j],pull=(1-medial*.82)*(.052*smile-.037*frown+.010*spread+.011*pinch)
   const opening=aperture*(1-closure)
   const upperLift=(.014*jaw+.028*upper+.012*smile+.004*spread-.016*round+shout-.006*upperRoll)*opening
   const lowerDrop=(swingY*1.05-.026*lower-.016*round-.012*pucker+shrug-.010*tip)*opening
   const rollY=cy-.013+this.slope*(center[0]-cx)
   const seamY=center[1]+scale*(pull-.007*jaw*(1-medial)-.009*round*(1-medial))
   // A rounded vowel closes at the commissures first. Both wet lines
   // approach an elliptical rim, with the low point following the jaw.
   const radius=size*(.735-.235*pucker),ell=Math.pow(Math.max(0,1-Math.pow((center[0]-cx)/radius,2)),.60)
   const strength=smooth(.24,.93,round)*smooth(1,.49,Math.abs(q))
   const roundCenter=cy+this.slope*(center[0]-cx)+scale*(pull-.018-.008*jaw)
   const roundGap=ell*scale*(1-closure)*(.023*funnel+.015*pucker+.108*jaw)
   const upperY=mix(seamY+scale*upperLift,roundCenter+roundGap*.415,strength)
   let lowerY=mix(seamY+scale*lowerDrop,rollY,Math.min(1,roll*1.4)*aperture*(1-closure))
   lowerY=Math.min(upperY,mix(lowerY,roundCenter-roundGap*.585,strength))
   const lock=smooth(.007,.0002,upperY-lowerY)
   for(let r=0;r<=3;r++)for(let half=0;half<2;half++){
    const isTop=half===0,id=(isTop?hi:lo)[r][j]
    if(!isTop&&(j===0||j===10))continue
    const [x,y,z]=B[id],edge=r/3
    const i0=(isTop?hi:lo)[0][j]
    let thickness=y-B[i0][1]
    const naturalGap=sat(B[hi[0][j]][1]-B[lo[0][j]][1],0,.062)
    thickness+=(isTop?.42:-.45)*naturalGap*edge
    const compress=1-.16*spread-.11*smile+.08*round-.18*pressure-(isTop?.16*upperRoll:.13*roll)
    const active=(1-edge*(.22+round*.18)),lift=((isTop?upperY:lowerY)-seamY)*active
    const innerX=lipSpan-round*(.37-edge*.18)
    let X=cx+(x-cx)*innerX+dx+sign*.006*pinch+(!isTop?jawX*medial:0)
    let Y=seamY+thickness*compress+lift
    // Keep the contact edge flush, tuck the bottom lip behind the incisors
    // for F/V, and let the wet line protrude on a rounded vowel.
    let Z=z+scale*((.036*pucker+.028*funnel)*(.52+.48*medial)*(1-.2*edge)-.015*smile*(1-medial*.87)-.009*spread)
    if(isTop)Z-=upperRoll*medial*(.018-.012*edge)
    else Z+=medial*(swingZ*(.67+.32*edge)-roll*(.025-.014*edge))
    if(!r){
     Z+=center[2]-B[i0][2]
     // A closed pair must coincide in depth too, or the profile view
     // leaks through the teeth, especially during jaw translation.
     let meetingZ=center[2]+scale*((.036*pucker+.028*funnel)*(.52+.48*medial)-.015*smile*(1-medial*.87)-.009*spread)
     X=mix(X,cx+(center[0]-cx)*innerX+dx+sign*.006*pinch+jawX*.5*medial,lock)
     Z=mix(Z,meetingZ+medial*(swingZ*.335-.0125*roll-.009*upperRoll),lock)
     const t=(isTop?1:-1)*.00035*effectiveOpen*opening*(1-lock)
     Y+=t
    }
    if(r===2)Z+=.005*medial
    if(!isTop&&r===1)Z+=.004*medial
    if(j===0||j===10){Y=y+scale*(pull-.007*jaw);Z=z+.02*round-.014*smile-.007*pinch}
    pos.setXYZ(id,X*sx,Y*sy,Z)
    if(color){
     const shade=1-(1-edge)*(.14+.13*effectiveOpen)+.044*medial*(r===2?1:0)
     color.setXYZ(id,color.getX(id)*shade,color.getY(id)*shade,color.getZ(id)*shade)
    }
    if(r===3 && j!==0&&j!==10){
     const n=cheekBands[half][j]
     // Blend to the next perioral ring to keep the skin taut on a wide A.
     let zy=pos.getY(n),zz=pos.getZ(n),v=medial*(isTop?.32:.7)
     const targetY=(Y-y+B[n][1])*sy,targetZ=Z-z+B[n][2]
     zy=mix(zy,targetY,v);zz=mix(zz,targetZ,v*.69)
     if(isTop)zy=Math.max(zy,Y*sy+.012*medial)
     else zy=Math.min(zy,Y*sy-.013*medial)
     pos.setXYZ(n,pos.getX(n),zy,zz)
    }
   }
  }
  this.interior({sx,sy,jaw,swingY,swingZ,jawX,tip,round,roll,brightness:val('teeth')},pos)
 }
 interior(a,pos){
  const {cx,cy,cz,size,scale}=this,{sx,sy,jaw,swingY,swingZ,jawX,tip,round,roll,brightness}=a
  const w=size*.96
  const depth=cz-.039*scale
  const gap=sat((pos.getY(13)-pos.getY(14))/sy,0,.21)
  const incisor=cy-.012*scale
  // The mouth surrounds the opening, including the insides of both lips.
  const lining=this.parts[1].geometry.attributes
  for(let j=0;j<=rim.length;j++){
   const k=rim[j%rim.length]
   const x=pos.getX(k)/sx,y=pos.getY(k)/sy,z=pos.getZ(k)
   let q=j*PI/10,xx=-cos(q)*1.18*w
   for(let r=0;r<=5;r++){
    const n=r*(rim.length+1)+j
    let u=[0,.11,.34,.91,1,1][r],fade=[1,.93,.62,.33,.12,0][r]
    const radius=r===5?0:r===4?.85:1
    let X=mix(x,cx+xx*radius,u),Y=mix(y,cy+(.086+gap*.4)*sin(q)*radius-gap*.4,u)
    let Z=z
    if(r===1)Z-=.014
    if(r===2)Z-=.046
    if(r===3)Z=depth-.118-.08*pow(cos(q),2)
    if(r>3)Z=depth-.205
    lining.position.setXYZ(n,X*sx,Y*sy,Z)
    const warm=r===0?.091:.055
    lining.color.setXYZ(n,warm*fade+.009,.009*fade+.0013,.009*fade+.0027)
   }
  }
  dirty(this.parts[1])
  for(let k=0;k<2;k++){
   const lower=k===1,o=this.parts[lower?3:0],{position,color}=o.geometry.attributes
   const w0=w*(lower?.915:1)
   const value=sat(.51+.21*sat(gap/.084)+brightness*.86,.14,1.42)
   for(let i=0;i<=NS;i++){
    const d=this.dental[k][i]
    const X=d.q*w0+(lower?jawX:0)
    const elev=.014*d.q*d.q+.004*Math.min(d.i,2)*.55+.002*pow(1-d.a,3)
    const lowTip=incisor-.005+scale*swingY*(.82+round*.51)-.011*round
    const edge=(lower?lowTip:incisor)+(lower?-.34:1)*elev+this.slope*X
    const Z=depth-.092*pow(d.x,2.19)*scale+this.depthSlope*X+(lower?-.014+swingZ*.73:0)+.0025*d.a
    const top=lineAt(pos,hi[0],(cx+X)*sx)/sy
    const bottom=lineAt(pos,lo[0],(cx+X)*sx)/sy
    for(let r=0;r<=NT;r++){
     const n=r*(NS+1)+i,t=lower?r/NT:1-r/NT
     const y=edge+(lower?-.052:.063)*scale*t
     const z=Z+.0025*sin(t*PI)-.009*pow(t,3)
     position.setXYZ(n,(cx+X)*sx,y*sy,z)
     const open=sat((top-bottom)*24,.18,1)
     const shade=(.49+.51*smooth(-.004,.023,top-y))*(.73+.27*smooth(-.004,.019,y-bottom))
     const intensity=value*shade*(.62+.38*open)*(1-.63*d.x*d.x)*(lower?.53:1)*(1-.31*round)
     color.setXYZ(n,intensity,intensity*(1.025-.045*lower),intensity*1.085)
    }
   }
   dirty(o)
  }
  const {position,color}=this.parts[2].geometry.attributes
  const baseY=cy-.029*scale+swingY*.48-.017*round,high=incisor-.0005+swingY*.052
  const frontY=mix(baseY,high,smooth(.15,.91,tip))
  const frontZ=depth-.016+swingZ*.66+tip*.046-.018*round
  for(let r=0;r<=NV;r++)for(let i=0;i<=NU;i++){
   const n=r*(NU+1)+i,x=i*2/NU-1,x2=x*x,v=r/NV
   const X=x*w*(.59+.21*sin(v*PI)-.23*tip*(1-v))
   const Y=mix(frontY,cy-.056+.45*swingY,v)+.019*sin(v*PI)-.019*x2-.008*Math.pow(1-v,12)-.003*Math.exp(-x2*28)*sin(v*PI)
   const Z=frontZ-.117*v-.029*x2+.003*sin(v*PI)
   position.setXYZ(n,(cx+X+jawX*.56)*sx,(Y+this.slope*X)*sy,Z+this.depthSlope*X)
   const light=sat((.52+.51*tip+.14*jaw)*(1-.54*x2)*(.92-.8*v)*(.67+.33*smooth(0,.14,v)),.03,.76)
   color.setXYZ(n,light,light*.98,light*1.1)
  }
  dirty(this.parts[2])
 }
 // Called on independent mesh clones. Resetting the internal surfaces after
 // sampling keeps live playback separate from the exported shape library.
 bindMorphs(copies,keys,s){
  const rest=new T.Float32BufferAttribute(this.base.flat(),3)
  const attr=()=>rest.clone()
  for(let i=0;i<copies.length;i++){
   let dst=copies[i]
   if(!dst?.geometry||!this.parts[i])continue
   if(dst.geometry===this.parts[i].geometry)dst.geometry=dst.geometry.clone()
   dst.geometry.morphAttributes.position=[]
  }
  for(const k of keys){
   this.update({[k]:1},s,attr())
   copies.forEach((o,i)=>{
    if(!o||!this.parts[i])return
    let a=this.parts[i].geometry.attributes.position.clone()
    a.name=k;o.geometry.morphAttributes.position.push(a)
   })
  }
  for(const o of copies)o?.updateMorphTargets()
  this.update({},s,attr())
 }
}
// A symmetric, compact temporal filter is independent of draw frequency. It
// gives identical poses at a seek point in the preview and an offline export.
// Keep closure distinct from jaw position: a lip seal may precede the jaw.
export function smoothSpeech(sample){
 const kernel=[.024,.068,.121,.18,.214,.18,.121,.068,.024]
 const at=time=>{
  const out=sample(time)
  if(time<=0)return out
  const result={}
  let shut=0
  for(let i=0;i<9;i++){
   const s=i===4?out:sample(time+(i-4)*.0135)
   for(const key in s)result[key]=(result[key]||0)+s[key]*kernel[i]
   if(i>=3&&i<=5)shut=Math.max(shut,(s.mouthClose||0)*(1-.3*Math.abs(i-4)))
  }
  result.mouthClose=sat(.93*result.mouthClose+.20*shut)
  // Avoid diluting the short labiodental or interdental contacts.
  result.mouthRollLower=mix(result.mouthRollLower||0,out.mouthRollLower||0,.44)
  result.tongueOut=mix(result.tongueOut||0,out.tongueOut||0,.49)
  result.energy=out.energy
  return result
 }
 at.offset=sample.offset
 return at
}
