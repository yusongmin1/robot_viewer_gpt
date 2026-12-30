import * as T from 'three'
import init from '@mujoco/mujoco'
import {gunzipSync} from 'fflate'
import {unpack,cleanPath,directory,decode,parseXML,sampleFiles,resolve,missing,bytes,encode} from './files.js'
import {surface,disposeTree,makeJoint} from './materials.js'
import tracks from '../assets/tracks.json'

let runtime
export function engine() {
  return runtime ??= init({wasmBinary:gunzipSync(unpack('engine'))})
}

// Resolve the selected dependency graph before entering MuJoCo. This lets
// another drag replace an in-flight read without sharing mutable FS state.
async function prepare(files,path) {
  const inputs=new Map(), docs=new Map()
  const xml=new XMLSerializer()
  let meshdir='',texturedir=''
  function crawl(file) {
    if (docs.has(file)) return
    const root=parseXML(files.get(file))
    docs.set(file,root)
    for (const compiler of root.querySelectorAll('compiler')) {
      const asset=compiler.getAttribute('assetdir')
      meshdir=compiler.getAttribute('meshdir') ?? asset ?? meshdir
      texturedir=compiler.getAttribute('texturedir') ?? asset ?? texturedir
    }
    for (const el of root.querySelectorAll('include[file],model[file]')) {
      const src=el.getAttribute('file')
      const found=resolve(files,file,src) || resolve(files,path,src)
      if (!found) throw missing(src)
      if (/\.(xml|mjcf|urdf)$/i.test(found)) {
        el.setAttribute('file','/inputs/'+found)
        crawl(found)
      }
    }
  }
  crawl(path)
  for (const [file,root] of docs) {
    // Rebase external assets to absolute locations *inside* the WASM memory FS.
    // No file path in a model is resolved against the host computer.
    for(const el of root.querySelectorAll('mesh,texture,hfield,skin,model')) {
      for(const key of ['file','fileback','filefront','fileup','filedown','fileleft','fileright']) {
        const src=el.getAttribute(key)
        if (!src || src.startsWith('/inputs/')) continue
        const dir=el.tagName==='texture'?texturedir:meshdir
        const relative=(dir?dir+'/':'')+src
        const found=resolve(files,path,relative)||resolve(files,file,relative)||resolve(files,file,src)
        if (!found)throw missing(src)
        if (!inputs.has(found))inputs.set(found,await bytes(files.get(found)))
        el.setAttribute(key,'/inputs/'+found)
      }
    }
    for (const compiler of root.querySelectorAll('compiler')) {
      for (const key of ['assetdir','meshdir','texturedir','strippath']) compiler.removeAttribute(key)
    }
    inputs.set(file,encode(xml.serializeToString(root)))
  }
  return inputs
}

// MuJoCo compiles the complete XML (including defaults, frames and nested includes)
// inside its in-memory filesystem. No source file is written to the user's disk.
function compile(mj,files,path) {
  const fs = mj.FS, folders = new Set(), written = new Set()
  const base = '/inputs/'
  function write(name,bytes) {
    const filename = base+cleanPath(name)
    if (written.has(filename)) return
    let dir = ''
    for (const p of filename.split('/').slice(1,-1)) {
      dir += '/'+p
      if (!folders.has(dir)) { fs.mkdir(dir); folders.add(dir) }
    }
    fs.writeFile(filename,bytes)
    written.add(filename)
  }
  try {
    for (const [k,bytes] of files) write(k,bytes)
    try { return mj.MjModel.from_xml_path(base+path) }
    catch (err) {
      const msg = err.message || String(err)
      if (/Error opening file|not found|could not open|failed to open|no such file/i.test(msg))
        throw missing(msg.match(/['"]([^'"]+)['"]/)?.[1]?.replace(base,'') || '文件')
      throw new Error(msg.replace(/MuJoCo Error: Loading error: (XML )?Error:/,'MuJoCo 解析失败，').slice(0,400))
    }
  } finally {
    for (const file of written) fs.unlink(file)
    for (const dir of [...folders].reverse()) fs.rmdir(dir)
  }
}

