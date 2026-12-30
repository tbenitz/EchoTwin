// EchoTwin's local glTF and VRM performance adapter. It keeps the original model
// bytes for export, including humanoid mappings, textures and expression metadata.
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import decoders from './decoder.js';

const vec=(...v)=>new T.Vector3(...v), quat=()=>new T.Quaternion();
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,Number(x)||0));
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const at=n=>n.getWorldPosition(vec());
const avg=(a,b)=>a.clone().lerp(b,.5);
const safeName=x=>String(x||'').trim().slice(0,96);
const oneOf=(arr,fn)=>arr.map(fn).find(Boolean);
const colorsafe=c=>typeof c==='string'&&/^#[0-9A-Fa-f]{6}$/.test(c);
function materialsOf(o){return Array.isArray(o.material)?o.material:[o.material]}

async function openGLB(blob,renderer){
 if(!blob||!(blob.size>=24)) throw Error('This file is empty or incomplete.');
 const ab=await blob.arrayBuffer(),dv=new DataView(ab);
 if(dv.getUint32(0,true)!==0x46546c67||dv.getUint32(4,true)!==2||dv.getUint32(16,true)!==0x4e4f534a)
    throw Error('Choose a binary GLB or VRM file with embedded textures.');
 if(dv.getUint32(8,true)!==ab.byteLength||dv.getUint32(12,true)>ab.byteLength-20)
    throw Error('Incomplete GLB. Check that the download finished.');
 const index=JSON.parse(new TextDecoder().decode(new Uint8Array(ab,20,dv.getUint32(12,true))));
 if([...(index.buffers||[]),...(index.images||[])].some(x=>x.uri&&!/^data:/i.test(x.uri)))
    throw Error('This model refers to external files. Embed the textures and buffers in a GLB first.');
 const manager=new T.LoadingManager().setURLModifier(url=>{
   if(/^blob:|^data:/i.test(url))return url;
   if(Object.hasOwn(decoders,url))return decoders[url];
   throw Error('EchoTwin loads only embedded model resources.');
 });
 const gl=new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
 let draco,ktx;
 if(index.extensionsUsed?.includes('KHR_draco_mesh_compression')){
    draco=new DRACOLoader(manager).setWorkerLimit(1);
    gl.setDRACOLoader(draco);
 }
 if(index.extensionsUsed?.includes('KHR_texture_basisu')){
    ktx=new KTX2Loader(manager).setWorkerLimit(1);
    ktx.detectSupport(renderer||{extensions:{has:()=>false}});gl.setKTX2Loader(ktx);
 }
 try{return await gl.parseAsync(ab,'')}finally{draco?.dispose();ktx?.dispose()}
}

function skeleton(root,meta,associations){
 const names={},bones=[],nodes=[];
 root.traverse(o=>{
   const id=associations.get(o)?.nodes;
   if(id!=null) nodes[id]=o;
   if(o.isBone)bones.push(o);
 });
 const vrm=meta.extensions?.VRMC_vrm||meta.extensions?.VRM;
 const table=vrm?.humanoid?.humanBones||{};
 for(const a of Array.isArray(table)?table:Object.entries(table).map(([bone,b])=>({...b,bone}))){
    if(a.bone&&nodes[a.node])names[a.bone]=nodes[a.node];
 }
 for(const [key,suffixes] of Object.entries({
   head:['head','headjoint','head01'],neck:['neck','neck1','neck01'],hips:['hips','pelvis'],
   upperChest:['upperchest','spine2','spine03'],chest:['chest','spine1','spine02'],
   jaw:['jaw','jawbone','jaw01','lowerjaw','mandible'],tongue:['tongue','tongue01','tongue1'],
   headTop:['headtopend','headend','headtop'],
   leftEye:['lefteye','eyeleft','eyel','lefteyeball','lfaceeye','leyeball','leye'],
   rightEye:['righteye','eyeright','eyer','righteyeball','rfaceeye','reyeball','reye'],
   leftShoulder:['leftshoulder','shoulderl','lshoulder','leftclavicle','claviclel'],
   rightShoulder:['rightshoulder','shoulderr','rshoulder','rightclavicle','clavicler'],
   leftUpperArm:['leftarm','leftupperarm','upperarml','lupperarm'],
   rightUpperArm:['rightarm','rightupperarm','upperarmr','rupperarm'],
   leftLowerArm:['leftforearm','leftlowerarm','forearml','lowerarml','llowerarm'],
   rightLowerArm:['rightforearm','rightlowerarm','forearmr','lowerarmr','rlowerarm']
 })){
    if(!names[key])names[key]=oneOf(suffixes,s=>bones.find(b=>norm(b.name).replace(/(bone|joint)$/,'').endsWith(s)));
 }
 return names;
}

