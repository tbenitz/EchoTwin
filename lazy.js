// The app loads only the catalog, mesh triangles and sample data at startup.
// A photo scan and a voice operation may be requested in quick succession.
// Serialize the two script sequences because the runtime chunks share a buffer.
function installRuntimes(sources, triangles) {
  let queue = Promise.resolve()
  const requests = new Map()
  function load(key) {
    if (!requests.has(key)) {
      const request = queue.then(async () => {
        const name = key === 'tracker' ? 'Tracker' : 'EchoVoice'
        const before = window[name]
        for (const src of sources[key]) {
          await new Promise((resolve, reject) => {
            const tag = document.createElement('script')
            tag.src = src.endsWith("voice/17.js") ? src + "?v=voice3" : src
            tag.onload = () => { tag.remove(); resolve() }
            tag.onerror = () => {
              tag.remove()
              reject(Error('Cannot open '+src+'. Extract the complete EchoTwin ZIP and keep the runtime folder beside index.html.'))
            }
            document.head.appendChild(tag)
          })
        }
        if (!window[name] || before === window[name]) throw Error('Could not start the '+key+' runtime. Please reopen EchoTwin.')
        return window[name]
      })
      queue = request.catch(() => { requests.delete(key); window.etScript = null })
      requests.set(key, request)
    }
    return requests.get(key)
  }
  // Inference always uses the complete runtime. The lightweight voice bridge
  // has the same profiles, model installer, credits and profile validation.
  const catalog = window.EchoVoice
  for (const key of ['speak','convert','createProfile','streamAssets']) {
    catalog[key] = async (...args) => {
      const options = args[1] || {}
      options.progress?.('Loading voice engine…')
      const full = await load('voice')
      options.signal?.throwIfAborted()
      return full[key](...args)
    }
  }
  const stop = catalog.release
  catalog.release = () => window.EchoVoice === catalog ? stop() : window.EchoVoice.release()
  const tracker = window.Tracker = {triangles, dispose(){}, stopLive(){}}
  for (const key of ['init','segment','live']) {
    tracker[key] = async (...args) => (await load('tracker'))[key](...args)
  }
}