function meshGeometry(m,id) {
  const geo = new T.BufferGeometry()
  const start=m.mesh_faceadr[id]*3, end=start+m.mesh_facenum[id]*3
  const faces=m.mesh_face.subarray(start,end)
  const normals=m.mesh_facenormal.subarray(start,end)
  const uvs=m.mesh_facetexcoord.subarray(start,end)
  const vertOffset=m.mesh_vertadr[id]*3,normOffset=m.mesh_normaladr[id]*3,uvOffset=m.mesh_texcoordadr[id]*2
  const count=m.mesh_vertnum[id]
  const hasNormals=m.mesh_normalnum[id]>0 && normals[0]>=0
  if (uvOffset<0 && (!hasNormals || normals.every((n,i)=>n===faces[i]))) {
    geo.setIndex(new T.Uint32BufferAttribute(faces,1))
    geo.setAttribute('position',new T.BufferAttribute(m.mesh_vert.slice(vertOffset,vertOffset+3*count),3))
    if (hasNormals) geo.setAttribute('normal',new T.BufferAttribute(m.mesh_normal.slice(normOffset,normOffset+3*count),3))
  } else {
    // Normal and UV indices in an OBJ need not match its vertex indices.
    function expand(attr,array,offset,indices,components) {
      const out = new Float32Array(indices.length*components)
      for (let i=0;i<indices.length;i++)
        for (let c=0;c<components;c++) out[i*components+c]=array[offset+indices[i]*components+c]
      geo.setAttribute(attr,new T.BufferAttribute(out,components))
    }
    expand('position',m.mesh_vert,vertOffset,faces,3)
    if (hasNormals) expand('normal',m.mesh_normal,normOffset,normals,3)
    if (uvOffset>=0) expand('uv',m.mesh_texcoord,uvOffset,uvs,2)
  }
  if (!hasNormals) geo.computeVertexNormals()
  return geo
}
export function heightField([x,y,z],rows,cols,data) {
  const geo=new T.PlaneGeometry(2*x,2*y,cols-1,rows-1)
  for (let r=0;r<rows;r++) for (let c=0;c<cols;c++)
    geo.attributes.position.setZ((rows-r-1)*cols+c,data[r*cols+c]*z)
  geo.computeVertexNormals()
  return geo
}
function geometry(m,i,cache) {
  const [x,y,z]=m.geom_size.subarray(i*3,i*3+3), id=m.geom_dataid[i]
  switch(m.geom_type[i]) {
    case 1: return heightField(m.hfield_size.subarray(id*4,id*4+3),m.hfield_nrow[id],m.hfield_ncol[id],
      m.hfield_data.subarray(m.hfield_adr[id]))
    case 2: return new T.SphereGeometry(x,40,24)
    case 3: return new T.CapsuleGeometry(x,2*y,12,32).rotateX(Math.PI/2)
    case 4: return new T.SphereGeometry(1,40,24).scale(x,y,z)
    case 5: return new T.CylinderGeometry(x,x,2*y,48).rotateX(Math.PI/2)
    case 6: return new T.BoxGeometry(2*x,2*y,2*z)
    case 7: case 8:
      if (id<0) return null
      if (!cache.has(id)) cache.set(id,meshGeometry(m,id))
      return cache.get(id)
  }
}

