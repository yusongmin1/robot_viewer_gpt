import * as T from 'three'

// For a horizontal heightfield, sample exactly the triangle under the point.
// A full raycast of the 640 × 640 field would visit 816,642 faces per joint.
function fieldSampler(mesh){
  const inverse=mesh.matrixWorld.clone().invert(),p=new T.Vector3()
  const {width,height,widthSegments:nx,heightSegments:ny}=mesh.geometry.parameters
  const vertices=mesh.geometry.attributes.position
  return (x,y)=>{
    p.set(x,y,0).applyMatrix4(inverse)
    const u=(.5+p.x/width)*nx,v=(.5-p.y/height)*ny
    if(u<0||v<0||u>nx||v>ny)return -Infinity
    const i=Math.min(Math.floor(u),nx-1),j=Math.min(Math.floor(v),ny-1)
    const k=j*(nx+1)+i,s=u-i,t=v-j
    const right=vertices.getZ(k+1),down=vertices.getZ(k+nx+1)
    const z=s+t<=1 ? (1-s-t)*vertices.getZ(k)+s*right+t*down
      : (s+t-1)*vertices.getZ(k+nx+2)+(1-t)*right+(1-s)*down
    p.z=z
    return p.applyMatrix4(mesh.matrixWorld).z
  }
}

// Work in course coordinates. Cull by XY first, especially on the 800-step course.
export function groundSampler(objects,floor) {
  const surfaces=[]
  function add(mesh){
    if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox()
    const box=mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
    const flat=mesh.geometry.type==='PlaneGeometry'&&mesh.matrixWorld.elements[10]===1
    surfaces.push({mesh,box,sample:flat?fieldSampler(mesh):null})
  }
  for(const obj of objects){
    if(obj.isInstancedMesh){
      for(let i=0;i<obj.count;i++){
        const proxy=new T.Mesh(obj.geometry,obj.material)
        obj.getMatrixAt(i,proxy.matrixWorld)
        add(proxy)
      }
    }else{
      obj.updateMatrix()
      const proxy=new T.Mesh(obj.geometry,obj.material)
      proxy.matrixWorld.copy(obj.matrix)
      add(proxy)
    }
  }
  const ray=new T.Raycaster(),hits=[]
  ray.ray.direction.set(0,0,-1)
  return (x,y,z)=>{
    ray.ray.origin.set(x,y,z+1e-6)
    let top=floor
    for(const {mesh,box,sample} of surfaces){
      if(x<box.min.x||x>box.max.x||y<box.min.y||y>box.max.y||box.min.z>z+1e-6||box.max.z<=top)continue
      if(sample){
        const surface=sample(x,y)
        if(surface<=z+1e-6)top=Math.max(top,surface)
        continue
      }
      hits.length=0
      mesh.raycast(ray,hits)
      for(const hit of hits)top=Math.max(top,hit.point.z)
    }
    return top
  }
}
