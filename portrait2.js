import {Eyes,openEyes} from './eyes.js'
import {Mouth} from './mouth.js'
import {readHead,faceUV} from './multi/bake.js'
import {addSkull,projectedSurface} from './multi/shell.js'
import {bust} from './multi/bust.js'
import * as T from 'three'
import Delaunator from 'delaunator'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
const clamp=(t,l=0,h=1)=>Math.min(h,Math.max(l,t)), sq=x=>x*x
const ease=(a,b,v)=>{v=clamp((v-a)/(b-a));return v*v*(3-2*v)}
const oval=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
const upper=[[78,191,80,81,82,13,312,311,310,415,308],[76,183,42,41,38,12,268,271,272,407,306],[62,184,74,73,72,11,302,303,304,408,292],[61,185,40,39,37,0,267,269,270,409,291]]
const lower=[[78,95,88,178,87,14,317,402,318,324,308],[76,96,89,179,86,15,316,403,319,325,306],[62,77,90,180,85,16,315,404,320,307,292],[61,146,91,181,84,17,314,405,321,375,291]]
const lids=[[[33,246,161,160,159,158,157,173,133],[33,7,163,144,145,153,154,155,133]],[[263,466,388,387,386,385,384,398,362],[263,249,390,373,374,380,381,382,362]]]
const img=async b=>{let i=new Image(),u=URL.createObjectURL(b);try{i.src=u;await i.decode();return i}finally{URL.revokeObjectURL(u)}}
const texture=i=>{let t=new T.Texture(i);t.colorSpace=T.SRGBColorSpace;t.needsUpdate=true;t.anisotropy=4;return t}
export class Portrait{
 constructor(scene){this.scene=scene}
 async load(blob,d,teeth){
 let head=this.head=(d?.head||blob.type==='application/x-echotwin-head')?await readHead(blob,img):null
 if(head)d=head.d
 const I=head?.image||await img(blob)
 if(!d){await Tracker.init();d=Tracker.detect(I)}
 if(!d?.points||d.points.length<478)throw Error("I couldn't find a face. Use a well-lit, front-facing photo with both eyes visible.")
 const p=d.points,aspect=I.width/I.height,H=p[152].y-p[10].y,CX=(p[234].x+p[454].x)/2,CY=(p[152].y+p[10].y)/2
 if(H<.08||Math.abs(d.yaw)>.48)throw Error('Use a closer, front-facing portrait for the first photo.')
 this.d=d;this.blob=blob
 const B=this.base=head?.base||p.slice(0,468).map((v,i)=>[(v.x-CX)*aspect/H,(CY-v.y)/H,-v.z*aspect/H]),a=B[61],b=B[291],mc=this.mc=[(a[0]+b[0])/2,(B[13][1]+B[14][1])/2,B[13][2]],W=this.w=(b[0]-a[0])/2
 const idx=[...Tracker.triangles], outer=oval.map(i=>B[i]), map=[...oval]
 const out=(x,y,z)=>{map.push(B.length);B.push([x,y,z]);outer.push([x,y,z])}
 if(!head){for(let r of [1.17,1.39,1.68,2.15,2.86,3.74,5,7,10]){
  for(let i of oval){let [x,y,z]=B[i];out(x*r,y*r,z*(1-ease(1,2,r))-.42*ease(1,2,r)-.16*(r-1))}
 }
 const tr=Delaunator.from(outer).triangles
 for(let i=0;i<tr.length;i+=3){const t=Array.from(tr.slice(i,i+3)).map(x=>map[x]);if(t.some(j=>j>=468))idx.push(...t.reverse())}
 }
 const g=this.geo=new T.BufferGeometry(), u=this.uv=new Float32Array(B.length*2)
 this.weights=B.map(([x,y,z],i)=>{
  if(head){let [a,b]=faceUV(B[i]);u[2*i]=a;u[2*i+1]=b}else{u[2*i]=CX+x*H/aspect;u[2*i+1]=1-CY+y*H}
  let side=x<0?'Right':'Left',e=B[x<0?159:386],dx=x-mc[0],dy=y-mc[1],ed=y-e[1],dxe=x-e[0]
  const ga=(x,y)=>Math.exp(-x*x-y*y)
  return {side,dx,dy,eye:ga(dxe/.093,(ed+.02)/.041),eyeSize:ga(dxe/.119,(ed+.02)/.07),dxe,ed,cheek:ga((Math.abs(x)-.227)/.142,(y+.084)/.12),sm:ga((Math.abs(dx)-W)/.121,dy/.106),jaw:ease(.018,-.225,dy)*ease(.52,.21,Math.abs(x))*ease(-.69,-.48,y),round:ga(dx/.236,dy/.112),brow:ga(dxe/.145,(ed-.09)/.058),skin:ease(.225,.09,sq(x)+sq(y*.83)),weight:ease(1.1,.59,Math.sqrt(sq(x)+sq(y*.85))),hair:ease(.32,.5,Math.abs(x)+Math.max(0,y-.25)*1.5)*ease(-.96,-.6,y)*ease(.9,.6,Math.abs(x)),shirt:ease(-.78,-1.18,y)}
 })
 for(const [list,sign] of [[upper,1],[lower,-1]])list.forEach((ring,r)=>ring.forEach((i,j)=>Object.assign(this.weights[i],{lip:sign,r,edge:Math.sin(j*Math.PI/10)})))
 for(const pair of lids)pair.forEach((row,k)=>row.forEach((i,j)=>{this.weights[i].lid=(B[pair[1-k][j]][1]-B[i][1])*(k?.235:.765)}))
 this.closedIdx=idx;g.setIndex(openEyes(idx));g.setAttribute('position',new T.Float32BufferAttribute(B.flat(),3));g.setAttribute('uv',new T.Float32BufferAttribute(u,2));g.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(B.length*3).fill(1),3))
 g.computeVertexNormals();this.mat=head?projectedSurface(head.face,{vertexColors:true}):new T.MeshBasicMaterial({map:texture(I),vertexColors:true,side:T.DoubleSide})
 
 // Fade into coarser texture levels outside the photographed area, so the
 // border of the photograph becomes a soft continuation of the background.
 if(!head)this.mat.onBeforeCompile=program=>{
   program.fragmentShader=program.fragmentShader.replace('#include <map_fragment>',[
    'vec2 ext = abs(vMapUv - 0.5) - 0.476;',
    'float extra = max(ext.x, ext.y);',
    'vec4 surface = texture2D(map,vMapUv);',
    'if(extra > 0.0){',
    ' vec2 edge = clamp(vMapUv, vec2(0.02), vec2(0.98));',
    ' vec4 farColor = textureLod(map,edge,clamp(2.0 + 5.0*smoothstep(0.0,0.19,extra),2.0,7.0));',
    ' surface = mix(surface,farColor,smoothstep(0.0,.07,extra));',
    ' surface.rgb *= (1.0 - .33 * smoothstep(.08,.39,extra));',
    '}',
    'diffuseColor *= surface;'
   ].join('\n'))
 }
 this.mesh=new T.Mesh(g,this.mat);this.mesh.name="Portrait";this.mesh.frustumCulled=false
 this.root=new T.Group();this.root.add(this.mesh)
 this.eyes=new Eyes(this.root,B,d,I)
 this.mouth=new Mouth(this.root,B,d,I,await img(teeth))
 this.arch=this.mouth.parts
 if(head){
   this.body=new T.Group()
   this.body.add(this.root)
   this.skull=addSkull(this.root,B,head.shape,head.cap,head.ears,head.skin)
   this.chest=bust(this.body,head)
 }
 this.spectacles=new T.Group()
 const rim=new T.MeshStandardMaterial({color:0x332125,metalness:.43,roughness:.34})
 const [x1,y1,z1]=B[145],[x2,y2,z2]=B[374],delta=x2-x1
 for(let s of [-1,1]){
  let lens=new T.Mesh(new T.TorusGeometry(delta*.432,.005,8,52),rim)
  lens.scale.y=.815;lens.rotation.y=s*.12;lens.position.set(s<0?x1:x2,(s<0?y1:y2)+.023,(s<0?z1:z2)+.111);this.spectacles.add(lens)
 }
 const bridge=new T.Mesh(new T.TorusGeometry(delta*.078,.005,6,18,Math.PI),rim)
 bridge.position.set((x1+x2)/2,(y1+y2)/2+.02,(z1+z2)/2+.125);this.spectacles.add(bridge)
 this.root.add(this.spectacles)
 this.wire=new T.Mesh(g,new T.MeshBasicMaterial({color:0xc1fffe,wireframe:true,transparent:true,opacity:.55,depthTest:false}));this.wire.renderOrder=10;this.wire.frustumCulled=false;this.root.add(this.wire)
 this.scene.add(this.body||this.root);this.update({},0,{})
 return {name:'Portrait',parts:[],expressions:51}
 }
 update(p,t,s){
 this.last=s;const {base:B,mc,w,weights,geo}=this,{position:pos,uv,color}=geo.attributes
 const jaw=clamp((p.jawOpen||0)*(1-.9*(p.mouthClose||0))),round=(p.mouthPucker||0)+.65*(p.mouthFunnel||0),wide=p.mouthStretchLeft||0
 const up=(p.mouthUpperUpLeft||0),lo=(p.mouthLowerDownLeft||0),press=(p.mouthRollLower||0),offset=.017*((p.mouthLeft||0)-(p.mouthRight||0))
 const smiles=[p.mouthSmileRight||0,p.mouthSmileLeft||0],blink=[p.eyeBlinkRight||0,p.eyeBlinkLeft||0]
 const val=(k,d=100)=>((s[k]??d)-d)/100
 const gazeX=0,gazeY=0
 if(this.head){
 const yaw=p.yaw||0,angle=Math.atan2(Math.sin(yaw),Math.cos(yaw)),phys=clamp(angle,-1.10,1.10)*(1-ease(1.18,Math.PI,Math.abs(angle)))
 this.body.rotation.y=yaw-phys
 this.body.position.set(.426*Math.sin(yaw-phys),0,.426*Math.cos(yaw-phys))
 this.root.rotation.set(clamp(p.pitch||0,-.53,.55),phys,clamp(p.roll||0,-.35,.35),'YXZ')
 }else this.root.rotation.set(clamp(p.pitch||0,-.18,.18),clamp(p.yaw||0,-.235,.235),clamp(p.roll||0,-.18,.18),'YXZ')
 
 const rot=this.root.rotation
 this.root.position.set(.123*Math.sin(rot.y),.0035*(p.breath||0)-.112*Math.sin(rot.x),0)
 if(this.head)this.root.position.set(0,.16,.426).applyQuaternion(this.root.quaternion).add(new T.Vector3(0,-.16+.003*(p.breath||0),-.426))
 const inv=new T.Quaternion().copy(this.root.quaternion).invert(),tmp=new T.Vector3()
 
 this.spectacles.visible=!!s.glasses;this.wire.visible=!!s.wire
 const warmth=val('skin'),age=val('age'),hair=val('hair'),shirt=val('shirt'),lipcolor=val('lipColor'),eye=val('eyeColor')
 for(let i=0;i<B.length;i++){
  let [x,y,z]=B[i],a=weights[i],side=a.side,k=side==='Left'?1:0
  let smile=smiles[k],frown=p['mouthFrown'+side]||0,bl=blink[k],sqn=p['eyeSquint'+side]||0,open=p['eyeWide'+side]||0,brow=(p.browInnerUp||0)*ease(.32,.04,Math.abs(x))+(p['browOuterUp'+side]||0)*.83-(p['browDown'+side]||0)*.75
  const mouthWide=wide*.13-round*.26+val('mouthWidth')*.56
  x+=a.round*(a.dx*mouthWide+offset)+Math.sign(a.dx)*a.sm*(smile*.033-frown*.01)+Math.sign(x)*a.cheek*(p.cheekPuff||0)*.019
  z+=a.cheek*(.014*smile+.038*(p.cheekPuff||0))+round*a.round*.042
  y+=a.sm*(smile*.05-frown*.042)+a.cheek*.019*(smile+sqn)+brow*a.brow*.048
  if(a.lip){
   const edge=a.edge**.66,top=a.lip>0,jawY=top?(.023*jaw+.026*up+.010*smile):(-.126*jaw-.022*lo+.023*press)
   y+=edge*jawY+(top?-.006:.006)*a.r/3*wide
   if(a.r===0)y+=a.lip*(.0015+edge*.0008)
   x+=a.dx*mouthWide*(1-a.round)*.95
  }else{
   const j=a.jaw*jaw;y-=.112*j;z-=.038*j
  }
  const lid=0
  y+=lid*clamp(bl+sqn*.38-open*.32,-.35,1)
  x+=a.dxe*a.eyeSize*val('eyes')*.72;y+=(a.ed+.022)*a.eyeSize*val('eyes')*.72
  x+=x*val('width')*.34*a.weight;y+=Math.min(y,0)*val('chin')*.25*a.weight
  y+=age*(-.024*a.cheek-.012*a.brow)+(p.breath||0)*.014*a.shirt
  
  if(!this.head&&a.weight<1){
   tmp.set(x,y,z).sub(this.root.position).applyQuaternion(inv)
   const influence=ease(.33,1,a.weight)*.45+a.weight*.55
   x=tmp.x+(x-tmp.x)*influence;y=tmp.y+(y-tmp.y)*influence;z=tmp.z+(z-tmp.z)*influence
  }
  pos.setXYZ(i,x,y,z)
  uv.setXY(i,this.uv[2*i]-.023*gazeX*a.eye/this.d.width*this.d.height*(this.d.points[152].y-this.d.points[10].y),this.uv[2*i+1]-.014*gazeY*a.eye*(this.d.points[152].y-this.d.points[10].y))
  let skin=warmth*a.skin,L=a.lip?lipcolor:0,sh=shirt*a.shirt,h=hair*a.hair,iris=0,tone=1-.15*age*(a.eyeSize+a.sm)+.07*smile*a.cheek
  color.setXYZ(i,Math.max(.12,tone+skin*.4+h*1.5+L*.55+sh*.9-iris*.52),Math.max(.12,tone-.1*skin+.6*h-.73*L+iris*.23-sh*.07),Math.max(.12,tone-.46*skin-.22*h-.29*L+iris*1.6-sh*.8))
 }
 this.mouth.update(p,s,pos,uv,color);this.eyes.update(p,s,pos,uv,color)
 this.skull?.update(pos,p,s);this.chest?.update(p,s,this.root.quaternion)
 pos.needsUpdate=uv.needsUpdate=color.needsUpdate=true
 }
 async exportGLB(s){
 let group=new T.Group(),m=new T.Mesh(this.geo.clone(),this.mat.clone());m.name="Face";m.geometry.setIndex(this.closedIdx);m.geometry.setAttribute("normal",new T.Float32BufferAttribute(Array(this.base.length).fill([0,0,1]).flat(),3))
 this.update({},0,s);for(const k of ['position','color','uv'])m.geometry.attributes[k].copy(this.geo.attributes[k]);group.add(m)
 let keys=['jawOpen','mouthFunnel','mouthPucker','mouthSmileLeft','mouthSmileRight','mouthFrownLeft','mouthFrownRight','eyeBlinkLeft','eyeBlinkRight','browInnerUp','mouthUpperUpLeft','mouthLowerDownLeft','mouthStretchLeft','cheekPuff','tongueOut','jawLeft','jawRight','mouthLeft','mouthRight','mouthRollLower','mouthStretchRight','mouthUpperUpRight','mouthLowerDownRight','browDownLeft','browDownRight','eyeWideLeft','eyeWideRight']
 const clone=o=>{let a=o.clone();a.geometry=o.geometry.clone();a.material=o.material.clone();return a}
 const skull=this.skull?.parts.map(clone)
 if(skull){group.add(...skull,...this.chest.meshes.map(clone));skull[0].geometry.morphAttributes.position=[]}
 m.geometry.morphAttributes.position=keys.map(key=>{this.update({[key]:1},0,s);let v=this.geo.attributes.position.clone();v.name=key;this.eyes.bakeLids(v);if(skull){let a=this.skull.mesh.geometry.attributes.position.clone();a.name=key;skull[0].geometry.morphAttributes.position.push(a)}return v})
 
 // Limit the projection border to the photo for viewers that fit all vertices.
 let base=m.geometry.attributes.position, U=m.geometry.attributes.uv
 for(let i=468;i<U.count;i++){
   let uu=U.getX(i),vv=U.getY(i),X=base.getX(i),Y=base.getY(i),Z=base.getZ(i)
   let scale=1
   const facex=this.d.points[152].x,facey=1-this.d.points[1].y
   for(let [q,c] of [[uu,facex],[vv,facey]])if(q>1||q<0)scale=Math.min(scale,((q>1?1:0)-c)/(q-c))
   if(scale>=1)continue
   U.setXY(i,facex+(uu-facex)*scale,facey+(vv-facey)*scale)
   for(let v of [base,...m.geometry.morphAttributes.position])v.setXYZ(i,X*scale,Y*scale,Math.max(-.58,Z))
 }
 m.updateMorphTargets();if(skull)skull[0].updateMorphTargets();this.update({},0,s);m.geometry.computeVertexNormals();const arch=this.arch.map(clone);group.add(...arch);this.mouth.bindMorphs(arch,keys,s);if(s.glasses)group.add(this.spectacles.clone())
 const file=await new GLTFExporter().parseAsync(group,{binary:true,maxTextureSize:2048})
 m.material.dispose();m.geometry.dispose();return new Blob([file],{type:'model/gltf-binary'})
 }
 dispose(){if(!this.root)return;this.scene.remove(this.body||this.root);(this.body||this.root).traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()})}
}