function texture(m,mat,cache) {
  if (mat<0) return null
  if (cache.has(mat)) return cache.get(mat)
  const id = Math.max(m.mat_texid[mat*10+1],m.mat_texid[mat*10+8])
  if (id<0 || m.tex_type[id]!==0) return null
  const w=m.tex_width[id],h=m.tex_height[id],n=m.tex_nchannel[id],off=Number(m.tex_adr[id])
  const src=m.tex_data, data=new Uint8Array(w*h*4)
  for(let j=0;j<w*h;j++) {
    const k=off+j*n
    data[j*4]=src[k]; data[j*4+1]=src[k+(n>=3?1:0)]; data[j*4+2]=src[k+(n>=3?2:0)]
    data[j*4+3]=n===4?src[k+3]:255
  }
  const tex=new T.DataTexture(data,w,h)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.repeat.fromArray(m.mat_texrepeat,mat*2)
  tex.colorSpace=T.SRGBColorSpace
  tex.magFilter=T.LinearFilter
  tex.needsUpdate=true
  cache.set(mat,tex)
  return tex
}
function objectName(m,offset) {
  if (offset<0) return ''
  const names=m.names
  return decode(names.subarray(offset,names.indexOf(0,offset)))
}
function loadGeoms(m,group,inspection) {
  const meshCache=new Map(),texCache=new Map(), surfaces=[], visualBodies=new Set()
  const paired=new Set([...m.pair_geom1,...m.pair_geom2])
  for (let i=0;i<m.ngeom;i++)
    if (m.geom_group[i]===2 || (!m.geom_contype[i] && !m.geom_conaffinity[i]))
      visualBodies.add(m.geom_bodyid[i])
  for (let i=0;i<m.ngeom;i++) {
    if (m.geom_type[i]===0) continue // Viewer provides the replaceable ground.
    const mat=m.geom_matid[i], body=m.geom_bodyid[i]
    const raw=m.geom_rgba.slice(i*4,i*4+4)
    const rgba=mat>=0 && raw[0]===.5 && raw[1]===.5 && raw[2]===.5 && raw[3]===1
       ? m.mat_rgba.slice(mat*4,mat*4+4) : raw
    const contacts=!!(m.geom_contype[i] || m.geom_conaffinity[i] || paired.has(i))
    if (!rgba[3] && !contacts) continue
    const collider=visualBodies.has(body) && (m.geom_group[i]===3 ||
       (body!==0 && m.geom_group[i]===0 && (m.geom_contype[i]||m.geom_conaffinity[i]) && mat<0))
    const geo=geometry(m,i,meshCache)
    if (!geo) continue
    const mesh=new T.Mesh(geo,surface(rgba,texture(m,mat,texCache),mat>=0 ? objectName(m,m.name_matadr[mat]) : ''))
    mesh.name=objectName(m,m.name_geomadr[i]) || objectName(m,m.name_bodyadr[body])
    mesh.userData.linkIndex=body-1
    mesh.visible=!!rgba[3] && !collider
    if(contacts)inspection.collisions.push(mesh)
    group.add(mesh)
    surfaces.push([i,mesh])
  }
  if (!surfaces.some(([,mesh])=>mesh.visible)){
    if(!inspection.collisions.length)throw new Error('模型中没有可见的几何体。')
    // For collision-only models use the contact geometry as the default surface.
    for(const mesh of inspection.collisions){
      mesh.visible=true
      mesh.material.opacity=1
      mesh.material.transparent=false
      mesh.material.depthWrite=true
    }
  }
  return surfaces
}
export async function loadMJCF(files,path) {
  const mj=await engine()
  // An unchanged Go2 XML from flip can use the packaged resources on its own.
  const single=files.size===1
  const sample=sampleFiles()
  const source=decode(files.get(path)).trim()
  const match=['go2.xml','scene.xml'].find(k=>source===decode(sample.get(k)).trim())
  if (single && match) {
    for (const [key,bytes] of sample) if (key!==match) files.set(directory(path)+key,bytes)
  }
  const m=compile(mj,await prepare(files,path),path)
  const group=new T.Group()
  let d
  function dispose() {disposeTree(group); d?.delete(); m.delete()}
  try {
    d=new mj.MjData(m)
    const home = Array.from({length:m.nkey},(_,i)=>objectName(m,m.name_keyadr[i])).indexOf('home')
    if (home>=0) mj.mj_resetDataKeyframe(m,d,home)
    const inspection={frames:[],anchors:[],collisions:[],axes:[],masses:[],missing:[]}
    const original=d.qpos.slice(), joints=[], surfaces=loadGeoms(m,group,inspection)
    // Body 0 is MuJoCo's world. Dynamic body, joint and inertial frames use
    // the solved world transforms so keyframes and replay share one path.
    for(let i=1;i<m.nbody;i++){
      const frame=new T.Object3D()
      frame.name=objectName(m,m.name_bodyadr[i])||'body_'+i
      frame.userData.parentIndex=m.body_parentid[i]-1
      group.add(frame)
      inspection.frames.push(frame)
      const mass=m.body_mass[i]
      if(mass>0){
        const inertial=new T.Object3D()
        group.add(inertial)
        inspection.masses.push({linkIndex:i-1,name:frame.name,frame:inertial,mass,moments:m.body_inertia.slice(3*i,3*i+3),i})
      }
    }
    for(let i=0;i<m.njnt;i++) {
      const type=m.jnt_type[i], addr=m.jnt_qposadr[i]
      const name=objectName(m,m.name_jntadr[i]) || 'joint_'+(i+1)
      const linkIndex=m.jnt_bodyid[i]-1,body=inspection.frames[linkIndex]
      body.userData.joint=[body.userData.joint,name].filter(Boolean).join(' · ')
      const frame=type===0?body:new T.Object3D()
      if(type!==0)group.add(frame)
      inspection.anchors.push({linkIndex,name,frame,type:['free','ball','slide','hinge'][type],i})
      if(type<2)continue
      const range=m.jnt_limited[i]?m.jnt_range.slice(i*2,i*2+2):null
      const joint=makeJoint(name,type===3,range,original[addr],v=>{d.qpos[addr]=v})
      inspection.axes.push({linkIndex,joint,frame,axis:new T.Vector3(),angular:type===3,i})
      joints.push(joint)
    }
    const mat=new T.Matrix4()
    function orient(obj,rot,i) {
      const j=i*9
      mat.set(rot[j],rot[j+1],rot[j+2],0,rot[j+3],rot[j+4],rot[j+5],0,rot[j+6],rot[j+7],rot[j+8],0,0,0,0,1)
      obj.quaternion.setFromRotationMatrix(mat)
    }
    function sync() {
      mj.mj_fwdPosition(m,d)
      const pos=d.geom_xpos, rot=d.geom_xmat
      for (const [i,obj] of surfaces) {
        obj.position.fromArray(pos,i*3)
        orient(obj,rot,i)
      }
      const {xpos,xmat,xipos,ximat,xanchor,xaxis}=d
      for(const [index,frame] of inspection.frames.entries()){
        frame.position.fromArray(xpos,(index+1)*3)
        orient(frame,xmat,index+1)
      }
      for(const {i,frame} of inspection.masses){
        frame.position.fromArray(xipos,3*i)
        orient(frame,ximat,i)
      }
      for(const {i,frame,type} of inspection.anchors)
        if(type!=='free')frame.position.fromArray(xanchor,3*i)
      for(const {i,axis} of inspection.axes)axis.fromArray(xaxis,3*i).normalize()
    }
    function reset() {
      d.qpos.set(original)
      joints.forEach(j=>j.set(j.initial))
      sync()
    }
    function pose(track,index) {
      const [x,z,p,ft,fk,rt,rk]=tracks[track].q[index]
      d.qpos.set([x,0,z,Math.cos(p/2),0,Math.sin(p/2),0])
      const angles=[0,ft,fk,0,ft,fk,0,rt,rk,0,rt,rk]
      joints.forEach((j,i)=>j.set(angles[i]))
      sync()
    }
    sync()
    const example=!!match && m.nq===19 && joints.map(j=>j.name).join()===
      ['FL','FR','RL','RR'].flatMap(leg=>['hip','thigh','calf'].map(j=>leg+'_'+j+'_joint')).join()
    return {group,joints,sync,reset,dispose,inspection,pose:example?pose:null,tracks:example?tracks:null,
      name:example?'Unitree Go2':(objectName(m,0)||'MuJoCo'),format:'MJCF',links:m.nbody-1}
  } catch(error) {dispose();throw error}
}
