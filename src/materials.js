import * as T from 'three'

export function surface(rgba=[.68,.72,.78,1], map=null, name='') {
  const [r,g,b,a=1]=rgba
  const dark = r+g+b < .20
  const color = new T.Color().setRGB(r,g,b,T.SRGBColorSpace)
  return new T.MeshStandardMaterial({
    color, map, opacity:a, transparent:a<1, depthWrite:a>=1,
    metalness: dark ? .32 : /metal|steel|gray/i.test(name) ? .29 : .11,
    roughness: dark ? .33 : .36,
    side: T.DoubleSide
  })
}
export function disposeTree(group) {
  const resources = new Set()
  group.traverse(obj=>{
    if (obj.geometry) resources.add(obj.geometry)
    for (const mat of [obj.material].flat().filter(Boolean)) {
      for (const key of Object.keys(mat)) if (mat[key]?.isTexture) resources.add(mat[key])
      resources.add(mat)
    }
  })
  resources.forEach(obj=>obj.dispose())
}
export function makeJoint(name,angular,range,initial,assign) {
  const fallback = angular ? Math.PI : .5
  const [min,max] = range && range[0]<range[1] ? range : [initial-fallback,initial+fallback]
  return {name,angular,min:Math.min(min,initial),max:Math.max(max,initial),initial,value:initial,
    set(value) { this.value=value; assign(value) }}
}
