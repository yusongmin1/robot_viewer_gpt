import {build} from 'esbuild'
import {readFileSync, writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
const read = path => readFileSync(path, 'utf8')
const {outputFiles} = await build({
  entryPoints:['src/app.js'], platform:'browser', bundle:true, minify:true, format:'esm',
  write:false, target:'es2022', loader:{'.webp':'dataurl'}, external:['module','fs','url','path'], legalComments:'inline'
})
const licenses = ['three', 'lucide', 'fflate'].map(dep => dep+'\n'+read('node_modules/'+dep+'/LICENSE'))
licenses.push('@mujoco/mujoco — Google DeepMind\n'+read('assets/mujoco-LICENSE.txt'))
const wasm = gzipSync(readFileSync('node_modules/@mujoco/mujoco/mujoco.wasm'),{level:9})
const html = read('src/template.html')
  .replace('/* STYLES */',()=>read('src/app.css'))
  .replace('<!-- LICENSES -->',()=>'<script type="text/plain" id="licenses">'+licenses.join('\n')+'</script>')
  .replace('<!-- BUNDLE -->',()=>`
<script type="application/octet-stream" id="engine">${wasm.toString('base64')}</script>
<script type="application/octet-stream" id="sample">${readFileSync('assets/go2.zip').toString('base64')}</script>
<script type="application/octet-stream" id="terrainAssets">${readFileSync('assets/terrains.zip').toString('base64')}</script>
<script type="module">${outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}</script>`)
writeFileSync('index.html',html)
console.log('RoboView · index.html ('+(Buffer.byteLength(html)/1048576).toFixed(1)+' MiB)')