function extent(meshes){
 const sum=new T.Box3(),v=vec();
 for(const m of meshes){
   const p=m.geometry?.attributes?.position;
   if(!p)continue;
   const step=Math.max(1,Math.floor(p.count/24000));
   for(let i=0;i<p.count;i+=step){
      v.fromBufferAttribute(p,i);
      if(m.isSkinnedMesh)m.applyBoneTransform(i,v);
      sum.expandByPoint(v.applyMatrix4(m.matrixWorld));
   }
 }
 return sum;
}
function eyeSpan(meshes){
 const eyes=meshes.filter(m=>/^(eye(left|right|l|r)?|((left|right|l|r)eye))(ball)?$/.test(norm(m.name))||
  /^(eye(left|right|l|r)?|((left|right|l|r)eye))(ball)?$/.test(norm(m.parent?.name))||
  /eyeiris|eyewhite|eyeball|iris|eyesclera/i.test(m.material?.name));
 const b=extent(eyes);
 if(!eyes.length||b.isEmpty())return;
 const size=b.getSize(vec());
 if(size.x<=0||size.y>size.x*.65)return;
 return {point:b.getCenter(vec()),span:size.x*.71};
}
function frame(view,meshes,j,legacy){
 view.updateMatrixWorld(true);
 let up=vec(0,1,0);
 if(j.head&&j.hips){
   const axis=at(j.head).sub(at(j.hips)).normalize();
   if(Math.abs(axis.y)<.55||axis.y<0)up=axis;
 }
 let across=vec(legacy?-1:1,0,0),hasSide=false;
 for(const suffix of ['UpperArm','Shoulder','Eye']){
    const a=j['left'+suffix],b=j['right'+suffix];
    if(!a||!b)continue;
    const span=at(a).sub(at(b));
    if(span.lengthSq()<1e-12)continue;
    across=span.normalize();hasSide=true;break;
 }
 let forward=vec().crossVectors(across,up);
 if(forward.lengthSq()<1e-7)forward=vec(0,0,1);else forward.normalize();
 across.crossVectors(up,forward).normalize();
 view.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(across,up,forward)).invert();
 view.updateMatrixWorld(true);
 let box=extent(meshes),size=box.getSize(vec()),center=box.getCenter(vec()),eye=eyeSpan(meshes);
 if(!hasSide&&eye&&eye.point.z<center.z-.035*size.z){
    view.rotateY(Math.PI);view.updateMatrixWorld(true);
    box=extent(meshes);center=box.getCenter(vec());eye=eyeSpan(meshes);
 }
 if(!(size.y>1e-8&&size.x>1e-8&&Number.isFinite(size.y)))throw Error('No visible character mesh found.');
 const full=!!(j.hips&&j.head)||size.y>2.6*size.z&&size.y>1.46*size.x;
 let h=full?size.y*.132:size.y*.88;
 if(j.head&&j.hips){
   const axis=at(j.head).y-at(j.hips).y;
   if(axis>0)h=clamp(axis*.408,h*.93,h*1.32);
 }
 const head=j.head?at(j.head):null;
 const bothEyes=j.leftEye&&j.rightEye&&at(j.leftEye).distanceTo(at(j.rightEye))>size.y*.005;
 const mid=bothEyes?avg(at(j.leftEye),at(j.rightEye)):eye?.point;
 const span=bothEyes?at(j.leftEye).distanceTo(at(j.rightEye)):eye?.span;
 if(span&&mid&&span<size.y*.55){
   const guessed=span/.293;
   h=full?clamp(guessed,h*.87,h*1.25):clamp(guessed,size.y*.115,size.y*1.3);
 }else if(!full){
   const heads=meshes.filter(m=>/^(face|head|headskin|skinhead)$/.test(norm(m.name))||/face.*skin|skin.*head/.test(norm(m.material?.name)));
   if(heads.length){
      const b=extent(heads),s=b.getSize(vec());
      if(s.y>.05*size.y&&s.y<s.x*2.3&&s.y>s.x*.6){h=clamp(s.y,size.y*.1,size.y);center=b.getCenter(vec())}
   }
 }
 const named=meshes.filter(m=>/^(head|face)(skin)?[0-9]*$/.test(norm(m.name))||/^face[0-9]*skin|^headskin/.test(norm(m.material?.name)));
 const namedBox=extent(named),namedSize=namedBox.getSize(vec());
 const measured=!namedBox.isEmpty()&&namedSize.y>size.y*.06&&namedSize.y>namedSize.x*.49&&namedSize.y<namedSize.x*1.97&&(!full||namedSize.y<size.y*.51);
 const faceCenter=namedBox.getCenter(vec());

 if(measured&&namedSize.y>h*1.12)h=namedSize.y;
 if(mid&&full&&mid.y<=box.max.y){
    const upper=box.max.y-mid.y;
    if(upper>h*.558&&upper<h*1.3)h=clamp(upper*1.54,h,h*1.38);
 }
 let c=vec(head?.x??center.x,box.max.y-h*.51,head?.z??center.z);
 if(j.headTop&&head){
   const top=at(j.headTop);
   if(top.y>head.y+.38*h&&top.y<head.y+1.38*h)c.y=top.y-.47*h;
 }
 if(mid&&span&&span<h*.58&&span>h*.1){
   c.x=mid.x;c.y=mid.y-.024*h;c.z=mid.z-.292*h;
 }else if(measured){
   c=faceCenter;h=namedSize.y;
 }else if(head&&full){
   c.y=clamp(c.y,head.y+.11*h,head.y+.43*h);
 }
 view.scale.setScalar(1/h);view.position.copy(c).multiplyScalar(-1/h);view.updateMatrixWorld(true);
}

