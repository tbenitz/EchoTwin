import * as T from 'three'
const {sin,cos, PI,abs,exp,max,min,hypot}=Math
export const rim=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
export const clamp=(x,a=0,b=1)=>max(a,min(b,x))
export function ease(a,b,x){let u=clamp((x-a)/(b-a));return u*u*(3-2*u)}
export function lerp(a,b,u){return a+(b-a)*u}
const vec=(a,b,t)=>a.map((x,i)=>lerp(x,b[i],t))
function cubic(a,b,c,d,u){
 return b.map((x,i)=>x+.5*u*(c[i]-a[i]+u*(2*a[i]-5*x+4*c[i]-d[i]+u*(3*(x-c[i])+d[i]-a[i]))))
}
function spline(A,u){
 let v=clamp(u)*(A.length-1),i=Math.floor(v)
 return cubic(A[max(0,i-1)],A[i],A[min(i+1,A.length-1)],A[min(i+2,A.length-1)],v-i)
}
export const N=108,M=42
export function loft(base,shape){
 let {crown:H,width:W,depth:D}=shape
 const angles=[0,3,6,9,12,15,18]
 // Coronal sections. Starting at the hairline and cheek contour, the
 // sections sweep over the parietal bone and close at the occiput.
 let rows=[
 [[0,.655,.027],[.34,.54,-.103],[.436,.245,-.37],[.408,-.06,-.458],[.325,-.317,-.392],[.172,-.441,-.204],[0,-.482,-.082]],
 [[0,.79,-.105],[.355,.617,-.217],[.47,.29,-.45],[.414,-.04,-.52],[.32,-.296,-.49],[.16,-.411,-.33],[0,-.441,-.228]],
 [[0,.861,-.33],[.36,.674,-.383],[.487,.33,-.542],[.402,-.026,-.61],[.307,-.275,-.598],[.153,-.379,-.46],[0,-.414,-.398]],
 [[0,.855,-.585],[.34,.665,-.649],[.466,.339,-.72],[.388,-.009,-.732],[.281,-.245,-.704],[.144,-.343,-.633],[0,-.378,-.58]],
 [[0,.739,-.826],[.297,.586,-.853],[.366,.335,-.919],[.318,.032,-.884],[.228,-.187,-.817],[.113,-.282,-.777],[0,-.315,-.763]],
 [[0,.54,-.971],[.172,.463,-.974],[.214,.303,-1.009],[.194,.126,-.99],[.142,-.044,-.951],[.069,-.135,-.914],[0,-.16,-.905]],
 angles.map(()=>[0,.218,-1.055])]
 function curve(r,c){
  let u=c/3,i=Math.floor(u),A=r,prev=i?A[i-1]:[-A[1][0],...A[1].slice(1)],next=A[i+1]||[-A[5][0],...A[5].slice(1)],after=A[i+2]||[-A[10-i][0],...A[10-i].slice(1)]
  return cubic(prev,A[i],next,after,u-i)
 }
 const vertices=[],tri=[],uv=[],ties=[]
 for(let j=0;j<=N;j++){
  let n=j*36/N,ki=Math.floor(n),sign=n<=18?1:-1,col=sign>0?n:36-n
  let a=rim[ki%36],b=rim[(ki+1)%36],f=n-ki
  const start=vec(base[a],base[b],f)
  const path=[start,...rows.map((r,l)=>{
   let [x,y,z]=curve(r,col),s=ease(0,2,l+1)
   let p=[x*sign*lerp(1,W,s), y+ease(.1,.86,y)*(H-.863)*s, z*lerp(1,D,s)]
   if(!l){
    let e=ease(0,4,col),mid=ease(12,8,col)*ease(3,6,col)
    p[0]=start[0]*.45+p[0]*.55+sign*mid*.012
    p[1]=lerp(start[1],p[1],.81)
    p[2]=min(p[2],start[2]-.022-.017*e)
   }
   return p
  })]
  for(let k=0;k<=M;k++){
   const t=k/M,p=spline(path,t),hair=ease(.09,.34,p[1])*ease(.01,.28,t)*ease(1,.82,t)
   const shift=.004*hair*(sin(6.28*n/36*17+t*11)+.51*sin(6.28*n/36*37+t*31))
   p[0]+=shift*sin(n*PI/18);p[1]+=shift*cos(n*PI/18)
   // Recess the temporal bone under the pinna to keep concha detail visible.
   let hollow=exp(-((p[1]**2)*67+((p[2]+.488*D)**2)*146))*ease(0,.14,t)
   p[0]-=sign*.036*hollow
   vertices.push(p);uv.push([j/N,1-t]);ties.push([a,b,f,(1-ease(.01,.38,t))])
   if(j&&k){let i=j*(M+1)+k;tri.push(i-M-2,i-1,i,i-M-2,i,i-M-1)}
  }
 }
 return {vertices,uv,tri,ties}
}
export function geometry({vertices,uv,tri}){
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(vertices.flat(),3));g.setAttribute('uv',new T.Float32BufferAttribute(uv.flat(),2));g.setIndex(tri);g.computeVertexNormals()
 return g
}
export function textile(image){
 let tex=new T.Texture(image);tex.colorSpace=T.SRGBColorSpace;tex.needsUpdate=true;tex.anisotropy=4
 return tex
}
// Preserve baked illumination. A small moving diffuse term gives side views
// depth without casting a second hard light over the source photographs.
export function projectedSurface(image,options={}){
 let mat=new T.MeshBasicMaterial({map:textile(image),side:T.DoubleSide,...options})
 mat.onBeforeCompile=shader=>{
   shader.vertexShader='varying vec3 etN;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\netN=normalize(normalMatrix*normal);')
   shader.fragmentShader='varying vec3 etN;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nvec3 n=normalize(etN);float unit=.795+.198*max(0.,n.z)+.11*n.y-.062*n.x;diffuseColor.rgb*=unit;')
 }
 return mat
}
export function addSkull(root,base,shape,atlas,ears,skin){
 let patch=loft(base,shape),geom=geometry(patch),mesh=new T.Mesh(geom,projectedSurface(atlas));mesh.name='Cranium';root.add(mesh)
 let color=new T.Float32BufferAttribute(new Float32Array(patch.vertices.length*3).fill(1),3);geom.setAttribute('color',color);mesh.material.vertexColors=true
 const parts=[mesh]
 const {vertices,tri,ties}=patch
 let earMeshes=[]
 for(let s of [-1,1]){
  let points=[],uv=[],idx=[],shade=[],h=shape.earH||.31
  let profile=[[0,0],[.33,-.005],[.46,.017],[.57,.029],[.67,.014],[.77,.018],[.84,.049],[.915,.052],[.986,.024],[1,-.012],[.89,-.04],[0,-.058]]
  const n=44
  for(let j=0;j<profile.length;j++)for(let i=0;i<=n;i++){
   let a=i*PI*2/n,[r,k]=profile[j],y=r*cos(a),z=r*sin(a)*(1+.16*y)
   let x=.422*shape.width+k*.59-z*.049+y*.019-.006*exp(-((y-.08)**2+z*z)*14)
   points.push([s*x,-.009+y*h*.48,-.485*shape.depth+.086*z-.036*y])
   const dark=.99-.32*exp(-((y-.05)**2+(z-.062)**2)*7.6)-.16*ease(7,10,j)-.24*ease(.09,.67,z)
   shade.push(dark,dark,dark)
   uv.push([.5-s*(z*.38-(x-.429*shape.width)*1.65),.50+y*.464])
   if(i&&j){let p=j*(n+1)+i;idx.push(p-n-2,p-1,p,p-n-2,p,p-n-1)}
  }
  let ear=new T.Mesh(geometry({vertices:points,uv,tri:idx}),projectedSurface(ears[s<0?0:1],{vertexColors:true}));ear.geometry.setAttribute("color",new T.Float32BufferAttribute(shade,3));ear.name=(s<0?'Right':'Left')+' ear';root.add(ear);parts.push(ear);earMeshes.push(ear)
 }
 let wire=new T.Mesh(geom,new T.MeshBasicMaterial({wireframe:true,color:0xbbfff1,transparent:true,opacity:.28}));wire.renderOrder=8;root.add(wire)
 let cached='',factor=null
 function update(P,p,s){
  const a=geom.attributes.position
  let warm=((s.skin??100)-100)/100,hair=((s.hair??100)-100)/100
  let key=[warm,hair,s.width,s.chin].join()
  const width=((s.width??100)-100)*.0034,chin=((s.chin??100)-100)*.0025
  for(let i=0;i<vertices.length;i++){
   const [ia,ib,f,w]=ties[i],v=vertices[i]
   if(!w&&cached===key)continue
   const l=base[ia],r=base[ib]
   const dx=lerp(P.getX(ia)-l[0],P.getX(ib)-r[0],f),dy=lerp(P.getY(ia)-l[1],P.getY(ib)-r[1],f),dz=lerp(P.getZ(ia)-l[2],P.getZ(ib)-r[2],f)
   a.setXYZ(i,v[0]+dx*w+width*v[0]*(1-w),v[1]+dy*w+chin*min(v[1],0)*(1-w),v[2]+dz*w)
   if(cached!==key){let isHair=clamp(ease(.04,.32,v[1])+ease(-.42,-.7,v[2])),h=isHair*hair,g=warm*(1-isHair)
    color.setXYZ(i,max(.14,1+1.45*h+.4*g),max(.14,1+.62*h-.1*g),max(.14,1-.26*h-.46*g))}
  }
  if(cached!==key){cached=key;color.needsUpdate=true;earMeshes.forEach(m=>{m.scale.x=1+width;m.material.color.setRGB(1+warm*.4,1-warm*.1,1-warm*.46)})}
  a.needsUpdate=true;wire.visible=!!s.wire
 }
 return {parts,update,mesh}
}
