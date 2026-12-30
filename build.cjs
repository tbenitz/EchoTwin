const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')

process.chdir(__dirname)
const read = file => fs.readFileSync(file, 'utf8')
const binary = file => fs.readFileSync(file).toString('base64')
function dependency(file) {
  const location = require.resolve.paths('three').map(d => path.join(d, file)).find(p => fs.existsSync(p))
  if (!location) throw new Error('Missing '+file+'. Run npm ci before building.')
  return location
}

let html = read('template.html')
const assets = {
  svg: {}, fits: {}, credits: '',
  head: binary('reference/mira.head'),
  preview: binary('reference/mira.wav'),
  previewInfo: JSON.parse(read('reference/demo-phones.json'))
}
for (const font of ['inter', 'manrope']) {
  html = html.replace('{{'+font+'}}', binary(dependency('@fontsource-variable/'+font+'/files/'+font+'-latin-wght-normal.woff2')))
}
const icons = `
scan-face user-round audio-lines mic mic-off video clapperboard library settings-2 settings circle-help
circle-question-mark book-open folder-open pencil save download upload check cloud-check chevron-down
rotate-ccw image-plus camera box plus play pause square x focus maximize minimize minus loader-circle
file-audio file-plus-2 refresh-cw smile eye eye-off sliders-horizontal sliders-vertical headphones monitor
play-circle circle-play message-circle send horizontal-bar-chart gallery-horizontal-end sparkles person-standing
scan heart wand-sparkles scan-line circle-check circle-check-big hard-drive trash-2 file-box folder-plus
computer text-align-start file-text arrow-right copy image volume-2 speech brain-circuit videocamera film
monitor-play radio replace circle-stop badge-check atom move-3d scan-eye package-open folder-up circle-plus
upload-cloud user-round-pen palette check-check file-down archive-restore speech user-round-cog badge-info
audio-waveform cpu waves aperture contrast webcam switch-camera circle-dot icons bolt vault map-pin shrink
grid-2x2 move-horizontal lock-keyhole contact-round puppet theater triangle-alert folder-check
chevron-left chevron-right rotate-3d orbit axis-3d rotate-cw images gallery-horizontal layers layers-3
image-up view circle-arrow-left circle-arrow-right off
`
const iconsDir = dependency('lucide-static/icons')
for (const name of new Set(icons.trim().split(/\s+/))) {
  const icon = {off:'power-off', puppet:'person-standing', icons:'shapes', videocamera:'video', 'horizontal-bar-chart':'chart-bar'}[name] || name
  const file = path.join(iconsDir, icon+'.svg')
  if (!fs.existsSync(file)) continue
  const svg = read(file)
  assets.svg[name] = svg.slice(svg.indexOf('<svg')).replace(/\s+/g, ' ')
}
html = html.replace(/\[([a-z0-9-]+)\](?=[ A-Za-z<])/g, (m,i) => assets.svg[i] || m)
for (const n of ['mira', 'ellis', 'teeth']) {
  assets[n] = binary('reference/'+n+'.png')
  if (n !== 'teeth') assets.fits[n] = JSON.parse(read('reference/'+n+'.json'))
}
for (const name of ['three','delaunator','robust-predicates','@fontsource-variable/inter','@fontsource-variable/manrope','lucide-static','webm-muxer']) {
  assets.credits += name+'\n'+read(dependency(name+'/LICENSE'))+'\n'
}
for (const file of ['tracking/LICENSE','models/LICENSE','models/LICENSE.md']) {
  assets.credits += file+'\n'+read(file)+'\n'
}
const studio = esbuild.buildSync({
  loader:{'.worklet':'text'},
  stdin: {contents: read('main.js')+'\n'+read('boot.js'), resolveDir: __dirname, loader: 'js'},
  write: false, bundle: true, minify: true, format: 'iife', target: 'chrome120'
}).outputFiles[0].text