const AR=('browInnerUp browDownLeft browDownRight browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft jawRight jawOpen mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft mouthSmileRight mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight noseSneerLeft noseSneerRight tongueOut').split(' ');
const known=new Map();
for(const name of AR){
 const n=norm(name);
 known.set(n,name);
 if(/left$|right$/.test(n)){
  known.set(n.replace(/left$/,'l').replace(/right$/,'r'),name);

 }
}
for(const [key,list] of Object.entries({
 jawOpen:'openmouth mouthopen jawdrop open',
 eyeBlinkLeft:'blinkl blinkleft leftblink blinkeyeleft eyesclosedleft winkleft eyeclosel eyecloseleft',
 eyeBlinkRight:'blinkr blinkright rightblink blinkeyeright eyesclosedright winkright eyecloser eyecloseright',
 blink:'blink eyeblink eyesclosed eyeclose eyesclose',
 smile:'smile mouthsmile happy joy grin',
 upset:'frown mouthfrown sorrow sad unhappy',
 angry:'angry anger',surprise:'surprise surprised',relax:'relaxed fun',
 aa:'aa a visemeaa visemea vrcvaa phonemea moutha fclmtha',
 ee:'ee e visemee vrcve phonemee mouthe fclmthe',
 ih:'ih i visemei visemeih vrcvih phonemei mouthi fclmthi',
 oh:'oh o visemeo visemeoh vrcvo phonemeo moutho fclmtho',
 ou:'ou u visemeu visemeou vrcvou phonemeu mouthu fclmthu',
 lipSeal:'visemepp vrcvpp',bite:'visemeff vrcvff',tongue:'visemeth vrcvth',
 sibilant:'visemess vrcvss',round:'visemerr vrcvrr',
 lookUp:'lookup',lookDown:'lookdown',lookLeft:'lookleft',lookRight:'lookright'
})){for(const word of list.split(' '))known.set(word,key)}
function channel(raw){
 let n=norm(raw);if(known.has(n))return known.get(n);
 n=n.replace(/^.*fclmth/,'fclmth').replace(/^.*fcleye/,'eye').replace(/^.*fclall/,'');
 if(known.has(n))return known.get(n);
 for(const [k,name] of known)if(k.length>5&&n.endsWith(k))return name;
}
function expressionMap(meshes,json,assoc){
 const ex=json.extensions?.VRMC_vrm?.expressions,legacy=json.extensions?.VRM?.blendShapeMaster;
 const records=[];
 for(const [name,group] of Object.entries({...ex?.preset,...ex?.custom})){
    const id=channel(name);if(!id)continue;
    for(const bind of group.morphTargetBinds||[])records.push({id,idx:bind.index,node:bind.node,weight:bind.weight??1,binary:group.isBinary});
 }
 for(const g of legacy?.blendShapeGroups||[]){
    const id=channel(g.presetName)||channel(g.name);if(!id)continue;
    for(const b of g.binds||[])records.push({id,idx:b.index,mesh:b.mesh,weight:(b.weight??100)*.01,binary:g.isBinary});
 }
 const slots=[],ids=new Set();
 for(const m of meshes){
    if(!m.morphTargetInfluences)continue;
    const imesh=assoc.get(m)?.meshes;
    let n=m,idx;
    while(n&&idx==null){idx=assoc.get(n)?.nodes;n=n.parent}
    const specific=records.filter(r=>r.node!=null?r.node===idx:r.mesh===imesh);
    for(let i=0;i<m.morphTargetInfluences.length;i++){
       let methods=specific.filter(r=>r.idx===i);
       if(!methods.length){
         const key=Object.keys(m.morphTargetDictionary||{}).find(k=>m.morphTargetDictionary[k]===i);
         const recognized=channel(key);
         if(!recognized||(specific.length&&/fcl/i.test(key)))continue;
         methods=[{id:recognized,weight:1}];
       }
       methods.forEach(r=>ids.add(r.id));
       slots.push({refs:m.morphTargetInfluences,i,base:m.morphTargetInfluences[i],methods});
    }
 }
 return {slots,ids};
}
function weights(p,ids){
 const w=Object.create(null);
 for(const s of AR)w[s]=clamp(p[s]);
 const pair=k=>(w[k+'Left']+w[k+'Right'])*.5;
 const open=w.jawOpen*(1-.89*w.mouthClose),round=Math.max(w.mouthPucker,w.mouthFunnel);
 const stretch=pair('mouthStretch'),smile=pair('mouthSmile'),raised=pair('eyeWide');
 const energy=clamp(open*1.32+round*.44+stretch*.21);
 const vowels=['aa','ee','ih','oh','ou'],fallback=vowels.find(id=>ids.has(id));
 const preferVowels=fallback&&!(ids.has('jawOpen')&&ids.has('mouthFunnel'));
 if(preferVowels){
    w.jawOpen*=.12;
    const o=clamp((round-.07)*1.7),e=clamp(stretch*1.44+smile*.22);
    const oo=clamp(w.mouthPucker*1.6-open*.95),ee=clamp(stretch*1.2-open*.7);
    w.aa=energy*(1-o)*(1-e);
    w.oh=energy*o*(1-oo); w.ou=energy*o*oo;
    w.ee=energy*(1-o)*e*(1-ee);w.ih=energy*(1-o)*e*ee;
    for(const id of vowels)if(!ids.has(id))w[fallback]+=w[id];
    w.lipSeal=pair('mouthPress')+w.mouthClose*.4;
    w.bite=w.mouthRollLower*.65;w.tongue=w.tongueOut*.8;
    w.round=w.mouthFunnel*.14;w.sibilant=stretch*.18*(1-open);
 }
 if(!(ids.has('eyeBlinkLeft')&&ids.has('eyeBlinkRight')))w.blink=pair('eyeBlink');
 if(!ids.has('mouthSmileLeft'))w.smile=smile*.8*(1-.55*energy);
 if(!ids.has('mouthFrownLeft'))w.upset=Math.max(pair('mouthFrown'),w.browInnerUp*.23);
 if(!ids.has('browDownLeft'))w.angry=pair('browDown')*.9;
 if(!ids.has('eyeWideLeft'))w.surprise=Math.max(raised,w.browInnerUp*.35)*(1-.32*open);
 if(!ids.has('eyeSquintLeft'))w.relax=pair('eyeSquint')*.23;
 w.lookUp=pair('eyeLookUp');w.lookDown=pair('eyeLookDown');
 w.lookLeft=(w.eyeLookOutLeft+w.eyeLookInRight)*.5;w.lookRight=(w.eyeLookOutRight+w.eyeLookInLeft)*.5;
 return w;
}

