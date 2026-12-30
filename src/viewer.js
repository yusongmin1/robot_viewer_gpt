import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {environment} from './environment.js'
import {createTerrain} from './terrain.js'
import {createInspection} from './inspection.js'
import {linkDrag} from './link-drag.js'

const vec=(...args)=>new T.Vector3(...args)
const initial=vec(.676,-.737,.172).normalize()
const fov=30
const tan=Math.tan(fov*Math.PI/360)

function bounds(group,precise=false) {
  group.updateMatrixWorld(true)
  const box=new T.Box3()
  group.traverseVisible(o=>{
    if(o.isMesh && o.geometry.attributes.position) {
      const geo=o.geometry
      if(!geo.boundingBox) geo.computeBoundingBox()
      if (precise) {
        const v=vec(), vertices=geo.attributes.position
        for (let i=0;i<vertices.count;i++) box.expandByPoint(v.fromBufferAttribute(vertices,i).applyMatrix4(o.matrixWorld))
      } else box.union(geo.boundingBox.clone().applyMatrix4(o.matrixWorld))
    }
  })
  const size=box.getSize(vec())
  if(box.isEmpty() || !Number.isFinite(size.length()) || size.length()<1e-9)
    throw new Error('未找到可显示的网格。请检查模型及其外部资源。')
  return box
}

// Store one reflected instance per visible mesh. Geometry and materials stay shared.
function reflectionOf(group) {
  const mirror=new T.Group(),refs=[]
  mirror.scale.z=-1
  group.traverseVisible(mesh=>{
    if(!mesh.isMesh) return
    const copy=new T.Mesh(mesh.geometry,mesh.material)
    copy.matrixAutoUpdate=false
    copy.renderOrder=-10
    mirror.add(copy);refs.push([mesh,copy])
  })
  return {mirror,sync(){
    group.updateMatrixWorld(true)
    for (const [src,target] of refs) {
      target.matrix.copy(src.matrixWorld)
      target.matrixWorldNeedsUpdate=true
    }
  }}
}