// Classic scripts can load adjacent files when opened directly in Chrome.
// Package large resources as ordered sections to avoid fetch() restrictions.
const tag = src => '<script src="'+src+'"></script>'
function sections(dir) {
  const files = fs.readdirSync(dir).filter(name => /^\d+\.js$/.test(name)).sort()
  if (!files.length) throw new Error('Missing scripts in '+dir)
  return files.map(file => tag(dir+'/'+file)).join('\n')
}
function split(input, dir, isJSON) {
  fs.mkdirSync(dir, {recursive:true})
  for (const name of fs.readdirSync(dir)) {
    if (/^\d+\.js$/.test(name)) fs.unlinkSync(path.join(dir, name))
  }
  const size = 2000000
  for (let i = 0; i < input.length; i += size) {
    const piece = JSON.stringify(input.slice(i, i + size))
    let source
    if (isJSON) {
      source = 'document.getElementById("assets").append('+piece+');\n'
    } else {
      source = (i ? '' : 'globalThis.etScript = [];\n')+'globalThis.etScript.push('+piece+');\n'
      if (i + size >= input.length) {
        source += '(()=>{const tag=document.createElement("script");tag.textContent=globalThis.etScript.join("");globalThis.etScript=null;document.head.appendChild(tag);tag.remove()})();\n'
      }
    }
    fs.writeFileSync(path.join(dir,String(i/size).padStart(2,'0')+'.js'),source)
  }
  return sections(dir)
}
function runtime(key) {
  const dir = 'runtime/'+key
  const paths = fs.readdirSync(dir).filter(n => /^\d+\.js$/.test(n)).sort().map(n=>dir+'/'+n)
  const text = paths.map(file => {
    const script = read(file)
    const start = script.indexOf('etScript.push(') + 'etScript.push('.length
    return JSON.parse(script.slice(start, script.indexOf(');\n', start)))
  }).join('')
  return {paths, text}
}
const tracker = runtime('tracker'), voice = runtime('voice')
const triangles = tracker.text.match(/const triangles=(\[[0-9,]+\]);/)[1]
let catalog = voice.text
for (const field of ['worker','wasm','kitten','voiceData']) {
  const marker = field+':"H4sI'
  const index = catalog.indexOf(marker)
  if(index < 0) throw Error('Missing voice resource '+field)
  const pos = index+field.length+2
  catalog = catalog.slice(0,pos)+catalog.slice(catalog.indexOf('"',pos))
}
const paths = JSON.stringify({voice:voice.paths,tracker:tracker.paths})
fs.writeFileSync('runtime/catalog.js', catalog+'\n'+read('lazy.js')+'\ninstallRuntimes('+paths+','+triangles+');\n')
const dataTags = split(JSON.stringify(assets), 'runtime/assets', true)
let studioTags
if (Buffer.byteLength(studio) < 2450000) {
  fs.writeFileSync('runtime/studio.js', studio)
  studioTags = tag('runtime/studio.js')
} else {
  if (fs.existsSync('runtime/studio.js')) fs.unlinkSync('runtime/studio.js')
  studioTags = split(studio, 'runtime/studio', false)
}
html = html.replace('{{assets}}</script>', '</script>\n'+dataTags)
  .replace('<script>{{tracker}}</script>', tag('runtime/catalog.js'))
  .replace('<script>{{voice}}</script>', '')
  .replace('<script>{{app}}</script>', studioTags)
if (/{{\w+}}/.test(html)) throw new Error('Unresolved template placeholder')
// Version the changed entry points so Pages can keep the large, unchanged data chunks cached.
fs.writeFileSync('index.html',html.replace(/src="(runtime\/(?:catalog|studio)\.js)"/g,'src="$1?v=voice3"'))
console.log('Built index.html and runtime assets')

if (process.argv.includes('--offline')) {
  fs.mkdirSync('dist', {recursive:true})
  const standalone = html.replace(tag('runtime/catalog.js'),sections('runtime/tracker')+sections('runtime/voice'))
  const offline = standalone.replace(/<script src="(runtime\/[^"]+\.js)"><\/script>/g, (_, file) => {
    const script = read(file).replace(/<\/script/ig, '<\\/script')
    return '<script>'+script+'</script>'
  })
  fs.writeFileSync('dist/EchoTwin.html', offline)
  console.log('Built dist/EchoTwin.html')
}