// Use the manufacturer's rig first. The fallback lives in the neutral model's
// head coordinate system so unrigged GLB busts can still follow the performance.
// Find lip and lid anchors on models without a mouth rig. An orthographic
// neutral render projects directly back to the normalized head coordinate frame.
async function fitSurface(view,renderer){
 if(!renderer?.isWebGLRenderer||!globalThis.Tracker?.init)return;
 await globalThis.Tracker.init();
 const side=448,span=1.72;
 const camera=new T.OrthographicCamera(-span/2,span/2,span/2,-span/2,.01,20);
 camera.position.z=4;
 const scene=new T.Scene();
 scene.background=new T.Color(0x727680);
 const light=new T.DirectionalLight(0xfff9f1,2.7);light.position.set(1,1,3);
 scene.add(view,new T.HemisphereLight(0xffffff,0xe8f0ff,2.3),light);
 const target=new T.WebGLRenderTarget(side,side,{colorSpace:T.SRGBColorSpace,depthBuffer:true});
 const before=renderer.getRenderTarget(),auto=renderer.autoClear;
 const pixels=new Uint8Array(side*side*4);
 try{
    renderer.autoClear=true;
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.readRenderTargetPixels(target,0,0,side,side,pixels);
 }finally{
    renderer.setRenderTarget(before);renderer.autoClear=auto;
    target.dispose();view.removeFromParent();
 }
 const canvas=document.createElement('canvas');canvas.width=canvas.height=side;
 const ctx=canvas.getContext('2d'),pic=ctx.createImageData(side,side);
 for(let i=0;i<side;i++)pic.data.set(pixels.subarray((side-1-i)*side*4,(side-i)*side*4),i*side*4);
 ctx.putImageData(pic,0,0);
 const lm=globalThis.Tracker.detect(canvas)?.points;
 canvas.width=canvas.height=1;
 if(!lm)return;
 const center=(a,b)=>new T.Vector2(((lm[a].x+lm[b].x)*.5-.5)*span,(.5-(lm[a].y+lm[b].y)*.5)*span);
 const lip=center(13,14),l=center(362,263),r=center(33,133);
 const width=(lm[291].x-lm[61].x)*span*.5;
 if(!(width>.043&&width<.34&&l.x>r.x+.102&&l.y>lip.y+.056&&Math.abs(lip.x)<.17&&Math.abs(lip.y)<.475))return;
 // Recenter on the strongest horizontal seam close to the inferred lip line.
 const cx=Math.round((lip.x/span+.5)*side),cy=Math.round((.5-lip.y/span)*side);
 const half=Math.round(width*.6*side/span),range=Math.round(Math.min(width*.31,.049)*side/span);
 const row=y=>{
   let sum=0;
   for(let x=cx-half;x<=cx+half;x++){
      const i=(side*clamp(y,0,side-1)+x)*4;
      sum+=pic.data[i]*.30+pic.data[i+1]*.58+pic.data[i+2]*.12;
   }
   return sum/(2*half+1);
 };
 let adjustment=0,peak=2.5;
 for(let dy=-range;dy<=range;dy++){
    const y=cy+dy;
    const score=(row(y-4)+row(y+4))*.5-row(y)-Math.abs(dy)*.34;
    if(score>peak){peak=score;adjustment=dy}
 }
 lip.y-=adjustment*span/side;
 return {lip,width,l,r};
}