export function createViewer(canvas,gizmo,onViewChange,measure,linkCallbacks) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.shadowMap.autoUpdate=false
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(fov,1,.001,100)
  camera.up.set(0,0,1)
  camera.position.copy(initial)
  const orbit=new OrbitControls(camera,canvas)
  const drag=linkDrag(canvas,camera,orbit,linkCallbacks,invalidate)
  orbit.rotateSpeed=.57
  orbit.panSpeed=.82
  orbit.zoomSpeed=1.1
  orbit.autoRotateSpeed=1.15
  orbit.maxPolarAngle=Math.PI-.0001
  const ambient=new T.HemisphereLight(0xf4f9ff,0x9cb0d1,.52)
  ambient.position.set(0,0,1)
  const key=new T.DirectionalLight(0xfff6eb,2.1),rim=new T.DirectionalLight(0xe4f4ff,1.45)
  key.castShadow=true
  key.shadow.mapSize.set(1536,1536)
  key.shadow.radius=2.3
  key.shadow.bias=-.00023
  scene.add(key,key.target,rim,rim.target,ambient)
  const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
  scene.environment=pmrem.fromScene(room,.04,.1,100,{size:128}).texture
  scene.environmentRotation.x=Math.PI/2
  room.dispose();pmrem.dispose()
  const bg=environment(scene)
  const axes=new T.AxesHelper(.45)
  axes.renderOrder=8
  axes.material.depthTest=false
  axes.material.transparent=true
  axes.visible=false
  scene.add(axes)
  let current,unit=1,center=vec(),size=vec(),reflection,baseShift=0,style=0
  let inspection,showVisual=true,poseBox
  let poseRevision=0
  let terrain=null,location=0,view='robot'
  let dirty=false,pending=false,autoFrame=true,last=0,motion=null
  let settings={shadows:true,mirror:true,grid:true,wire:false,axes:false,brightness:100}

  const directions=[vec(1,0,0),vec(0,1,0),vec(0,0,1)]
  const labels=['X','Y','Z']
  const axisButtons=[...gizmo.querySelectorAll('button')]
  const lines=[...gizmo.querySelectorAll('line')]
  function orient(){
    const inv=camera.quaternion.clone().invert()
    for(let i=0;i<6;i++){
      const p=directions[i%3].clone().applyQuaternion(inv).multiplyScalar(i<3?1:-1)
      // Spread the horizontal axes at shallow elevations so their hit targets stay separate.
      const depthOffset=i%3!==2 ? 15.5*p.z*(1-Math.abs(camera.matrixWorld.elements[10])) : 0
      const x=52+p.x*37,y=52-p.y*35+depthOffset,btn=axisButtons[i]
      btn.style.left=x+'%';btn.style.top=y+'%'
      btn.style.zIndex=String(Math.round(20+p.z*10))
      lines[i].setAttribute('x2',x);lines[i].setAttribute('y2',y)
      btn.title='从 '+(i<3?'+':'−')+labels[i%3]+' 轴查看'
    }
  }
  axisButtons.forEach((button,i)=>button.onclick=()=>{
    const dir=directions[i%3].clone().multiplyScalar(i<3?1:-1)
    if (i%3===2) dir.y=-.0001
    setDirection(dir)
  })

  function paint() {
    const floor=terrain?.floor??0
    const distance=camera.position.distanceTo(orbit.target)
    if(terrain){
      camera.near=Math.max(.0001,distance*.001)
      camera.updateProjectionMatrix()
      const span=Math.max(unit*1.42,distance*.5)
      if(Math.abs(key.shadow.camera.right-span)>span*.1 || key.target.position.distanceTo(orbit.target)>span*.1){
        lights()
        renderer.shadowMap.needsUpdate=true
      }
    }
    bg.update(camera,terrain?Math.max(1,distance/18):unit,floor)
    const above=camera.position.z>floor+unit*.003
    bg.uniforms.reflection.value=!!(showVisual && above && settings.mirror && style!==4)
    if(reflection) {
      reflection.mirror.visible=bg.uniforms.reflection.value
      reflection.mirror.position.z=2*floor
    }
    orient()
    if(current)current.group.visible=showVisual
    try {renderer.render(scene,camera)}
    finally {if(current)current.group.visible=true}
    inspection?.render(renderer,camera)
    measure.paint(camera,terrain,poseRevision)
  }
  function request() {
    if (!pending) {pending=true;requestAnimationFrame(tick)}
  }
  function invalidate(shadow=false) {
    if(shadow) renderer.shadowMap.needsUpdate=true
    dirty=true;request()
  }
  function tick(time){
    pending=false
    const dt=Math.min((time-last)/1000,.1)
    last=time
    if(motion) motion(time)
    if(orbit.autoRotate) orbit.update(dt)
    if(dirty){dirty=false;paint()}
    if(motion || orbit.autoRotate) request()
  }
  orbit.addEventListener('change',()=>invalidate())
  orbit.addEventListener('start',()=>autoFrame=false)

  function lights() {
    const k=settings.brightness/100
    key.intensity=1.68*k;rim.intensity=1.07*k;ambient.intensity=.35*k
    scene.environmentIntensity=.45*k
    key.color.set(style===3?0xffcd9d:0xfff8ef)
    rim.color.set(style===1?0x84bfff:style===3?0xffb39a:0xe4f1ff)
    const focus=terrain?orbit.target:center
    const span=terrain?Math.max(unit*1.42,camera.position.distanceTo(focus)*.5):unit*1.42
    const radius=span/1.42
    key.target.position.copy(focus)
    key.position.copy(focus).addScaledVector(vec(1.75,-1.15,3.55),radius)
    rim.target.position.copy(focus)
    rim.position.copy(focus).addScaledVector(vec(-1.6,2,2.4),radius)
    Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:radius*.1,far:radius*10})
    key.shadow.normalBias=radius*.00065
    key.shadow.camera.updateProjectionMatrix()
  }
  function configure(values){
    settings={...settings,...values}
    bg.uniforms.grid.value=settings.grid
    bg.uniforms.blurShadow.value=settings.shadows
    key.shadow.intensity=settings.shadows?1:0
    axes.visible=settings.axes
    current?.group.traverse(o=>{
      if(o.isMesh) for (const mat of [o.material].flat()) mat.wireframe=settings.wire
    })
    lights();invalidate(true)
  }
  function setDirection(dir,distance=camera.position.distanceTo(orbit.target)){
    camera.position.copy(orbit.target).addScaledVector(dir.clone().normalize(),distance)
    orbit.update()
    invalidate()
  }
  function frameTerrain(resetDirection) {
    const overview=view==='overview'
    const cross=terrain.id.startsWith('cross_') || (terrain.id==='scene' && [4,5].includes(location))
    let dir=camera.position.clone().sub(orbit.target)
    if(resetDirection){
      if(overview) dir=cross?vec(.65,-1,1.2):vec(.18,-1,1.05)
      else if(terrain.id==='scene' && location===6) dir=vec(-1,.78,.84)
      else dir=cross?vec(-.8,-1,1.15):vec(-.63,-1,.62)
    }
    dir.normalize()
    let distance
    if(overview){
      // Fit all eight corners to the actual window, even on the 180 m course.
      const box=terrain.bounds.clone().union(new T.Box3().setFromCenterAndSize(center,size))
      box.getCenter(orbit.target)
      const right=vec().crossVectors(camera.up,dir).normalize()
      const up=vec().crossVectors(dir,right)
      distance=0
      for(const x of [box.min.x,box.max.x]) for(const y of [box.min.y,box.max.y])
        for(const z of [box.min.z,box.max.z]){
          const corner=vec(x,y,z).sub(orbit.target)
          const extent=Math.max(Math.abs(corner.dot(right))/(camera.aspect*.86),Math.abs(corner.dot(up))/.69)
          distance=Math.max(distance,corner.dot(dir)+extent/tan)
        }
    }else{
      const {dx,dy,width}=terrain.local
      orbit.target.copy(center).add(vec(dx,dy,0))
      distance=Math.max(width/Math.min(1.7,camera.aspect),unit*1.9)/(2*tan)
    }
    setDirection(dir,distance)
    autoFrame=true
  }
  function frame(resetDirection=true,track=null){
    if (!current) return
    if(terrain && view!=='robot') return frameTerrain(resetDirection)
    const dir=resetDirection ? initial : camera.position.clone().sub(orbit.target).normalize()
    // Reframe the current pose on demand, without moving the camera during edits.
    const extent=poseBox?poseBox.getSize(vec()):size
    const w=extent.x*Math.abs(dir.y)+extent.y*Math.abs(dir.x)
    const h=extent.z+(extent.x*Math.abs(dir.x)+extent.y*Math.abs(dir.y))*Math.abs(dir.z)
    let distance=Math.max(w/(camera.aspect*(camera.aspect<.95?.83:.70)),h/.60,unit*1.09)/(2*tan)
    if(poseBox)poseBox.getCenter(orbit.target)
    else orbit.target.copy(center)
    orbit.target.z-=unit*.025
    if (track) {
      const x=track.q.map(row=>row[0])
      // Keep the feet clear of both floating toolbars during the Go2 flips.
      orbit.target.set((Math.min(...x)+Math.max(...x))/2,0,.48)
      const usableHeight=Math.max(.60,1-164/Math.max(canvas.clientHeight,1))
      distance=Math.max(2.55,2.35/usableHeight,1.42/camera.aspect/(2*tan*.86))
    }
    setDirection(dir,distance)
    autoFrame=true
  }
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    if(autoFrame) frame(false,activeTrack)
    invalidate()
  }
  let activeTrack=null
  new ResizeObserver(resize).observe(canvas)
  resize()

  function terrainView(mode){
    view=terrain?mode:'robot'
    onViewChange(view)
    frame(true,activeTrack)
    lights()
    invalidate(true)
  }
  function positionTerrain(index){
    poseRevision++
    location=index
    terrain?.position(index,center)
    camera.near=unit*.001
    camera.far=terrain?Math.max(2000,unit*280):unit*280
    camera.updateProjectionMatrix()
    orbit.maxDistance=terrain?Math.max(1200,unit*70):unit*70
  }
  function setTerrain(id){
    const next=id==='flat'?null:createTerrain(id,()=>invalidate())
    if(terrain){scene.remove(terrain.group);terrain.dispose()}
    terrain=next
    if(terrain)scene.add(terrain.group)
    positionTerrain(0)
    terrainView(terrain?'local':'robot')
    return terrain?.locations||[]
  }

  function setRobot(model){
    const box=bounds(model.group,true)
    baseShift=-box.min.z
    model.group.position.z=baseShift
    const newReflection=reflectionOf(model.group)
    if(current) {
      scene.remove(current.group,reflection.mirror)
      inspection.dispose()
      current.dispose()
    }
    current=model
    reflection=newReflection
    scene.add(model.group,reflection.mirror)
    activeTrack=null
    poseBox=null
    size=box.getSize(vec())
    center=box.getCenter(vec());center.z+=baseShift
    unit=Math.max(size.x,size.y,size.z)
    inspection=createInspection(model,unit)
    drag.bind(model,inspection)
    orbit.minDistance=unit*.08
    positionTerrain(location)
    axes.scale.setScalar(unit)
    axes.position.set(center.x,center.y,.004*unit)
    bg.uniforms.originXY.value.set(center.x/unit,center.y/unit)
    model.group.traverse(obj=>{if(obj.isMesh){obj.castShadow=true;obj.receiveShadow=true}})
    reflection.sync()
    configure({})
    terrainView(terrain?'local':'robot')
    return inspection.stats
  }
  function setInspection(state){
    showVisual=state.visual
    inspection?.configure(state)
    invalidate(true)
  }

  function updatePose(mode) {
    poseRevision++
    poseBox=null
    if(mode==='track') current.group.position.z=0
    else if(mode==='rest') current.group.position.z=baseShift
    else {
      // Keep the support plane below moved links so they remain visible.
      const box=bounds(current.group,true)
      current.group.position.z-=box.min.z
      poseBox=box.translate(vec(0,0,-box.min.z))
    }
    reflection.sync()
    inspection.sync(showVisual)
    invalidate(true)
  }

  return {
    setRobot,configure,updatePose,setTerrain,terrainView,setInspection,
    selectLink:drag.select,
    setLocation(index){positionTerrain(index);terrainView('local')},
    redraw:()=>invalidate(),
    setMotion(callback) {motion=callback;request()},
    frameTrack(track) {activeTrack=track;terrainView('robot')},
    scene(id,image) {style=id; if(image)bg.setImage(image);else bg.change(id);lights();invalidate(true)},
    rotate(on){orbit.autoRotate=on;invalidate()},
    home(){terrainView('robot')},
    mode(pan){
      orbit.mouseButtons.LEFT=pan?T.MOUSE.PAN:T.MOUSE.ROTATE
      orbit.mouseButtons.RIGHT=pan?T.MOUSE.ROTATE:T.MOUSE.PAN
      orbit.touches.ONE=pan?T.TOUCH.PAN:T.TOUCH.ROTATE
      canvas.classList.toggle('panning',pan)
    },
    zoom(factor){autoFrame=false;orbit.dollyIn(factor);orbit.update()},
    screenshot(filename) {
      paint()
      let output=canvas
      const labels=document.getElementById('dimensions')
      if(!labels.hidden){
        output=document.createElement('canvas')
        output.width=canvas.width;output.height=canvas.height
        const ctx=output.getContext('2d')
        ctx.drawImage(canvas,0,0);ctx.drawImage(labels,0,0,canvas.width,canvas.height)
      }
      output.toBlob(blob=>{
        if(!blob)return
        const a=document.createElement('a')
        a.href=URL.createObjectURL(blob);a.download=filename+'.png';a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),3000)
      },'image/png')
    }
  }
}
