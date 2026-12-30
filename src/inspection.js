import * as T from 'three'
import {inertiaHalfSize} from './inertia.js'
import {disposeTree} from './materials.js'

const overlay={transparent:true,depthTest:false,depthWrite:false,toneMapped:false}
const yAxis=new T.Vector3(0,1,0)
const lineMaterial=(color,opacity)=>new T.LineBasicMaterial({...overlay,color,opacity})
const fill=(color,opacity=1)=>new T.MeshBasicMaterial({...overlay,color,opacity})

function collisionLayer(collisions,attach) {
  const skin=new T.ShaderMaterial({
    ...overlay,
    uniforms:{solid:{value:false}},
    vertexShader:`
      varying vec3 n,eye;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=-p.xyz;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 n,eye;
      uniform bool solid;
      void main(){
        vec3 normal=normalize(n);
        float rim=pow(max(0.,1.-abs(dot(normal,normalize(eye)))),2.);
        float light=.50+.50*dot(normal,normalize(vec3(-.55,.8,.3)));
        vec3 color=solid?mix(vec3(.04,.32,.48),vec3(.32,.94,1.),light)
                        :mix(vec3(.08,.58,.75),vec3(.27,.95,1.),light);
        gl_FragColor=vec4(color+rim*.23,solid?1.:.32+rim*.58);
      }`
  })
  const edges=new Map(),outline=lineMaterial(0x97f7ff,.92)
  for(const collider of collisions) collider.traverse(source=>{
    if(!source.isMesh)return
    const node=attach(source),geo=source.geometry
    const shape=new T.Mesh(geo,skin)
    shape.userData.linkIndex=source.userData.linkIndex
    shape.renderOrder=10
    node.add(shape)
    // Feature edges for primitives and modest meshes, without generating
    // a second high-poly mesh for each imported visual.
    if(geo.attributes.position.count>20000)return
    if(!edges.has(geo))edges.set(geo,new T.EdgesGeometry(geo,26))
    const lines=new T.LineSegments(edges.get(geo),outline)
    lines.renderOrder=11
    node.add(lines)
  })
  return visual=>{
    skin.uniforms.solid.value=!visual
    skin.depthWrite=skin.depthTest=!visual
    outline.depthTest=!visual
  }
}

function arrowShape(double=false){
  const tail=double?[[0,-1],[.080,-.79],[.025,-.79]]:[[0,0],[.025,0]]
  return new T.LatheGeometry([...tail,[.025,.79],[.080,.79],[0,1]].map(p=>new T.Vector2(...p)),14)
}

function framesLayer(frames,attach,unit) {
  const geo=arrowShape()
  const axes=[0xff4856,0x4fea86,0x418bff].map((color,i)=>({
    mat:fill(color),rotation:new T.Quaternion().setFromUnitVectors(yAxis,new T.Vector3().setComponent(i,1))
  }))
  for(const frame of frames){
    const node=attach(frame)
    for(const {mat,rotation} of axes){
      const arrow=new T.Mesh(geo,mat)
      arrow.quaternion.copy(rotation)
      arrow.scale.setScalar(unit*.095)
      arrow.renderOrder=15
      node.add(arrow)
    }
  }
}

function jointsLayer(axes,attach,unit) {
  const rotation=arrowShape().scale(1,1.45,1).translate(0,-.45,0)
  const slide=arrowShape(true)
  const mat=fill(0xff982d),pin=fill(0xffe7b5)
  const pivot=new T.SphereGeometry(unit*.009,16,10)
  for(const {frame,axis,angular} of axes) {
    const arrow=new T.Mesh(angular?rotation:slide,mat)
    arrow.scale.setScalar(unit*.124)
    const point=new T.Mesh(pivot,pin)
    arrow.renderOrder=16;point.renderOrder=17
    const node=attach(frame,()=>arrow.quaternion.setFromUnitVectors(yAxis,axis))
    node.add(arrow,point)
  }
}

