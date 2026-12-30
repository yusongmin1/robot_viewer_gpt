import {unzipSync} from 'fflate'

export const basename = path => path.split('/').pop()
export const directory = path => path.slice(0, path.lastIndexOf('/') + 1)
export const decode = data => new TextDecoder().decode(data)
export const encode = data => new TextEncoder().encode(data)
export function unpack(element) {
  const base64 = document.getElementById(element).textContent.trim()
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(base64)
  const str = atob(base64), bytes = new Uint8Array(str.length)
  for (let i=0; i<str.length; i++) bytes[i] = str.charCodeAt(i)
  return bytes
}
export function cleanPath(path) {
  const parts = []
  for (const part of path.replaceAll('\\','/').split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}
export function parseXML(bytes) {
  const source = decode(bytes).replace(/^\uFEFF/,'').trim()
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('XML 格式有误，请检查标签和文件编码。')
  return doc.documentElement
}

const isAsset = /\.(?:urdf|xml|mjcf|obj|stl|dae|mtl|gltf|glb|bin|msh|ply|png|jpe?g|webp|bmp|tga|skn|hfield|raw|vfs|sdf|svg|gif|tex)$/i
const isModel = /\.(?:urdf|xml|mjcf)$/i
const maxSize = 512 * 1024 * 1024
function checkSize(size) {
  if (size > maxSize) throw new Error('单个文件或解压内容超过 512 MB，请直接拖入精简后的模型目录。')
}
let bundled
export function sampleFiles() {
  if (!bundled) bundled = new Map(Object.entries(unzipSync(unpack('sample'))))
  return new Map(bundled)
}

// Keep relative paths from the native drag event, including directories with >100 entries.
async function collect(entry, items) {
  if (entry.isFile) {
    const file = await new Promise((resolve,reject)=>entry.file(resolve,reject))
    items.push([entry.fullPath,file])
  } else if (entry.isDirectory) {
    const reader = entry.createReader()
    while (true) {
      const batch = await new Promise((resolve,reject)=>reader.readEntries(resolve,reject))
      if (!batch.length) break
      for (const child of batch) if (!child.name.startsWith('.') && child.name!=='node_modules') await collect(child,items)
    }
  }
}
async function walkHandle(handle,items,parent='') {
  const path=parent+handle.name
  if(handle.kind==='file') {
    if(isAsset.test(path) || /\.zip$/i.test(path)) items.push([path,await handle.getFile()])
  } else {
    for await (const child of handle.values()) {
      if (!child.name.startsWith('.') && child.name!=='node_modules') await walkHandle(child,items,path+'/')
    }
  }
}

export async function dropped(transfer) {
  // Capture both APIs *before* the first await. Chrome's legacy DirectoryReader
  // may throw EncodingError for a file:// page even with a valid directory.
  const dragged=[...transfer.items].filter(item=>item.kind==='file')
  const entries=dragged.map(item=>item.webkitGetAsEntry?.())
  const pending=dragged.map(item=>item.getAsFileSystemHandle?.().catch(()=>null))
  const loose=selected(transfer.files)
  const handles=await Promise.all(pending)
  if (!handles.some(h=>h?.kind==='directory') && !entries.some(e=>e?.isDirectory)) return loose
  const items=[]
  for(let i=0;i<dragged.length;i++) {
    const entry=entries[i],handle=handles[i],start=items.length
    try {
      if (handle) {await walkHandle(handle,items);continue}
    } catch {items.length=start}
    try {
      if(entry) await collect(entry,items)
      else if(loose[i]) items.push(loose[i])
    } catch {throw new Error('当前浏览器无法读取拖入的目录，请使用“导入模型”中的“选择文件夹”。')}
  }
  return items
}
export const selected = list => [...list].map(f=>[f.webkitRelativePath||f.name,f])

export async function bytes(file) {
  if (file instanceof Uint8Array) return file
  checkSize(file.size)
  return new Uint8Array(await file.arrayBuffer())
}

// Keep large files as File handles. Only XMLs and assets needed by the
// selected model are read into memory for folders containing several robots.
export async function readFiles(items) {
  const files = new Map()
  let size = 0
  const hasModel=items.some(([name])=>isModel.test(name))
  for (const [path,file] of items) {
    if (/\/__MACOSX\/|(^|\/)\./i.test(path)) continue
    if (/\.zip$/i.test(path)) {
      if (hasModel && cleanPath(path).includes('/')) continue
      const prefix=items.length>1 ? cleanPath(path)+'/' : ''
      checkSize(file.size)
      const result = unzipSync(new Uint8Array(await file.arrayBuffer()), {filter(entry) {
        if (!isAsset.test(entry.name) || /(^|\/)(__MACOSX|\.)/.test(entry.name)) return false
        size += entry.originalSize
        checkSize(size)
        return true
      }})
      for (const [name,data] of Object.entries(result)) files.set(prefix+cleanPath(name),data)
    } else if (isAsset.test(path)) {
      files.set(cleanPath(path),isModel.test(path)?await bytes(file):file)
    }
  }
  return files
}

export function candidates(files) {
  const models = [...files.keys()].filter(path=>isModel.test(path))
  if (!models.length) throw new Error('没有找到模型，请选择 URDF 或 MuJoCo XML 文件。')
  if (models.length === 1) return models
  const valid = models.filter(path=>/<(?:robot|mujoco)[\s>]/.test(decode(files.get(path))))
  if (!valid.length) throw new Error('找不到以 <robot> 或 <mujoco> 为根节点的模型。')
  const preferred = x => /^scene\.xml$/i.test(basename(x)) ? 0 : /\.urdf$/i.test(x) ? 1 : 2
  return valid.sort((a,b)=>preferred(a)-preferred(b) || a.localeCompare(b))
}

// Resolve ROS package URIs, archives containing top-level folders, and loose dropped meshes.
export function resolve(files,base,source) {
  let path = source.replace(/^(?:file|package|model):\/\//i,'').replaceAll('\\','/')
  try { path = decodeURIComponent(path) } catch {}
  const name = cleanPath(path)
  for (const key of [cleanPath(directory(base)+path),name]) if (files.has(key)) return key
  const parts = name.toLowerCase().split('/')
  while (parts.length) {
    const suffix = '/'+parts.join('/')
    const matches = [...files.keys()].filter(k=>('/'+k.toLowerCase()).endsWith(suffix))
    if (matches.length === 1) return matches[0]
    parts.shift()
  }
  return null
}
export function missing(path) {
  return new Error('缺少资源 '+path+'。请将模型和网格、贴图所在的完整文件夹或 ZIP 一起拖入。')
}
