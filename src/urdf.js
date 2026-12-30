import * as T from 'three'
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js'
import {MTLLoader} from 'three/addons/loaders/MTLLoader.js'
import {STLLoader} from 'three/addons/loaders/STLLoader.js'
import {PLYLoader} from 'three/addons/loaders/PLYLoader.js'
import {ColladaLoader} from 'three/addons/loaders/ColladaLoader.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {resolve,directory,decode,missing,bytes} from './files.js'
import {surface,makeJoint,disposeTree} from './materials.js'
import {principalInertia} from './inertia.js'

const children=(el,tag)=>[...el.children].filter(c=>c.tagName===tag)
const child=(el,tag)=>children(el,tag)[0]
function numbers(el,key,defaults=[]) {
  const raw=el?.getAttribute(key)?.trim()
  if (!raw) return defaults
  const nums=raw.split(/\s+/).map(Number)
  if (!nums.every(Number.isFinite) || (defaults.length>1 && nums.length!==defaults.length))
    throw new Error('无效的 URDF 参数 '+key+' = '+raw)
  return nums
}
const scalar=(el,key,fallback)=>numbers(el,key,[fallback])[0]
function origin(object,el) {
  const pose=child(el,'origin')
  object.position.fromArray(numbers(pose,'xyz',[0,0,0]))
  const [r,p,y]=numbers(pose,'rpy',[0,0,0])
  object.rotation.set(r,p,y,'ZYX')
}

function modelResources(files,path) {
  const urls=new Map(),pending=[], meshes=new Map()
  function url(key) {
    if(!urls.has(key)) urls.set(key,URL.createObjectURL(new Blob([files.get(key)])))
    return urls.get(key)
  }
  const manager = new T.LoadingManager()
  manager.setURLModifier(src=>{
    if (/^(data:|blob:)/i.test(src)) return src
    const key=resolve(files,'',src)
    if(!key) throw missing(src)
    return url(key)
  })
  let finished=Promise.resolve()
  manager.onStart=()=>{finished=new Promise(resolve=>manager.onLoad=resolve)}
  function resource(name,from=path) {
    const key=resolve(files,from,name)
    if(!key) throw missing(name)
    return key
  }
  async function readMesh(key) {
    const ext=key.split('.').pop().toLowerCase(), content=await bytes(files.get(key))
    const buffer=()=>content.buffer.slice(content.byteOffset,content.byteOffset+content.byteLength)
    if (ext==='stl' || ext==='ply') {
      const geo=ext==='stl'?new STLLoader().parse(buffer()):new PLYLoader().parse(buffer())
      if (!geo.attributes.normal) geo.computeVertexNormals()
      const mat=surface()
      if (geo.attributes.color) {mat.color.set(0xffffff);mat.vertexColors=true}
      return new T.Mesh(geo,mat)
    }
    if (ext==='obj') {
      const loader=new OBJLoader(manager), text=decode(content)
      const mtl=text.match(/^mtllib\s+(.+)$/m)?.[1]?.trim(), mtlKey=mtl && resolve(files,key,mtl)
      if (mtlKey) loader.setMaterials(new MTLLoader(manager).parse(decode(await bytes(files.get(mtlKey))),directory(mtlKey)))
      const obj=loader.parse(text)
      if(!mtlKey) obj.traverse(o=>{if(o.isMesh && !o.geometry.attributes.color)o.material=surface()})
      return obj
    }
    if (ext==='dae') {
      const obj=new ColladaLoader(manager).parse(decode(content),directory(key))?.scene
      if(!obj) throw new Error('无法读取 COLLADA 文件 '+key)
      obj.rotation.set(0,0,0) // URDF supplies the orientation in the link's frame.
      return obj
    }
    if (ext==='gltf' || ext==='glb') {
      const result=await new GLTFLoader(manager).parseAsync(buffer(),directory(key))
      return result.scene
    }
    throw new Error('暂不支持该网格格式：'+key)
  }
  async function shape(el,material) {
    const r=scalar(el,'radius',0), h=scalar(el,'length',0)
    let geo
    switch(el.tagName) {
      case 'box': geo=new T.BoxGeometry(...numbers(el,'size',[1,1,1])); break
      case 'cylinder': geo=new T.CylinderGeometry(r,r,h,48).rotateX(Math.PI/2); break
      case 'sphere': geo=new T.SphereGeometry(r,40,24); break
      case 'capsule': geo=new T.CapsuleGeometry(r,h,12,32).rotateX(Math.PI/2); break
      case 'mesh': {
        const key=resource(el.getAttribute('filename') || '')
        if(!meshes.has(key)) meshes.set(key,readMesh(key))
        const obj=(await meshes.get(key)).clone()
        obj.scale.multiply(new T.Vector3().fromArray(numbers(el,'scale',[1,1,1])))
        obj.traverse(o=>{
          if (o.isMesh && material) o.material=material
          if (o.isLight) o.visible=false
        })
        return obj
      }
      default: throw new Error('不支持的 URDF 几何体 '+el.tagName)
    }
    return new T.Mesh(geo,material||surface())
  }
  function material(el) {
    const color=child(el,'color'), texture=child(el,'texture')?.getAttribute('filename')
    if (!color && !texture) return null
    const mat=surface(numbers(color,'rgba',texture?[1,1,1,1]:undefined),null,el.getAttribute('name')||'')
    if (texture) pending.push(new T.TextureLoader(manager).loadAsync(url(resource(texture))).then(map=>{
      map.colorSpace=T.SRGBColorSpace
      mat.map=map
    }))
    return mat
  }
  return {material,shape, async ready(){await Promise.all(pending);await finished},
    close(){urls.forEach(value=>URL.revokeObjectURL(value))}}
}

