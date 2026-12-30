const db=()=>new Promise((resolve,reject)=>{
 const o=indexedDB.open('EchoTwin.Studio.1',1);o.onupgradeneeded=()=>{for(let s of ['twins','voices'])o.result.createObjectStore(s,{keyPath:'id'})};o.onerror=()=>reject(o.error);o.onsuccess=()=>resolve(o.result)
})
export async function store(table,action,key){
 const d=await db()
 try{return await new Promise((resolve,reject)=>{
 const tx=d.transaction(table,action==='get'||action==='getAll'?'readonly':'readwrite'),x=tx.objectStore(table),o=key==null?x[action]():x[action](key)
 tx.oncomplete=()=>resolve(o.result);tx.onabort=()=>reject(tx.error||Error('Could not save on this device. Export a copy instead.'))
 })}finally{d.close()}
}
export function download(blob,name){
 const el=document.createElement('a'),u=URL.createObjectURL(blob);el.href=u;el.download=name;el.click();setTimeout(()=>URL.revokeObjectURL(u),90000)
}
export function choose(accept,multiple=false){return new Promise(r=>{
 let i=document.createElement('input');i.type='file';i.accept=accept;i.multiple=multiple;i.onchange=()=>r(multiple?[...i.files]:i.files[0]);i.oncancel=()=>r();i.click()
})}
export function waveFile(audio){
 const n=audio.length,rate=audio.sampleRate,data=new ArrayBuffer(n*2+44),d=new DataView(data)
 const str=(off,v)=>[...v].forEach((c,i)=>d.setUint8(off+i,c.charCodeAt(0))),n2=(off,v)=>d.setUint16(off,v,true),n4=(off,v)=>d.setUint32(off,v,true)
 str(0,"RIFF");n4(4,n*2+36);str(8,'WAVEfmt ');n4(16,16);n2(20,1);n2(22,1);n4(24,rate);n4(28,rate*2);n2(32,2);n2(34,16);str(36,'data');n4(40,n*2)
 let chan=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i))
 for(let i=0;i<n;i++){let s=0;for(let c of chan)s+=c[i]/chan.length;d.setInt16(44+i*2,Math.max(-1,Math.min(1,s))*32767,true)}
 return new Blob([data],{type:'audio/wav'})
}
export function bundle(record,files){
 const {asset,...data}=record
 let header=new TextEncoder().encode(JSON.stringify({format:'EchoTwin/1',data,media:{name:asset.name||'face',size:asset.size,type:asset.type},graphs:files.map(f=>({name:f.name,size:f.size}))}))
 return new Blob(['ECHOTWN1',new Uint32Array([header.length]),header,asset,...files],{type:'application/octet-stream'})
}
export async function unpack(file,progress){
 const invalid=()=>{throw Error('This .echotwin file is incomplete or unsupported.')}
 if(await file.slice(0,8).text()!=='ECHOTWN1'||file.size<15)invalid()
 let len=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true)
 if(len>12000000)invalid()
 const {format,data,media,graphs}=JSON.parse(await file.slice(12,12+len).text())
 if(format!=='EchoTwin/1'||!Array.isArray(graphs)||graphs.length>9||!data||!data.settings||!media)invalid()
 let pos=12+len
 function part(x){if(!Number.isSafeInteger(x.size)||x.size<=0||pos+x.size>file.size)invalid();let start=pos;pos+=x.size;return new File([file.slice(start,pos)],String(x.name),{type:x.type||''})}
 data.asset=part(media)
 for(let m of graphs){progress('Verifying '+m.name);await EchoVoice.install(part(m))}
 if(pos!==file.size)invalid()
 data.id=crypto.randomUUID();return data
}
// Use private filesystem storage for large embedded GLB and VRM bodies.
// Commit the metadata only once a complete copy is in place.
async function assetFolder(){
 let root=await navigator.storage.getDirectory()
 return root.getDirectoryHandle('EchoTwin-Assets',{create:true})
}
async function unlinkBody(name){
 if(!/^asset-[0-9a-f-]{36}$/.test(name||''))return
 try{await (await assetFolder()).removeEntry(name)}catch{}
}
export async function writeTwin(r){
 let old=await store('twins','get',r.id),fileKey,entry=r
 if(r.asset.size>8*1024*1024&&navigator.storage?.getDirectory){
  fileKey='asset-'+crypto.randomUUID()
  try{
   const handle=await (await assetFolder()).getFileHandle(fileKey,{create:true})
   await r.asset.stream().pipeTo(await handle.createWritable())
   if((await handle.getFile()).size!==r.asset.size)throw Error('Incomplete file')
   entry={...r,asset:null,fileKey,fileName:r.asset.name||'Avatar',fileType:r.asset.type}
  }catch{await unlinkBody(fileKey);fileKey=null}
 }
 try{await store('twins','put',entry)}catch(e){await unlinkBody(fileKey);throw e}
 await unlinkBody(old?.fileKey)
}
export async function openTwin(r){
 if(!r.fileKey)return r
 let src=await (await (await assetFolder()).getFileHandle(r.fileKey)).getFile()
 return {...r,asset:new File([src],r.fileName,{type:r.fileType})}
}
export async function removeTwin(r){
 await store('twins','delete',r.id);await unlinkBody(r.fileKey)
}