function inertiaLayer(boxes,attach) {
  // Render a depth mask before the tinted faces. Even when the robot is
  // visible through them, overlapping boxes contribute only the nearest face.
  const geometry=new T.BoxGeometry(2,2,2)
  const vertexShader=`
    varying vec2 faceUV;
    varying vec3 faceNormal;
    void main(){
      faceUV=uv;
      faceNormal=normalMatrix*normal;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`
  const mask=new T.ShaderMaterial({
    transparent:true,colorWrite:false,depthWrite:true,vertexShader,
    fragmentShader:'void main(){gl_FragColor=vec4(0.);}'
  })
  const skin=new T.ShaderMaterial({
    transparent:true,depthWrite:false,depthFunc:T.EqualDepth,vertexShader,
    uniforms:{opacity:{value:1}},
    fragmentShader:`
      varying vec2 faceUV;
      varying vec3 faceNormal;
      uniform float opacity;
      void main(){
        vec3 n=normalize(faceNormal);
        float light=clamp(.45+.56*dot(n,normalize(vec3(-.6,.9,.45))),0.,1.);
        vec3 color=mix(vec3(.27,.17,.56),vec3(.75,.63,1.),light);
        vec2 d=min(faceUV,1.-faceUV)/max(fwidth(faceUV),vec2(.000001));
        float edge=1.-smoothstep(.35,1.4,min(d.x,d.y));
        gl_FragColor=vec4(mix(color,vec3(.92,.88,1.),edge),mix(opacity,.98,edge));
      }`
  })
  const nodes=boxes.map(({frame,halfSize,linkIndex})=>{
    const node=attach(frame)
    const depth=new T.Mesh(geometry,mask),surface=new T.Mesh(geometry,skin)
    surface.userData.linkIndex=linkIndex
    depth.renderOrder=12;surface.renderOrder=13
    depth.scale.copy(halfSize);surface.scale.copy(halfSize)
    node.add(depth,surface)
    return node
  })
  return (visual,selected)=>{
    skin.uniforms.opacity.value=visual ? .58 : 1
    nodes.forEach((node,i)=>node.visible=selected<0||selected===i)
  }
}

function markerMaterial(total){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=96
  const ctx=canvas.getContext('2d')
  ctx.translate(48,48)
  function circle(radius,color) {
    ctx.fillStyle=color
    ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fill()
  }
  circle(46,'#17202d');circle(38,'#ffda4b')
  if(total) {
    for(const angle of [0,Math.PI]){
      ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,32,angle,angle+Math.PI/2)
      ctx.fillStyle='#17202d';ctx.fill()
    }
  } else circle(13,'#462e11')
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  return new T.SpriteMaterial({...overlay,map})
}

export function weightedCenter(masses,output=new T.Vector3()){
  output.set(0,0,0)
  let sum=0
  const point=new T.Vector3()
  for(const {frame,mass} of masses){
    output.addScaledVector(point.setFromMatrixPosition(frame.matrixWorld),mass)
    sum+=mass
  }
  return output.divideScalar(sum||1)
}

function comLayer(masses,attach,unit,root) {
  if(masses.length>1){
    const material=markerMaterial(false)
    for(const {frame} of masses){
      const mark=new T.Sprite(material)
      mark.scale.setScalar(unit*.022)
      mark.renderOrder=18
      attach(frame).add(mark)
    }
  }
  const center=new T.Sprite(markerMaterial(true))
  center.scale.setScalar(unit*.048)
  center.renderOrder=19
  root.add(center)
  return ()=>weightedCenter(masses,center.position)
}