export async function loadURDF(files,path,robot) {
  const assets=modelResources(files,path), group=new T.Group()
  const links=new Map(),joints=[],named=new Map(),materials=new Map()
  const inspection={frames:[],anchors:[],collisions:[],axes:[],masses:[],missing:[]}
  const dispose=()=>disposeTree(group)
  try {
    for (const el of children(robot,'material')) materials.set(el.getAttribute('name'),el)
    const hasVisual=!!robot.querySelector('link > visual')
    for (const link of children(robot,'link')) {
      const obj=new T.Group()
      obj.name=link.getAttribute('name')
      if(!obj.name || links.has(obj.name)) throw new Error('URDF 中的连杆名称缺失或重复。')
      links.set(obj.name,obj)
      group.add(obj)
      obj.userData.index=inspection.frames.length
      inspection.frames.push(obj)
      const inertial=child(link,'inertial')
      if(inertial) {
        const mass=scalar(child(inertial,'mass'),'value',0)
        if(mass>0){
          const frame=new T.Object3D()
          origin(frame,inertial)
          const tensor=child(inertial,'inertia')
          const principal=tensor && principalInertia(
            ['ixx','iyy','izz','ixy','ixz','iyz'].map(key=>scalar(tensor,key,0)))
          if(principal)frame.quaternion.multiply(principal.rotation)
          obj.add(frame)
          inspection.masses.push({linkIndex:obj.userData.index,name:obj.name,frame,mass,moments:principal?.moments})
        }
      }
      for (const visual of [...children(link,'visual'),...children(link,'collision')]) {
        const collision=visual.tagName==='collision'
        const geo=child(visual,'geometry')?.firstElementChild
        if (!geo) continue
        const el=child(visual,'material')
        const ref=el?.children.length?el:materials.get(el?.getAttribute('name'))
        let object
        try {
          object=await assets.shape(geo,!collision && ref ? assets.material(ref) : null)
        } catch(error) {
          // An optional collision mesh must not prevent the visual model from loading.
          if(!collision || !hasVisual)throw error
          inspection.missing.push(error.message)
          continue
        }
        const holder=new T.Group()
        origin(holder,visual)
        object.traverse(node=>{if(node.isMesh)node.userData.linkIndex=obj.userData.index})
        holder.add(object); obj.add(holder)
        if(collision) {
          holder.visible=!hasVisual
          inspection.collisions.push(holder)
        }
      }
    }
    for (const joint of children(robot,'joint')) {
      const name=joint.getAttribute('name'),type=joint.getAttribute('type')
      const parent=links.get(child(joint,'parent')?.getAttribute('link'))
      const link=links.get(child(joint,'child')?.getAttribute('link'))
      if(!parent || !link || link.parent!==group) throw new Error('关节 '+name+' 的父子连杆无效。')
      for(let anc=parent;anc;anc=anc.parent) if(anc===link) throw new Error('URDF 中存在循环连接。')
      const pivot=new T.Group()
      origin(pivot,joint)
      parent.add(pivot);pivot.add(link)
      link.userData.parentIndex=parent.userData.index
      link.userData.joint=name
      inspection.anchors.push({linkIndex:link.userData.index,name:name||link.name,frame:link,type})
      if(!['prismatic','revolute','continuous'].includes(type)) continue
      const axis=new T.Vector3().fromArray(numbers(child(joint,'axis'),'xyz',[1,0,0])).normalize()
      if(!axis.lengthSq()) throw new Error('关节 '+name+' 的转轴不能为零。')
      const angular=type!=='prismatic', limit=child(joint,'limit')
      // The child frame follows a prismatic displacement as well as parent rotations.
      const range=limit && type!=='continuous' ? [scalar(limit,'lower',0),scalar(limit,'upper',0)] : null
      const initial=range?T.MathUtils.clamp(0,...range):0
      const desc=makeJoint(name,angular,range,initial,v=>{
        if(angular) link.quaternion.setFromAxisAngle(axis,v)
        else link.position.copy(axis).multiplyScalar(v)
      })
      const mimic=child(joint,'mimic')
      if(mimic) desc.mimic={target:mimic.getAttribute('joint'),mult:scalar(mimic,'multiplier',1),offset:scalar(mimic,'offset',0)}
      else joints.push(desc)
      inspection.axes.push({frame:link,axis,angular,linkIndex:link.userData.index,joint:desc})
      named.set(name,desc)
    }
    function sync(){
      const applied=new Set()
      function update(joint,chain=new Set()) {
        if(!joint || chain.has(joint)) throw new Error('URDF mimic 关节引用无效。')
        if(!joint.mimic || applied.has(joint)) return joint.value
        const {target,mult,offset}=joint.mimic
        joint.set(update(named.get(target),chain.add(joint))*mult+offset)
        applied.add(joint)
        return joint.value
      }
      named.forEach(joint=>update(joint))
      group.updateMatrixWorld(true)
    }
    function reset() {joints.forEach(j=>j.set(j.initial));sync()}
    reset()
    // Resolve mimic chains to the editable joint, keeping their signed ratio.
    for(const entry of inspection.axes){
      let ratio=1
      while(entry.joint.mimic){
        ratio*=entry.joint.mimic.mult
        entry.joint=named.get(entry.joint.mimic.target)
      }
      entry.ratio=ratio
    }
    await assets.ready()
    return {name:robot.getAttribute('name')||'Robot',format:'URDF',links:links.size,group,joints,sync,reset,dispose,inspection}
  } catch(error) {dispose();throw error}
  finally {assets.close()}
}
