import {groundSampler} from './ground.js'
import * as T from 'three'
import {unzipSync} from 'fflate'
import {decode,unpack} from './files.js'
import {heightField} from './mjcf.js'
import {disposeTree} from './materials.js'

// Safe standing locations in the original MJCF world, followed by the local
// camera target offset and nominal width of the visible part of the course.
const areas=[
  ['起点与障碍箱',0,0,2.6,0,9],
  ['双排楼梯',16.7,-1.8,2.2,-.4,9],
  ['起伏路面',9,-16,2.3,0,8],
  ['连续高台 · 60–120 cm',34,-7,1.7,-2,10],
  ['十字楼梯',52.388913742,0,0,0,8],
  ['十字斜坡',75.147762021,0,0,0,9],
  ['陡坡区',75.147762021,-11,0,-3.8,13],
  ['木制赛道',89.67,0,2.2,-.6,7],
  ['连续阶梯',112,0,2.1,0,7]
]
const localViews={
  cross_slope:[0,0,8.4],cross_stairs:[0,0,7.8],race_track:[2.2,-.6,7],
  climb:[1.3,0,4.8],gap:[1.1,0,4.5]
}
let packed
function assets() {
  return packed??=unzipSync(unpack('terrainAssets'))
}

const surface=color=>new T.MeshStandardMaterial({color,roughness:.78,metalness:.035})
function tint(source,id,pos) {
  if(Array.isArray(source))return new T.Color().setRGB(...source,T.SRGBColorSpace)
  if(source==='wood_mat')return new T.Color(0xb58055)
  if(source==='mat_sponge')return new T.Color(0xff9a9f)
  if(id==='gap')return new T.Color(0x7195a9)
  if(id==='climb')return new T.Color(pos[2]<0?0x506d81:0x84a5b6)
  return new T.Color(0x98a9b8)
}

// Keep the 800 individual stair treads in a single draw call. A narrow
// painted edge distinguishes the gap and climb lips from the landing surface.
function blocks(id,boxes) {
  const mat=surface(0xffffff)
  if(id==='gap'||id==='climb'){
    mat.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 localPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nlocalPoint=position;')
      shader.fragmentShader='varying vec3 localPoint;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float inset=.5-abs(localPoint.x);
        float border=smoothstep(.012,.016,inset)*(1.-smoothstep(.036,.04,inset));
        if(localPoint.z>.499 && abs(localPoint.y)<.485) {
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.94,.61,.19),border*.92);
        }
      `)
    }
  }
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),mat,boxes.length)
  const matrix=new T.Matrix4(), p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
  boxes.forEach(([pos,quat,size,color],i)=>{
    matrix.compose(p.fromArray(pos),q.fromArray(quat).normalize(),s.fromArray(size))
    mesh.setMatrixAt(i,matrix)
    mesh.setColorAt(i,tint(color,id,pos))
  })
  mesh.castShadow=mesh.receiveShadow=true
  return mesh
}

function place(group,mesh,pos,quat) {
  mesh.position.fromArray(pos)
  mesh.quaternion.fromArray(quat).normalize()
  group.add(mesh)
}

export function createTerrain(id,redraw) {
  const files=assets(), data=JSON.parse(decode(files[id+'.json']))
  const group=new T.Group()
  group.name=id
  group.add(blocks(id,data.boxes))
  for(const [pos,quat,[dx,h],color] of data.cylinders) {
    const geo=new T.CylinderGeometry(dx/2,dx/2,h,48).rotateX(Math.PI/2)
    const mesh=new T.Mesh(geo,surface(tint(color,id,pos)))
    mesh.castShadow=mesh.receiveShadow=true
    place(group,mesh,pos,quat)
  }
  for(const [pos,quat,size,name,rows,cols] of data.fields) {
    const field=files[name]
    const geo=heightField(size,rows,cols,new Float32Array(field.buffer,field.byteOffset,rows*cols))
    const mesh=new T.Mesh(geo,surface(0x869da5))
    mesh.castShadow=mesh.receiveShadow=true
    place(group,mesh,pos,quat)
  }
  const solid=group.children.slice()
  let sample
  const labels=new Map(),loader=new T.TextureLoader()
  for(const [pos,quat,[w,h],name] of data.labels) {
    if(!labels.has(name)){
      const url=URL.createObjectURL(new Blob([files[name]],{type:'image/png'}))
      const done=()=>{URL.revokeObjectURL(url);redraw()}
      const tex=loader.load(url,done,undefined,done)
      tex.colorSpace=T.SRGBColorSpace
      tex.anisotropy=4
      labels.set(name,new T.MeshBasicMaterial({map:tex,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}))
    }
    place(group,new T.Mesh(new T.PlaneGeometry(w,h),labels.get(name)),pos,quat)
  }

  const locations=id==='scene'?areas.map(a=>a[0]):data.levels?.map(([,cm],i)=>
    i+' 级 · '+(id==='gap'?'沟宽 ':'台高 ')+cm+' cm')||[]
  const localBounds=new T.Box3().setFromObject(group)
  return {id,group,locations,floor:data.floor,bounds:new T.Box3(),
    groundAt({x,y,z}){
      sample??=groundSampler(solid,data.floor)
      return sample(x-group.position.x,y-group.position.y,z)
    },
    position(index,center) {
      const [,x,y,dx,dy,width]=id==='scene'?areas[index]:
        ['',data.levels?.[index][0]??0,0,...localViews[id]]
      // Translate the static course, not the robot's poses or joint transforms.
      group.position.set(center.x-x,center.y-y,0)
      group.updateMatrixWorld(true)
      this.bounds.copy(localBounds).translate(group.position)
      this.local={dx,dy,width}
    },
    dispose(){
      group.traverse(obj=>{if(obj.isInstancedMesh)obj.dispose()})
      disposeTree(group)
    }
  }
}