// Keep overlays out of the model tree so they never change bounds,
// ground alignment, reflections or the model's shadow map.
export function createInspection(model,unit){
  const {frames,collisions,axes,masses,missing}=model.inspection
  const boxes=masses.map(entry=>({...entry,halfSize:inertiaHalfSize(entry.mass,entry.moments)})).filter(e=>e.halfSize)
  const root=new T.Scene(),layers=new Map()
  let selected=-1
  const highlight=new T.Group(),tint=fill(0x12f5b2,.5)
  Object.assign(tint,{depthTest:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,side:T.DoubleSide})
  tint.forceSinglePass=true
  highlight.visible=false
  root.add(highlight)
  let surfaces=[],activeLink=-1
  function highlightLink(index){
    activeLink=index
    highlight.clear()
    if(index>=0)for(const source of surfaces){
      if(source.userData.linkIndex!==index)continue
      const copy=new T.Mesh(source.geometry,tint)
      copy.renderOrder=14
      copy.matrixAutoUpdate=false
      copy.userData.source=source
      highlight.add(copy)
    }
    highlight.visible=highlight.children.length>0
  }
  function pick(ray){
    root.updateMatrixWorld(true)
    return ray.intersectObjects(surfaces,false)[0]
  }
  const mass=masses.reduce((sum,b)=>sum+b.mass,0)
  const stats={visual:1,collision:collisions.length,frames:frames.length,jointAxes:axes.length,
    com:masses.length,inertia:boxes.length,mass,missing,boxes}
  const build={
    collision:attach=>collisionLayer(collisions,attach),
    frames:attach=>framesLayer(frames,attach,unit),
    jointAxes:attach=>jointsLayer(axes,attach,unit),
    inertia:attach=>inertiaLayer(boxes,attach),
    com:(attach,group)=>comLayer(masses,attach,unit,group)
  }
  function makeLayer(key){
    const group=new T.Group(),bindings=[]
    function attach(frame,onSync) {
      const node=new T.Group()
      node.matrixAutoUpdate=false
      group.add(node)
      bindings.push({frame,node,onSync})
      return node
    }
    root.add(group)
    const refresh=build[key](attach,group)
    layers.set(key,{group,refresh,bindings})
  }
  function sync(visual){
    for(const layer of layers.values()){
      if(!layer.group.visible)continue
      for(const {node,frame,onSync} of layer.bindings){
        node.matrix.copy(frame.matrixWorld)
        node.matrixWorldNeedsUpdate=true
        onSync?.()
      }
      layer.refresh?.(visual,selected)
    }
  }
  function configure(state){
    selected=state.inertiaLink??-1
    for(const key of Object.keys(build)){
      const show=!!(stats[key] && state[key])
      if(show && !layers.has(key)) makeLayer(key)
      if(layers.has(key))layers.get(key).group.visible=show
    }
    model.group.updateMatrixWorld(true)
    sync(state.visual)
    surfaces=[]
    if(state.visual)model.group.traverseVisible(node=>{if(node.isMesh)surfaces.push(node)})
    for(const key of ['collision','inertia'])layers.get(key)?.group.traverseVisible(node=>{
      if(node.isMesh && node.userData.linkIndex!=null)surfaces.push(node)
    })
    highlightLink(activeLink)
  }
  function dispose(){
    highlight.clear()
    tint.dispose()
    // Geometry on the collision meshes belongs to the model.
    layers.get('collision')?.group.traverse(o=>{if(o.isMesh)o.geometry=null})
    disposeTree(root)
  }
  function render(renderer,camera){
    if(!root.children.some(child=>child.visible))return
    if(highlight.visible){
      root.updateMatrixWorld(true)
      for(const copy of highlight.children){
        copy.matrix.copy(copy.userData.source.matrixWorld)
        copy.matrixWorldNeedsUpdate=true
      }
    }
    const autoClear=renderer.autoClear
    renderer.autoClear=false
    try{
      // The robot stays visible in the color buffer. The additional depth
      // pass compares the inertia boxes only with each other.
      if(layers.get('inertia')?.group.visible)renderer.clearDepth()
      renderer.render(root,camera)
    }finally{renderer.autoClear=autoClear}
  }
  return {stats,sync,configure,dispose,render,pick,highlightLink}
}