// VRM 1 clothing and arm skin are often driven by secondary aim nodes.
function constraintsOf(view,meta,associations){
 const byNode=[],updates=[];
 view.traverse(o=>{const n=associations.get(o)?.nodes;if(n!=null)byNode[n]=o});
 for(let index=0;index<meta.nodes.length;index++){
   const target=byNode[index],rule=meta.nodes[index].extensions?.VRMC_node_constraint?.constraint;
   if(!rule||!target?.parent)continue;
   const bind=rule.aim||rule.rotation||rule.roll;
   const source=byNode[bind?.source];if(!source||!bind)continue;
   const rest=target.quaternion.clone(),invRest=rest.clone().invert(),ref=source.quaternion.clone().invert();
   const mix=clamp(bind.weight??1),goal=quat(),axis=vec(),dir=vec(),from=vec(),to=vec(),q=quat();
   if(rule.aim){
      const xyz=String(bind.aimAxis||'PositiveX');
      axis[xyz.slice(-1).toLowerCase()]=xyz.startsWith('Negative')?-1:1;
      updates.push(()=>{
         source.getWorldPosition(to);target.getWorldPosition(from);
         target.parent.getWorldQuaternion(q).invert();
         dir.copy(to).sub(from).applyQuaternion(q).applyQuaternion(invRest).normalize();
         if(dir.lengthSq()<.5)return;
         goal.setFromUnitVectors(axis,dir).premultiply(rest);
         target.quaternion.copy(rest).slerp(goal,mix);
      });
   }else{
      const roll=String(bind.rollAxis||'X').toLowerCase();
      updates.push(()=>{
         goal.copy(ref).multiply(source.quaternion);
         if(rule.roll){
            const amount=goal[roll];
            goal.set(0,0,0,goal.w);goal[roll]=amount;goal.normalize();
         }
         goal.premultiply(rest);
         target.quaternion.copy(rest).slerp(goal,mix);
      });
   }
 }
 return updates;
}

