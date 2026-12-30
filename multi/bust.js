import * as T from 'three'
import {geometry,ease,lerp,clamp,textile} from './shell.js'
import {cv} from './bake.js'
const {PI,sin,cos,abs,exp,max}=Math
const bell=(x,w)=>exp(-x*x/(w*w))
// The neck is a set of elliptical sections. Its upper rings track the
// mastoid and jaw, the lower rings terminate inside the shirt neckline.
export function bust(parent,head){
 const {skin,shape,image,d}=head
 const c=cv(768,352),img=c.createImageData(768,352)
 let state=58298,noise=()=>((state=state*16807%2147483647)/2147483647-.5)
 const center=d.points[152],height=center.y-d.points[10].y,aspect=image.height/image.width
 const src=cv(512,512);src.drawImage(image,0,0,512,512)
 const px=src.getImageData(0,0,512,512).data
 // Project only skin-like samples from immediately below the chin.
 // Fall back to the face complexion for cropped photos and covered necks.
 const base=skin.map((v,i)=>v*[.997,1.088,1.074][i])
 for(let j=0;j<352;j++){
  let t=j/351,y=t*.66+.205,f=ease(.44,.80,y),v=512*(center.y+(y-.476)*height)
  for(let i=0;i<768;i++){
   let k=(j*768+i)*4,q=2*PI*(i/767-.5),ff=max(0,cos(q))
   let r=512*(center.x+sin(q)*(.245+.15*f)*height*aspect),a=((v|0)*512+(r|0))*4
   let w=0
   if(r>=0&&r<511&&v>=0&&v<511&&ff>.15){
    const u=r%1,b=v%1
    for(let ch=0;ch<3;ch++){
     img.data[k+ch]=lerp(lerp(px[a+ch],px[a+4+ch],u),lerp(px[a+2048+ch],px[a+2052+ch],u),b)
    }
    const err=abs(img.data[k]-base[0])*.52+abs(img.data[k+1]-base[1])*.3+abs(img.data[k+2]-base[2])*.18
    w=.87*ease(.15,.6,ff)*ease(.432,.597,y)*ease(.857,.747,y)*ease(62,17,err)
   }
   // The paired sternocleidomastoids run from ear to sternum. Keep
   // low-frequency relief continuous even where the source ends.
   const m=abs(q)-(.22+1.28*(1-t)),scm=(.044*bell(m,.142)-.066*bell(m-.23,.157))*sin(PI*t)
   let shade=1+scm-.061*bell(abs(q)-2.31,.3)*bell(t-.53,.59)+.044*bell(abs(q)-2.74,.25)*bell(t-.66,.38)-.08*bell(q,.27)*bell(t-.957,.1)-.052*bell(abs(q)-.85,.38)*bell(t-.87,.07)
   let detail=noise()*7+noise()*4
   for(let l=0;l<3;l++)img.data[k+l]=lerp(base[l],img.data[k+l],w)*shade+detail
   img.data[k+3]=255
  }
 }
 c.putImageData(img,0,0)
 const fabric=cv(640,256),cloth=fabric.createImageData(640,256)
 for(let i=0;i<cloth.data.length;i+=4){
  let j=i/4,x=j%640,y=(j/640)|0,v=noise()*15+2*sin(x*PI*.5+y%2)
  cloth.data[i]=34+v;cloth.data[i+1]=43+v;cloth.data[i+2]=60+v;cloth.data[i+3]=255
 }
 fabric.putImageData(cloth,0,0)
 const meshes=[],arrays=[],n=96
 function tube(profile,name,material,k){
  const vertices=[],uv=[],tri=[],bindings=[]
  for(let j=0;j<profile.length;j++)for(let i=0;i<=n;i++){
   let [rad,dep,Y,Z,frontDrop]=profile[j],q=(i/n-.5)*2*PI,front=max(0,cos(q)),f=front**2
   let x=sin(q)*rad,y=Y-f*frontDrop,z=cos(q)*dep+Z
   if(k===0){
    const t=clamp((-y-.205)/.66)
    const scm=.011*bell(abs(q)-(.22+1.28*(1-t)),.19)*sin(PI*t)
    x=(x+sin(q)*scm)*lerp(clamp(shape.width,.88,1.11),1,ease(.55,.74,-y))
    z+=scm*cos(q)+.009*bell(q,.22)*bell(t-.54,.14)
    uv.push([i/n,1-t])
   }else{
    if(k===1){
     let drape=ease(0,3,j)
     y+=drape*(.008*sin(q*9+j*.23)+.003*cos(q*14-j*.3))
     z+=drape*.011*sin(q*40+cos(j*.5))*front
    }
    uv.push([i/n,1-j/(profile.length-1)])
   }
   vertices.push([x,y,z])
   bindings.push([k===0?ease(-.722,-.23,y):0,ease(-1.36,-.855,y)*ease(-.37,-.701,y),cos(q),sin(q)])
   if(i&&j){let a=j*(n+1)+i;tri.push(a-n-2,a-1,a,a-n-2,a,a-n-1)}
  }
  const geo=geometry({vertices,uv,tri})
  if(k===0)geo.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(vertices.length*3),3))
  const obj=new T.Mesh(geo,material);obj.name=name;parent.add(obj);meshes.push(obj);arrays.push({vertices,bindings})
 }
 const skinM=new T.MeshBasicMaterial({map:textile(c.canvas),vertexColors:true,side:T.DoubleSide})
 const fabricM=new T.MeshStandardMaterial({map:textile(fabric.canvas),roughness:.96,side:T.DoubleSide})
 const collarM=new T.MeshStandardMaterial({map:textile(fabric.canvas),color:0xe7e7ed,roughness:.96,side:T.DoubleSide})
 tube([[.186,.21,-.10,-.45,0],[.261,.26,-.21,-.446,0],[.289,.28,-.28,-.45,0],
   [.283,.277,-.34,-.454,0],[.275,.273,-.39,-.457,0],[.269,.269,-.44,-.462,0],
   [.265,.266,-.49,-.465,.004],[.267,.266,-.534,-.461,.009],[.272,.269,-.566,-.454,.011],
   [.281,.276,-.598,-.448,.014],[.294,.286,-.624,-.441,.021],[.314,.299,-.651,-.433,.032],
   [.342,.316,-.674,-.424,.047],[.371,.34,-.698,-.411,.064],[.392,.355,-.714,-.402,.08],
   [.409,.371,-.731,-.396,.094],[.408,.378,-.746,-.391,.105],[.37,.34,-.786,-.39,.117]],'Neck',skinM,0)
 tube([[.415,.398,-.738,-.388,.107],[.489,.44,-.758,-.39,.117],[.599,.477,-.798,-.396,.122],[.758,.50,-.844,-.385,.116],[.918,.52,-.881,-.367,.112],[1.026,.547,-.94,-.358,.109],[1.104,.557,-1.089,-.349,.09],[1.198,.59,-1.35,-.36,0],[1.218,.604,-1.66,-.371,0],[0,0,-1.662,-.371,0]],'Shirt',fabricM,1)
 tube([[.357,.351,-.756,-.39,.113],[.367,.357,-.716,-.39,.109],[.38,.373,-.705,-.39,.109],[.391,.386,-.706,-.39,.112],[.423,.407,-.72,-.39,.119],[.445,.424,-.735,-.39,.119],[.449,.425,-.744,-.39,.118],[.447,.423,-.762,-.39,.117]],'Collar',collarM,2)
 const v=new T.Vector3(),q=new T.Quaternion(),id=new T.Quaternion()
 const axes=new T.Vector3()
 return {meshes,update(p,s,R){
  let warmth=((s.skin??100)-100)*.01,shirt=((s.shirt??100)-100)*.01
  skinM.color.setRGB(1+.4*warmth,1-.1*warmth,1-.46*warmth)
  fabricM.color.setRGB(1+.9*shirt,1-.07*shirt,1-.8*shirt);collarM.color.copy(fabricM.color).multiplyScalar(.83)
  axes.set(0,0,1).applyQuaternion(R)
  for(let j=0;j<meshes.length;j++){
   let att=meshes[j].geometry.attributes.position,colors=meshes[j].geometry.attributes.color
   const {vertices,bindings}=arrays[j]
   for(let i=0;i<vertices.length;i++){
    let [x,y,z]=vertices[i],[w,weight,co,si]=bindings[i]
    if(j===0){
     if(w>0){
      // Partial rotation without shortening the cross section during turns.
      q.slerpQuaternions(id,R,w)
      v.set(x,y+.16,z+.426).applyQuaternion(q)
      x=v.x;y=v.y-.16;z=v.z-.426
     }
     const beneath=max(0,si*axes.x+co*axes.z)
     const edge=-.323-.14*beneath+.235*axes.y*beneath-.07*(p.jawOpen||0)*beneath
     const shade=1-.55*ease(edge-.205,edge+.024,y)-.23*ease(-.671-.104*max(0,co)**2,-.737-.104*max(0,co)**2,y)
     const lateral=1-.247*si*si-.081*si+.053*co
     colors.setXYZ(i,shade*lateral,shade*lateral,shade*lateral)
    }
    const lift=(p.breath||0)*weight
    att.setXYZ(i,x,y+lift*.012,z+lift*.01)
   }
   att.needsUpdate=true
   if(colors)colors.needsUpdate=true
  }
 }}
}
