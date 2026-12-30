import {Raycaster,Vector2,Vector3,Plane} from 'three'

const position=frame=>new Vector3().setFromMatrixPosition(frame.matrixWorld)

// Measure the angular motion in the plane normal to the actual joint axis.
// Near an edge-on view this plane is poorly conditioned, so project the
// tangent instead. A prismatic joint always follows its projected axis.
function dragMapping(entry,point,camera,rect,ray){
  const pivot=position(entry.frame)
  const axis=entry.axis.clone().transformDirection(entry.frame.matrixWorld)
  const project=p=>{
    const n=p.clone().project(camera)
    return new Vector2(n.x*rect.width/2,-n.y*rect.height/2)
  }
  const radius=point.clone().sub(pivot)
  radius.addScaledVector(axis,-radius.dot(axis))
  const plane=new Plane().setFromNormalAndCoplanarPoint(axis,point)
  const center=point.clone().sub(radius)
  const radiusPx=project(point).distanceTo(project(center))
  if(entry.angular&&radiusPx>18&&Math.abs(axis.dot(ray.direction))>.28){
    let last=radius.normalize()
    return ray=>{
      const hit=ray.intersectPlane(plane,new Vector3())
      if(!hit||project(hit).distanceTo(project(center))<7)return 0
      const next=hit.sub(center).normalize()
      const angle=Math.atan2(axis.dot(new Vector3().crossVectors(last,next)),last.dot(next))
      last=next
      return angle
    }
  }
  const tangent=entry.angular?new Vector3().crossVectors(axis,radius):axis
  const projected=project(point.clone().addScaledVector(tangent,.001)).sub(project(point)).multiplyScalar(1000)
  const pixelsPerMetre=rect.height*camera.projectionMatrix.elements[5]/(-2*point.clone().applyMatrix4(camera.matrixWorldInverse).z)
  const minimum=entry.angular?40:pixelsPerMetre*.18
  if(projected.length()<minimum){
    // The axis points at the viewer or the user grabbed right on the pivot.
    projected.set(entry.angular?120:pixelsPerMetre,0)
  }
  return (ray,delta)=>delta.dot(projected)/projected.lengthSq()
}

export function linkDrag(canvas,camera,orbit,callbacks,redraw){
  const ray=new Raycaster()
  let model,inspection,drag,emptyPress,selected=-1
  function pointerRay(e,rect){
    ray.setFromCamera(new Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),camera)
    return ray.ray
  }
  function choose(index){
    if(!inspection)return
    selected=index
    inspection.highlightLink(index)
    const available=[]
    if(index>=0){
      const {frames,axes}=model.inspection
      // Gripping a fixed end effector moves its nearest controllable parent.
      for(let i=index;frames[i]&&!available.length;i=frames[i].userData.parentIndex){
        available.push(...axes.filter(entry=>entry.linkIndex===i&&entry.ratio!==0))
      }
    }
    const entry=callbacks.select(index,available)
    redraw()
    return entry
  }
  function release(undo=false){
    if(!drag)return
    const old=drag
    drag=null
    orbit.enabled=true
    canvas.classList.remove('drag-joint')
    if(canvas.hasPointerCapture(old.id))canvas.releasePointerCapture(old.id)
    if(undo)callbacks.change(old.entry.joint,old.initial)
  }
  canvas.addEventListener('pointerdown',e=>{
    emptyPress=null
    if(drag){release();return}
    if(!inspection||!e.isPrimary||e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||canvas.classList.contains('panning'))return
    const rect=canvas.getBoundingClientRect()
    pointerRay(e,rect)
    const hit=inspection.pick(ray)
    const index=hit?.object.userData.linkIndex??-1
    if(index<0){
      if(selected>=0)emptyPress={id:e.pointerId,x:e.clientX,y:e.clientY}
      return
    }
    const entry=choose(index)
    if(!entry)return
    e.stopImmediatePropagation()
    e.preventDefault()
    callbacks.begin()
    orbit.enabled=false
    canvas.setPointerCapture(e.pointerId)
    const initial=entry.joint.value
    drag={id:e.pointerId,entry,initial,rect,last:new Vector2(e.clientX,e.clientY),
      map:dragMapping(entry,hit.point,camera,rect,ray.ray)}
  },true)
  canvas.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return
    const {entry,rect,last,map}=drag
    const delta=new Vector2(e.clientX,e.clientY).sub(last)
    if(!drag.moved&&delta.length()<3)return
    drag.moved=true
    canvas.classList.add('drag-joint')
    last.set(e.clientX,e.clientY)
    const change=map(pointerRay(e,rect),delta)/(entry.ratio??1)
    if(Number.isFinite(change)&&change!==0)callbacks.change(entry.joint,entry.joint.value+change)
  },true)
  for(const event of ['pointerup','pointercancel','lostpointercapture']){
    canvas.addEventListener(event,e=>{
      if(emptyPress?.id===e.pointerId){
        if(event==='pointerup'&&Math.hypot(e.clientX-emptyPress.x,e.clientY-emptyPress.y)<3)choose(-1)
        emptyPress=null
      }
      if(drag?.id===e.pointerId)release()
    },true)
  }
  canvas.addEventListener('dblclick',e=>{
    if(selected>=0&&!e.shiftKey)e.stopImmediatePropagation()
  },true)
  window.addEventListener('blur',()=>release())
  window.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.target.matches('input,select')||document.querySelector('dialog[open]'))return
    if(drag)release(true)
    else if(selected>=0)choose(-1)
  })
  return {
    bind(next,overlay){
      release();emptyPress=null;model=next;inspection=overlay;choose(-1)
    },
    select(index){release();choose(index)}
  }
}