function proceduralSetup(v,mesh){
 const uniforms=v.uniforms;
 const rest=mesh.matrixWorld.clone();
 if(mesh.isSkinnedMesh&&mesh.skeleton.bones.length) {
    rest.copy(mesh.skeleton.bones[0].matrixWorld).multiply(mesh.skeleton.boneInverses[0]).multiply(mesh.bindMatrix);
 }
 const inverse=rest.clone().invert();
 const materials=materialsOf(mesh).map(src=>{
   const m=src.clone();
   m.customProgramCacheKey=()=> 'etNeutral2';
   m.onBeforeCompile=s=>{
      Object.assign(s.uniforms,uniforms,{etRest:{value:rest},etInverse:{value:inverse}});
      s.vertexShader='uniform mat4 etRest, etInverse; uniform mat3 etSpin; uniform vec4 etSound, etEyes, etFace, etEnable, etLip, etLids; varying vec3 vEtLip;\n'+s.vertexShader;
      s.vertexShader=s.vertexShader.replace('#include <morphtarget_vertex>', `
       #include <morphtarget_vertex>
       vec3 ep0=(etRest * vec4(transformed,1.)).xyz;
       vEtLip=vec3(0.,1.,0.); if(ep0.y > -1.25) {
         vec3 q=ep0;
         float forward=smoothstep(-.04,.185,q.z);
         float jawOpen=etSound.x, lipsRound=etSound.y, stretch=etSound.z;
         float mouthY=q.y+etFace.w;
         float x=(q.x-etLip.x)*.116/etLip.z;
         vEtLip=vec3(x,mouthY,forward*etEnable.x*etLip.w);
         float eyeSide=smoothstep(-.018,.018,q.x);
         vec2 eyeCenter=mix(etLids.zw,etLids.xy,eyeSide);
         float jaw=1.-smoothstep(-.053,.013,mouthY);
         float lowerFace=forward*etEnable.x*(1.-smoothstep(.159,.347,abs(x)))*smoothstep(-.64,-.432,q.y);
         float inside=exp(-34.*x*x-98.*mouthY*mouthY)*lowerFace;
         float corner=exp(-92.*pow(abs(abs(x)-.113),2.)-151.*mouthY*mouthY)*lowerFace;
         float smile=mix(etFace.y,etFace.x,smoothstep(-.034,.034,x));
         q.y -= lowerFace*jawOpen*jaw*.091;
         q.y += inside*jawOpen*(.014-.014*jaw)+.046*corner*smile;
         q.x += inside*x*(.205*stretch-.31*lipsRound)+.16*corner*x*smile+lowerFace*jaw*etSound.w*.042;
         q.z += inside*.043*lipsRound-lowerFace*jaw*jawOpen*.023;
         float blink=mix(etEyes.y,etEyes.x,smoothstep(-.021,.021,x));
         float eyelid=exp(-176.*pow(abs(q.x-eyeCenter.x),2.)-157.*pow(abs(q.y-eyeCenter.y),2.))*forward*etEnable.y;
         q.y += eyelid*blink*(eyeCenter.y-.016-q.y)*1.07;
         float brow=exp(-91.*pow(abs(q.x-eyeCenter.x),2.)-130.*pow(abs(q.y-eyeCenter.y-.10),2.))*forward*etEnable.y;
         q.y += brow*mix(etEyes.w,etEyes.z,smoothstep(-.032,.032,x))*.038;
         vec3 pivot=vec3(.0,-.36,-.04);
         q=mix(q,etSpin*(q-pivot)+pivot,smoothstep(-.92,-.33,ep0.y)*etEnable.z);
         q.y+=etFace.z*smoothstep(-1.22,-.53,q.y);
         transformed=(etInverse * vec4(q,1.)).xyz;
       }`);
      s.fragmentShader='varying vec3 vEtLip; uniform vec4 etSound;\n'+s.fragmentShader;
      s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        if(vEtLip.z>.01&&etSound.x>.035){
           float eo=etSound.x;
           float ex=vEtLip.x/(.095-.021*etSound.y+.014*etSound.z);
           float ey=(vEtLip.y+.007+.011*eo)/(.007+.023*eo);
           float ed=ey*ey+pow(abs(ex),2.8);
           float rim=(1.-smoothstep(.54,1.13,ed))*smoothstep(.04,.285,eo)*vEtLip.z;
           float floorLight=.47+.46*clamp(diffuseColor.g*2.,0.,1.);
           float enamel=smoothstep(.33,.57,ey)*(1.-smoothstep(.68,.96,ey))*(1.-smoothstep(.38,.79,abs(ex)))*smoothstep(.3,.65,eo);
           vec3 cavity=mix(vec3(.011,.0015,.002),vec3(.136,.020,.030),1.-smoothstep(.08,.57,abs(ey+.51)+ex*ex*.6));
           cavity=mix(cavity,vec3(.55,.49,.43)*(.95+.05*cos(27.*ex)),enamel);
           diffuseColor.rgb=mix(diffuseColor.rgb,cavity*floorLight,rim);
        }`);
   };
   return m;
 });
 mesh.material=Array.isArray(mesh.material)?materials:materials[0];
 return materials;
}
function boneDriver(bone){
 const rest=bone.quaternion.clone(), frame=bone.parent.getWorldQuaternion(quat()),inv=frame.clone().invert();
 const delta=quat(),euler=new T.Euler(0,0,0,'YXZ');
 return (x,y,z)=>{
   delta.setFromEuler(euler.set(x,y,z,'YXZ'));
   bone.quaternion.copy(inv).multiply(delta).multiply(frame).multiply(rest).normalize();
 };
}
function removeResources(group){
 if(!group)return;
 const geo=new Set(),tex=new Set(),mat=new Set(),sk=new Set();
 group.removeFromParent();
 group.traverse(o=>{
   if(o.geometry)geo.add(o.geometry);
   if(o.skeleton)sk.add(o.skeleton);
   if(o.material)for(const m of materialsOf(o)){
      mat.add(m);for(const k of Object.keys(m))if(m[k]?.isTexture)tex.add(m[k]);
   }
 });
 for(const s of [geo,mat,tex,sk])for(const x of s){x.dispose();x.image?.close?.()}
}

export class Character{
 constructor(scene,renderer){
   this.scene=scene;this.renderer=renderer;this.serial=0;
 }
 async load(blob){
    const ticket=++this.serial,asset=await openGLB(blob,this.renderer);
    if(ticket!==this.serial){removeResources(asset.scene);throw Error('Model loading cancelled.')}
    const meta=asset.parser.json,assoc=asset.parser.associations,root=asset.scene;
    const vrm=meta.extensions?.VRMC_vrm||meta.extensions?.VRM;
    const meshes=[];
    root.traverse(o=>{
       if(o.isMesh) meshes.push(o);
       if(o.isLight) o.visible=false;
    });
    const view=new T.Group();view.add(root);
    try{
       const j=skeleton(root,meta,assoc);
       // EchoTwin photo exports are already measured in head units. Their
       // peripheral projection vertices should not count as facial bounds.
       const portrait=meshes.some(m=>norm(m.name)==='face'&&m.morphTargetDictionary?.jawOpen!=null)&&
          meshes.some(m=>norm(m.name)==='mouthcavity')&&meshes.some(m=>norm(m.name)==='upperteeth');
       if(portrait)view.updateMatrixWorld(true);else frame(view,meshes,j,!!meta.extensions?.VRM);
       const {slots,ids}=expressionMap(meshes,meta,assoc);
       const speech=['jawOpen','aa','oh','ih','ee','ou'].some(s=>ids.has(s));
       const blink=['blink','eyeBlinkLeft','eyeBlinkRight'].some(s=>ids.has(s));
       const procedural=!speech&&!j.jaw;
       const extra=procedural||!blink||!j.head;
       let fit;
       if(procedural){
          try{fit=await fitSurface(view,this.renderer)}catch{ /* Geometry still supplies a fallback. */ }
          if(ticket!==this.serial)throw Error('Model loading cancelled.');
       }
       const constraints=constraintsOf(view,meta,assoc);
       const uniforms={
          etLids:{value:new T.Vector4(fit?.l.x??.146,fit?.l.y??.021,fit?.r.x??-.146,fit?.r.y??.021)},
          etLip:{value:new T.Vector4(fit?.lip.x??0,fit?.lip.y??-.258,fit?.width??.116,+!!fit)},
          etSpin:{value:new T.Matrix3()},etSound:{value:new T.Vector4()},etEyes:{value:new T.Vector4()},etFace:{value:new T.Vector4()},etEnable:{value:new T.Vector4(+procedural,+!blink,+!j.head,0)}};
       const names=new Map(),colors=Object.create(null),groups=new Map();
       const oldMaterials=new Set();
       for(const m of meshes){
         const original=materialsOf(m);
         const next=extra?proceduralSetup({uniforms},m):original;
         if(extra)original.forEach(mat=>oldMaterials.add(mat));
         for(let i=0;i<next.length;i++){
            const source=original[i],mat=next[i];
            const index=assoc.get(source)?.materials??-1;
            if(!names.has(index)){
               const label=safeName(meta.materials?.[index]?.name)||safeName(source.name)||'Material '+(names.size+1);
               let name=label,num=2;
               while(groups.has(name)||Object.hasOwn(Object.prototype,name))name=label+' '+(num++);
               names.set(index,name);colors[name]='#'+(mat.color?.getHexString()||'ffffff');
               groups.set(name,{index,materials:[],lastColor:null,lastHide:null});
            }
            const name=names.get(index);
            const g=groups.get(name);
            if(!g.materials.some(a=>a.m===mat))g.materials.push({m:mat,base:mat.color?.clone(),visible:mat.visible});
         }
       }
       oldMaterials.forEach(m=>m.dispose());
       const drivers={};
       for(const [name,bone] of Object.entries(j))if(bone?.parent)drivers[name]=boneDriver(bone);
       const arms={};
       for(const side of ['left','right']){
         const shoulder=j[side+'UpperArm'],elbow=j[side+'LowerArm'];
         if(!shoulder||!elbow)continue;
         const diff=at(elbow).sub(at(shoulder)).normalize(),sign=side==='left'?1:-1;
         const angle=Math.atan2(sign*diff.x,-diff.y);
         if(angle>.47&&angle<2.25)arms[side]=sign*(.238-angle);
       }
       const info={
          name:safeName(vrm?.meta?.name||vrm?.meta?.title||blob.name?.replace(/\.(glb|vrm)$/i,'')||root.name)||'3D character',
          expressions:ids.size,parts:[...groups.keys()],colors,isVRM:!!vrm,hasJaw:!!j.jaw||speech,procedural,fitted:!!fit
       };
       removeResources(this.view);
       Object.assign(this,{view,root,blob,groups,ids,slots,drivers,arms,uniforms,info,speech,constraints,portrait,
          rotation:new T.Matrix4(),rotationEuler:new T.Euler(0,0,0,'YXZ')});
       this.scene.add(view);
       this.update({},0);
       return info;
    }catch(e){removeResources(view);throw e}
 }
 style(settings){
   const hidden=settings?.hidden||[],overrides=settings?.colors||{};
   for(const [key,g] of this.groups){
      const c=Object.hasOwn(overrides,key)&&colorsafe(overrides[key])?overrides[key]:null;
      const hide=hidden.includes?.(key)||false;
      if(g.lastHide===hide&&g.lastColor===c)continue;
      g.lastHide=hide;g.lastColor=c;
      for(const {m,base,visible} of g.materials){
         m.visible=visible&&!hide;
         if(m.color&&base){if(c)m.color.set(c);else m.color.copy(base)}
      }
   }
 }
 update(p={},time=0,settings={}){
   if(!this.view)return;
   this.style(settings);
   const w=weights(p,this.ids),d=this.drivers;
   for(const {refs,i,methods,base} of this.slots){
      let v=0;
      for(const r of methods){const level=w[r.id]||0;v+=r.weight*(r.binary?+(level>=.5):level)}
      refs[i]=clamp(base+v);
   }
   const ax=this.portrait ? .18 : .76,ay=this.portrait ? .235 : 1.26,az=this.portrait ? .18 : .79;
   const x=clamp(p.pitch,-ax,ax),y=clamp(p.yaw,-ay,ay),z=clamp(p.roll,-az,az);
   const b=clamp(p.breath??Math.sin(time*1.42),-1,1);
   const chest=d.upperChest||d.chest;
   chest?.(-.013*b,y*.042,z*.027);
   if(d.head){
      const k=d.neck ? .212 : 0;
      d.neck?.(x*k+.005*b,y*k,z*k);
      d.head(x*(1-k),y*(1-k),z*(1-k));
   }
   const gazeX=clamp((w.lookLeft-w.lookRight)*.48+(Number(p.gazeX)||0)*.19,-.44,.44);
   const gazeY=clamp((w.lookDown-w.lookUp)*.4-(Number(p.gazeY)||0)*.17,-.35,.35);
   if(!this.ids.has('eyeLookOutLeft')&&!this.ids.has('lookLeft')){
      d.leftEye?.(gazeY,gazeX,0);d.rightEye?.(gazeY,gazeX,0);
   }
   const o=w.jawOpen*(1-.91*w.mouthClose);
   if(!this.speech)d.jaw?.(o*.345,(w.jawLeft-w.jawRight)*.08,0);
   if(!this.ids.has('tongueOut'))d.tongue?.(w.tongueOut*-.28+o*.08,0,0);
   d.leftShoulder?.(0,.009*b,.017*b);
   d.rightShoulder?.(0,-.009*b,-.016*b);
   if(this.arms.left!=null)d.leftUpperArm?.(0,0,this.arms.left);
   if(this.arms.right!=null)d.rightUpperArm?.(0,0,this.arms.right);
   for(const apply of this.constraints)apply();
   const u=this.uniforms;
   u.etSpin.value.setFromMatrix4(this.rotation.makeRotationFromEuler(this.rotationEuler.set(x,y,z,'YXZ')));
   u.etSound.value.set(o,Math.max(w.mouthPucker,w.mouthFunnel),.5*(w.mouthStretchLeft+w.mouthStretchRight),w.jawLeft-w.jawRight);
   u.etEyes.value.set(w.eyeBlinkLeft,w.eyeBlinkRight,w.browInnerUp+.5*w.browOuterUpLeft-w.browDownLeft,w.browInnerUp+.5*w.browOuterUpRight-w.browDownRight);
   u.etFace.value.set(w.mouthSmileLeft-w.mouthFrownLeft,w.mouthSmileRight-w.mouthFrownRight,chest?0:b*.008,settings?.mouthY!=null?clamp(settings.mouthY,.14,.4):-u.etLip.value.y);
 }
 async exportGLB(settings={}){
    const file=this.blob;
    if(!file)throw Error('Load a 3D character first.');
    const groups=this.groups;
    const header=await file.slice(0,20).arrayBuffer(),dv=new DataView(header);
    const tail=20+dv.getUint32(12,true);
    const doc=JSON.parse(await file.slice(20,tail).text());
    const edits=settings.colors||{},off=settings.hidden||[];
    for(const [key,g] of groups){
       const color=Object.hasOwn(edits,key)&&colorsafe(edits[key])?new T.Color(edits[key]).toArray():null;
       const hide=off.includes?.(key);
       if(!color&&!hide)continue;
       const mats=doc.materials??=[];
       let idx=g.index;
       if(idx===-1){
          idx=mats.push({name:key})-1;
          for(const mesh of doc.meshes||[])for(const p of mesh.primitives)if(p.material==null)p.material=idx;
       }
       const mat=mats[idx],pbr=mat.pbrMetallicRoughness??={};
       const old=pbr.baseColorFactor||[1,1,1,1];
       const updated=[...(color||old.slice(0,3)),hide?0:(old[3]??1)];
       pbr.baseColorFactor=updated;
       if(hide){mat.alphaMode='BLEND';delete mat.alphaCutoff}
       const spec=mat.extensions?.KHR_materials_pbrSpecularGlossiness;
       if(spec)spec.diffuseFactor=updated;
       const oldVrm=doc.extensions?.VRM?.materialProperties?.[idx];
       if(oldVrm){
          (oldVrm.vectorProperties??={})._Color=updated;
          if(hide){
             const p=oldVrm.floatProperties??={};
             Object.assign(p,{_BlendMode:2,_SrcBlend:5,_DstBlend:10,_ZWrite:0,_OutlineWidth:0});
          }
       }
       const toon=mat.extensions?.VRMC_materials_mtoon;
       if(hide&&toon){toon.outlineWidthMode='none';toon.outlineWidthFactor=0}
    }
    const encoded=new TextEncoder().encode(JSON.stringify(doc)),padding=new Uint8Array((4-encoded.length%4)%4).fill(32);
    dv.setUint32(8,file.size-tail+20+encoded.length+padding.length,true);
    dv.setUint32(12,encoded.length+padding.length,true);
    return new Blob([header,encoded,padding,file.slice(tail)],{type:'model/gltf-binary'});
 }
 async exportVRM(settings={}){
    if(!this.info?.isVRM)throw Error('VRM export requires an imported VRM with humanoid metadata.');
    return this.exportGLB(settings);
 }
 dispose(){
   this.serial++;
   removeResources(this.view);
   for(const id of ['view','root','groups','blob','slots','ids','drivers','arms','uniforms','info','constraints'])this[id]=null;
 }
}
