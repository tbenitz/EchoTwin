async function boot(){
 $('line').value=startLine;nav();dirty();syncAudio()
 await task('Preparing interactive portrait…',async()=>{
 await loadFace(blob('head','application/x-echotwin-head'),'portrait',null,S)
 try{custom=await store('voices','getAll')}catch{};resumeVoice();panel()
 if(A.preview&&S.voice==='Bella'){let demo=await new OfflineAudioContext(1,1,24000).decodeAudioData(await blob('preview','audio/wav').arrayBuffer());demo.phonemes=A.previewInfo;setAudio(demo)}
 $('status').innerHTML=I('hard-drive')+'On device'
 },false)
 frame(performance.now())
}
boot()
