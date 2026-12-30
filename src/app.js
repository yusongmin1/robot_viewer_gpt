import {measurements} from './measure.js'
import rose from '../assets/avatars/rose.webp'
import mint from '../assets/avatars/mint.webp'
import pixel from '../assets/avatars/pixel.webp'
import {
  ListTree,Ruler,ArrowDownToLine,
  createElement,CircleHelp,Camera,Upload,SlidersHorizontal,ChevronDown,Box,Waypoints,Orbit,Hand,ZoomIn,ZoomOut,
  Scan,Rotate3d,Maximize,CircleAlert,X,Layers3,RotateCcw,ImagePlus,Sun,Play,FolderUp,FileCode2,FolderInput,
  Files,FolderOpen,Check,Grid3X3,Eclipse,Waves,Axis3D,Cuboid,Pause,Minimize,Eye,Boxes,MoveDiagonal,Target
} from 'lucide'
import {readFiles,dropped,selected,sampleFiles,parseXML,candidates,basename} from './files.js'
import {loadMJCF} from './mjcf.js'
import {loadURDF} from './urdf.js'
import {createViewer} from './viewer.js'
import {styles,thumbnail} from './environment.js'

const $=id=>document.getElementById(id)
const icons={ListTree,Ruler,ArrowDownToLine,CircleHelp,Camera,Upload,SlidersHorizontal,ChevronDown,Box,Waypoints,Orbit,Hand,ZoomIn,ZoomOut,
  Scan,Rotate3d,Maximize,CircleAlert,X,Layers3,RotateCcw,ImagePlus,Sun,Play,FolderUp,FileCode2,FolderInput,
  Files,FolderOpen,Check,Grid3X3,Eclipse,Waves,Axis3D,Cuboid,Pause,Minimize,Eye,Boxes,MoveDiagonal,Target}
const icon=name=>createElement(icons[name],{'aria-hidden':'true'})
document.querySelectorAll('[data-i]').forEach(el=>el.replaceWith(icon(el.dataset.i)))
document.querySelectorAll('[data-tip]').forEach(el=>el.setAttribute('aria-label',el.dataset.tip))
const pressed=(el,state)=>el.setAttribute('aria-pressed',String(state))
function el(tag,text,className) {
  const element=document.createElement(tag)
  if(text)element.textContent=text
  if(className)element.className=className
  return element
}
let viewer,model,library=null,active=null,job=0,loading=false
function notify(text) {
  $('notice').querySelector('span').textContent=text
  $('notice').hidden=false
}
$('notice').querySelector('button').onclick=()=>$('notice').hidden=true
function busy(message){
  loading=!!message
  $('busy').hidden=!message
  $('busy').querySelector('span').textContent=message||''
  $('shot').disabled=!model
  $('status').textContent=message?'正在加载':model?'已加载':'等待导入'
  $('status').parentNode.classList.toggle('ready',!message && !!model)
}
function dialog(id,title) {
  const modal=$('modal')
  if (modal.parentNode!==document.body) document.body.append(modal)
  for(const section of modal.querySelectorAll('section'))section.hidden=section.id!==id
  $('modalTitle').textContent=title
  if (!modal.open)modal.showModal()
}
$('close').onclick=()=>$('modal').close()
$('modal').addEventListener('click',event=>{if(event.target===$('modal'))$('modal').close()})
$('import').onclick=$('add').onclick=()=>dialog('picker','导入模型')
$('help').onclick=()=>dialog('guide','使用帮助')
$('avatar').onclick=()=>dialog('avatars','选择 GPT 龙娘头像')
const avatars=[['白玫瑰',rose],['薄荷眨眼',mint],['像素龙娘',pixel]]
function applyAvatar(index){
  $('avatar').firstElementChild.src=avatars[index][1]
  Array.from($('avatarList').children).forEach((btn,i)=>pressed(btn,i===index))
}
avatars.forEach(([name,url],i)=>{
  const button=el('button'),img=el('img')
  img.src=url;img.alt=''
  button.append(img,el('span',name))
  button.onclick=()=>{
    applyAvatar(i)
    try{localStorage.setItem('roboview.avatar',String(i))}catch{}
    $('modal').close()
  }
  $('avatarList').append(button)
})
let saved
try{saved=localStorage.getItem('roboview.avatar')}catch{}
applyAvatar(saved && avatars[Number(saved)]?Number(saved):1)
$('licensesButton').onclick=()=>{
  $('legal').querySelector('pre').textContent=$('licenses').textContent
  dialog('legal','第三方许可')
}

const layerState={visual:true,collision:false,frames:false,jointAxes:false,com:false,inertia:false}
const layerButtons=document.querySelectorAll('#inspectionTools [data-layer]')
const layerTips={
  visual:['模型外观与倒影'],
  collision:['青色碰撞几何，关闭外观可单独查看','未找到可用的碰撞几何'],
  frames:['连杆坐标系，红 X、绿 Y、蓝 Z','没有可显示的连杆坐标系'],
  jointAxes:['橙色关节轴，单箭头表示旋转轴，双箭头表示滑动方向','没有旋转或滑动关节'],
  com:['黄点表示连杆质心，黄黑圆标表示按有效质量计算的总质心','没有正质量的连杆'],
  inertia:['等效惯量盒，中心位于连杆质心，方向沿惯性主轴','没有可生成惯量盒的有效质量和惯性张量']
}
$('inertiaLink').onchange=refreshLayers
function refreshLayers(){
  $('boxLegend').hidden=!layerState.inertia
  layerState.inertiaLink=Number($('inertiaLink').value)
  $('inertiaLink').title=$('inertiaLink').selectedOptions[0]?.title||''
  for(const button of layerButtons)pressed(button,layerState[button.dataset.layer])
  $('massLegend').hidden=!layerState.com
  viewer.setInspection(layerState)
}
for(const button of layerButtons)button.onclick=()=>{
  const key=button.dataset.layer
  layerState[key]=!layerState[key]
  refreshLayers()
}
function setupInspection(stats){
  for(const button of layerButtons){
    const key=button.dataset.layer,count=stats[key]
    button.dataset.count=count
    button.disabled=!count
    if(!count)layerState[key]=false
    button.title=count?layerTips[key][0]+(key==='visual'?'':' · '+count+' 个'):layerTips[key][1]
    if(key==='collision' && stats.missing.length)
      button.title+='\n'+stats.missing.length+' 个碰撞资源加载失败 · '+stats.missing[0]
  }
  const all=new Option('全部连杆','-1')
  all.title='显示全部惯量盒，切换连杆可单独查看'
  $('inertiaLink').replaceChildren(all,...stats.boxes.map(({name,halfSize,mass},i)=>{
    const option=new Option(name,String(i))
    const dimensions=halfSize.toArray().map(v=>(2000*v).toFixed(2)).join(' × ')
    option.title=name+' · '+Number(mass.toPrecision(6))+' kg · 盒边长 '+dimensions+' mm'
    return option
  }))
  if(!layerState.collision)layerState.visual=true
  $('linkMarker').hidden=stats.com<=1
  $('massValue').textContent=Number(stats.mass.toPrecision(6))+' kg'
  $('inspectionTools').hidden=false
  refreshLayers()
}

function showModels(){
  const list=$('modelList')
  list.replaceChildren()
  function add(path,type,isCurrent,onClick) {
    const button=el('button')
    button.append(icon(isCurrent?'Check':'Box'),el('span',path),el('small',type))
    button.setAttribute('aria-current',String(isCurrent))
    button.onclick=()=>{$('modal').close();if(!isCurrent)onClick()}
    list.append(button)
  }
  for (const path of library?.paths || []) {
    const kind=library.types.get(path)
    add(path,kind,active===path,()=>openModels(library,path))
  }
  add('Unitree Go2','内置示例',active===null,()=>openModels(null))
  dialog('library','切换模型')
}
$('count').onclick=$('switchModel').onclick=$('fileStatus').onclick=showModels
const yieldPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))

async function loadFiles(itemsPromise) {
  const id=++job
  $('modal').close()
  $('inspector').classList.remove('open')
  $('notice').hidden=true
  busy('正在查找模型…')
  try{
    const items=await itemsPromise
    const files=await readFiles(items)
    if(id!==job)return
    const types=new Map()
    const paths=candidates(files).filter(key=>{
      try {
        const root=parseXML(files.get(key))
        if(root.tagName==='robot' && root.querySelector('link'))types.set(key,'URDF')
        if(root.tagName==='mujoco' && root.querySelector('worldbody,include'))types.set(key,'MJCF')
      } catch(err) { if(files.size===1)throw err }
      return types.has(key)
    })
    if(!paths.length) throw new Error('未找到有效模型，文件中需要有 URDF 的 robot 或 MuJoCo 的 worldbody。')
    await openModels({files,paths,types})
  }catch(err){if(id===job){busy();notify(err.message || String(err))}}
}
async function openModels(folder,path=null) {
  const id=++job
  $('notice').hidden=true
  $('notice').querySelector('span').textContent=''
  $('inspector').classList.remove('open')
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
  $('viewport').classList.remove('focus')
  fullscreenState()
  pause()
  const choices=path?[path]:folder?.paths||['go2.xml']
  let firstFailure
  for (const name of choices) {
    busy(folder?'正在解析 '+basename(name)+'…':'正在加载 Go2…')
    await yieldPaint()
    if (job!==id) return
    let candidate
    try {
      const files=folder?.files||sampleFiles(),root=parseXML(files.get(name))
      candidate=root.tagName==='robot'?await loadURDF(files,name,root):await loadMJCF(files,name)
      if(job!==id){candidate.dispose();return}
      setupInspection(viewer.setRobot(candidate))
      measure.bind(candidate)
    }catch(err) {
      candidate?.dispose()
      if(job!==id)return
      firstFailure??=err.message||String(err)
      continue
    }
    model=candidate
    if (folder)library=folder
    active=folder?name:null
    $('robotName').textContent=model.name
    $('switchModel').title=model.name+' · 切换模型'
    $('format').textContent=model.format
    $('count').hidden=!folder || folder.paths.length<2
    if (folder) $('count').textContent='切换模型 · '+folder.paths.length
    $('links').textContent=model.links+' 个连杆'
    $('joints').textContent=model.joints.length+' 个关节'
    $('fileStatus').querySelector('span').textContent=basename(name)
    $('fileStatus').title=name+' · 切换模型'
    $('modelInfo').hidden=false
    $('motion').hidden=!model.pose
    auto(false);setMode(false)
    buildJoints()
    busy()
    return
  }
  if(job===id) {
    busy()
    notify((choices.length>1?'目录中的模型都未能载入。'+basename(choices[0])+' · ':'')+firstFailure)
  }
}

// DataTransfer must be read synchronously in the drop event; directory traversal is async.
let dragDepth=0
const dragging=e=>e.dataTransfer?.types.includes('Files')
function hideOverlay(){dragDepth=0;$('dropOverlay').hidden=true}
window.addEventListener('dragenter',e=>{
  if(!dragging(e))return
  e.preventDefault()
  if($('modal').open)$('modal').close()
  if(++dragDepth===1) {
    const container=document.fullscreenElement||document.body
    container.append($('dropOverlay'))
    $('dropOverlay').hidden=false
  }
})
window.addEventListener('dragover',e=>{
  if(dragging(e)){e.preventDefault();e.dataTransfer.dropEffect='copy'}
})
window.addEventListener('dragleave',e=>{
  if (dragging(e) && --dragDepth<=0)hideOverlay()
})
window.addEventListener('dragend',hideOverlay)
window.addEventListener('drop',e=>{
  e.preventDefault();hideOverlay()
  if(dragging(e))loadFiles(dropped(e.dataTransfer))
})
$('chooseFiles').onclick=()=>$('files').click()
$('chooseFolder').onclick=$('dropFolder').onclick=()=>$('folder').click()
for(const input of [$('files'),$('folder')]) input.onchange=()=>{
  if(input.files.length)loadFiles(selected(input.files))
  input.value=''
}

const tabs=[...document.querySelectorAll('[data-tab]')]
const panel=$('inspector')
let previousTab=tabs[0]
function panelStatus(){
  pressed($('treeToggle'),!$('structure').hidden&&panel.getClientRects().length>0)
}
for (const button of tabs) button.onclick=()=>{
  if(button.dataset.tab!=='structure')previousTab=button
  for(const other of tabs){pressed(other,other===button);$(other.dataset.tab).hidden=other!==button}
  panelStatus()
}
function openTree(){
  panel.classList.add('open')
  document.querySelector('[data-tab=structure]').click()
}
function closePanel(){panel.classList.remove('open');panelStatus()}
const measure=measurements(openTree,()=>viewer.redraw(),i=>viewer.selectLink(i))
$('treeToggle').onclick=()=>{
  if($('structure').hidden||!panel.getClientRects().length)openTree()
  else{previousTab.click();closePanel()}
}
$('togglePanel').onclick=()=>{panel.classList.toggle('open');panelStatus()}
$('closePanel').onclick=closePanel
$('view').addEventListener('pointerdown',closePanel)
window.addEventListener('resize',panelStatus)

function sliderFill(input) {
  const fraction=(input.valueAsNumber-Number(input.min))/(Number(input.max)-Number(input.min))
  input.style.setProperty('--fill',fraction*100+'%')
}
const options=[
  ['grid','Grid3X3','地面网格',true],['shadows','Eclipse','实时阴影',true],
  ['mirror','Waves','地面倒影',true],['axes','Axis3D','世界坐标轴',false],['wire','Cuboid','线框模式',false]
]
const switches={}
for(const [key,symbol,name,initial] of options){
  const label=el('label'),checkbox=el('input')
  checkbox.type='checkbox';checkbox.checked=initial;checkbox.id=key;checkbox.setAttribute('role','switch')
  checkbox.onchange=()=>viewer.configure({[key]:checkbox.checked})
  switches[key]=checkbox
  label.append(icon(symbol),name,checkbox)
  $('switches').append(label)
}
const presets=styles.map(({name},i)=>{
  const button=el('button',null,'preset'),img=el('canvas'),thumb=el('div',null,'thumb')
  thumbnail(img,i)
  thumb.append(img,icon('Check'))
  button.append(thumb,el('span',name))
  button.onclick=()=>applyStyle(i)
  $('presets').append(button)
  return button
})
function applyStyle(id,image){
  presets.forEach((button,i)=>pressed(button,id===i))
  pressed($('image'),id===4)
  $('image').querySelector('span').textContent=id===4?'更换背景图片':'自定义背景'
  $('viewport').classList.toggle('light-style',id===2)
  $('viewport').classList.toggle('photo-style',id===4)
  switches.grid.checked=styles[id]?.grid||false
  switches.mirror.disabled=id===4
  viewer.scene(id,image)
  viewer.configure({grid:switches.grid.checked})
}
$('image').onclick=()=>$('imageInput').click()
$('imageInput').onchange=async e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  const url=URL.createObjectURL(file)
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    applyStyle(4,img)
  }catch{notify('无法读取图片，请选择 PNG、JPEG 或 WebP 图片。')}
  finally{URL.revokeObjectURL(url)}
}
$('light').oninput=()=>{
  const input=$('light')
  $('lightValue').textContent=input.value+'%'
  sliderFill(input)
  viewer.configure({brightness:input.valueAsNumber})
}
const terrainViews=[...$('terrainViews').querySelectorAll('button')]
function markTerrainView(mode){
  for(const button of terrainViews) pressed(button,button.dataset.view===mode)
}
for(const button of terrainViews) button.onclick=()=>{
  auto(false)
  viewer.terrainView(button.dataset.view)
}
let terrainId='flat'
$('terrain').onchange=()=>{
  const id=$('terrain').value
  try{
    auto(false)
    const locations=viewer.setTerrain(id)
    terrainId=id
    $('viewport').classList.toggle('has-terrain',id!=='flat')
    $('placeLabel').textContent=id==='scene'?'区域':'难度'
    $('place').replaceChildren(...locations.map((name,i)=>new Option(name,String(i))))
    $('placeRow').hidden=!locations.length
    $('terrainViews').hidden=id==='flat'
  }catch(error){
    $('terrain').value=terrainId
    notify('地形加载失败。'+error.message)
  }
}
$('place').onchange=()=>{
  auto(false)
  viewer.setLocation($('place').selectedIndex)
}
$('reset').onclick=()=>{
  const defaults={}
  for(const [key,,,init] of options) defaults[key]=switches[key].checked=init
  $('light').value=100;$('light').oninput()
  viewer.configure(defaults);applyStyle(0)
  if(terrainId!=='flat'){$('terrain').value='flat';$('terrain').onchange()}
}

// Keep the model in radians and metres. Switching units only changes the controls.
const units={
  deg:{suffix:'°',factor:180/Math.PI,precision:3,increment:1},
  rad:{suffix:'rad',factor:1,precision:6,increment:.01},
  m:{suffix:'m',factor:1,precision:6,increment:.001}
}
let angleUnit='deg',sliders=[],playing=false,trackMode=false
let currentLink=-1,drivers=[],activeDriver
const jointTypes={hinge:'旋转',revolute:'旋转',continuous:'连续旋转',prismatic:'滑动',slide:'滑动',ball:'球形',free:'自由',fixed:'固定'}
function updateLinkValue(){
  if(!activeDriver)return
  const {joint}=activeDriver
  const unit=units[joint.angular?angleUnit:'m']
  const fmt=v=>formatValue(v*unit.factor,unit)
  $('linkValue').textContent=fmt(joint.value)+' '+unit.suffix
  $('linkLimits').textContent='范围 '+fmt(joint.min)+' ～ '+fmt(joint.max)+' '+unit.suffix
}
function markSlider(scroll=false){
  for(const {joint,range} of sliders){
    const match=joint===activeDriver?.joint
    const row=range.closest('.joint')
    row.classList.toggle('selected-joint',match)
    if(match&&scroll&&!$('articulation').hidden)row.scrollIntoView({block:'nearest'})
  }
}
function selectLink(index,entries){
  document.querySelector('.tree-row.selected-link')?.classList.remove('selected-link')
  const same=index===currentLink
  currentLink=index;drivers=entries
  activeDriver=same&&entries.includes(activeDriver)?activeDriver:entries[0]
  $('linkInfo').hidden=index<0
  markSlider(true)
  if(index<0)return
  document.querySelector('.tree-row[data-link-index="'+index+'"]')?.classList.add('selected-link')
  const {frames,masses,anchors}=model.inspection
  const link=frames[index],parent=frames[link.userData.parentIndex]
  const inertial=masses.find(m=>m.linkIndex===index)
  const anchor=anchors.find(a=>a.linkIndex===index)
  const text=(id,value)=>{$(id).textContent=$(id).title=value}
  text('linkName',link.name)
  text('linkParent',parent?'父连杆  '+parent.name:'根连杆')
  text('linkMass',inertial?Number(inertial.mass.toPrecision(6))+' kg':'无独立质量数据')
  const multiple=entries.length>1
  $('linkDriver').hidden=!multiple
  $('linkJoint').hidden=multiple
  $('linkDriver').replaceChildren(...entries.map(({joint},i)=>new Option(joint.name,String(i))))
  $('linkDriver').selectedIndex=entries.indexOf(activeDriver)
  if(activeDriver){
    const {joint,linkIndex,ratio}=activeDriver
    const prefix=linkIndex!==index?'上级':ratio!=null&&anchor?.name!==joint.name?'联动':''
    text('linkType',prefix+(joint.angular?'旋转':'滑动'))
    text('linkJoint',joint.name)
    updateLinkValue()
  }else{
    text('linkType',jointTypes[anchor?.type]||(parent?'固定':'基座'))
    text('linkJoint',anchor?.name||'')
    $('linkValue').textContent=''
    $('linkLimits').textContent='无可拖动关节'
  }
  return activeDriver
}
$('linkDriver').onchange=()=>{
  activeDriver=drivers[$('linkDriver').selectedIndex]
  $('linkType').textContent=activeDriver.joint.angular?'旋转':'滑动'
  markSlider(true);updateLinkValue()
}
$('closeLink').onclick=()=>viewer.selectLink(-1)
const linkCallbacks={
  select:selectLink,
  begin(){document.activeElement?.blur();pause();auto(false);closePanel()},
  change(joint,value){
    const control=sliders.find(c=>c.joint===joint)
    if(control)setJoint(control,value*control.unit.factor)
  }
}
const unitButtons=[...$('angleUnits').querySelectorAll('button')]
for(const button of unitButtons) button.onclick=()=>{
  angleUnit=button.dataset.unit
  for(const option of unitButtons) pressed(option,option===button)
  for(const control of sliders) if(control.joint.angular) configureUnit(control)
}
function formatValue(value,unit) {
  return String(Number(value.toFixed(unit.precision)))
}
function configureUnit(control) {
  const {joint,range,field,suffix}=control
  const unit=control.unit=units[joint.angular?angleUnit:'m']
  suffix.textContent=unit.suffix
  range.min=joint.min*unit.factor
  range.max=joint.max*unit.factor
  field.min=formatValue(Number(range.min),unit)
  field.max=formatValue(Number(range.max),unit)
  field.title=range.title=field.min+' ～ '+field.max+' '+unit.suffix
  field.setAttribute('aria-label',joint.name+' 数值（'+unit.suffix+'）')
  syncJoint(control)
}
function syncJoint({joint,range,field,unit},editing=false) {
  const value=joint.value*unit.factor
  const display=formatValue(value,unit)
  if(!editing) field.value=display
  range.value=value
  range.setAttribute('aria-valuetext',display+' '+unit.suffix)
  sliderFill(range)
  if(joint===activeDriver?.joint)updateLinkValue()
}
function setJoint(control,value,editing=false) {
  if(!Number.isFinite(value))return
  const {joint,unit}=control
  pause()
  joint.set(Math.min(joint.max,Math.max(joint.min,value/unit.factor)))
  model.sync()
  viewer.updatePose(trackMode?'track':'manual')
  syncJoint(control,editing)
}
function jointControl(joint) {
  const container=el('div',null,'joint'),row=el('div',null,'joint-row')
  const name=el('span',joint.name),box=el('label',null,'joint-editor')
  const field=el('input'),suffix=el('span'),range=el('input')
  name.title=joint.name
  field.type='number';field.step='any';field.inputMode='decimal'
  range.type='range';range.step='any'
  range.setAttribute('aria-label',joint.name+' 滑动条')
  box.append(field,suffix);row.append(name,box);container.append(row,range)
  $('sliders').append(container)
  const control={joint,field,range,suffix}
  configureUnit(control)
  range.oninput=()=>setJoint(control,range.valueAsNumber)
  let beforeEdit
  field.onfocus=()=>{
    pause()
    beforeEdit=joint.value
    field.select()
  }
  // Leave partial inputs such as "-" and "0." alone until the user finishes typing.
  field.oninput=()=>setJoint(control,field.valueAsNumber,true)
  field.onblur=()=>syncJoint(control)
  field.onkeydown=e=>{
    if(e.key==='Enter' || e.key==='Escape'){
      e.preventDefault()
      if(e.key==='Escape')setJoint(control,beforeEdit*control.unit.factor)
      field.blur()
    }else if(e.key==='ArrowUp' || e.key==='ArrowDown'){
      e.preventDefault()
      const {unit}=control
      const step=e.key==='ArrowUp'?unit.increment:-unit.increment
      setJoint(control,joint.value*unit.factor+step)
    }
  }
  return control
}
function buildJoints(){
  $('sliders').replaceChildren()
  $('scrub').value=0;sliderFill($('scrub'))
  $('elapsed').textContent='0.00 s'
  trackMode=false
  $('articulation').scrollTop=0
  $('angleUnits').hidden=!model.joints.some(joint=>joint.angular)
  $('resetPose').hidden=!model.joints.length
  if(!model.joints.length)$('sliders').append(el('p','当前模型没有可调节的旋转或滑动关节。'))
  sliders=model.joints.map(jointControl)
  markSlider()
}
function syncSliders(){
  for(const control of sliders) syncJoint(control)
}
function pause(){
  if(!playing)return
  playing=false
  viewer.setMotion(null)
  $('play').replaceChildren(icon('Play'));$('play').setAttribute('aria-label','播放动作')
}
$('resetPose').onclick=()=>{
  if(!model)return
  pause();model.reset();viewer.updatePose('rest')
  if(trackMode)viewer.frameTrack(null)
  buildJoints()
}
function showFrame(index,frame=false) {
  if(!model?.pose)return
  const track=$('track').value
  model.pose(track,index)
  if(!trackMode||frame)viewer.frameTrack(model.tracks[track])
  trackMode=true;viewer.updatePose('track')
  syncSliders()
  $('scrub').value=index;sliderFill($('scrub'))
  $('elapsed').textContent=model.tracks[track].t[index].toFixed(2)+' s'
}
$('play').onclick=()=>{
  if(playing){pause();return}
  if(!model?.pose || loading)return
  playing=true
  $('play').replaceChildren(icon('Pause'));$('play').setAttribute('aria-label','暂停动作')
  let step=$('scrub').valueAsNumber
  if(step===75)step=0
  showFrame(step)
  let prev=performance.now()
  viewer.setMotion(time=>{
    step+=(time-prev)*Number($('speed').value)*.05;prev=time
    const index=Math.min(75,Math.max(0,Math.floor(step)))
    if($('scrub').valueAsNumber!==index)showFrame(index)
    if(index>=75)pause()
  })
}
$('scrub').oninput=e=>{pause();showFrame(e.target.valueAsNumber)}
$('track').onchange=()=>{pause();showFrame(0,true)}

function setMode(pan){
  viewer.mode(pan);pressed($('pan'),pan);pressed($('orbit'),!pan)
  $('leftHint').textContent=pan?'左键平移':'拖连杆调关节 · 拖空白旋转'
  $('rightHint').textContent=pan?'右键旋转':'右键平移'
  $('touchHint').textContent=(pan?'单指平移':'单指旋转')+' · 双指平移或缩放'
}
function auto(on){pressed($('auto'),on);viewer.rotate(on)}
$('auto').onclick=()=>auto($('auto').getAttribute('aria-pressed')!=='true')
$('orbit').onclick=()=>setMode(false)
$('pan').onclick=()=>setMode(true)
$('home').onclick=$('view').ondblclick=()=>{auto(false);viewer.home()}
$('zoomIn').onclick=()=>viewer.zoom(.82)
$('zoomOut').onclick=()=>viewer.zoom(1/.82)
$('shot').onclick=()=>{if(model)viewer.screenshot(model.name.replace(/[^\p{L}\p{N}._-]+/gu,'-'))}
function fullscreenState(){
  const full=!!document.fullscreenElement||$('viewport').classList.contains('focus')
  const host=full?$('viewport'):document.querySelector('main')
  if(panel.parentNode!==host){host.append(panel);closePanel()}
  panelStatus()
  $('expand').replaceChildren(icon(full?'Minimize':'Maximize'))
  $('expand').dataset.tip=full?'退出全屏':'全屏视图'
  $('expand').setAttribute('aria-label',$('expand').dataset.tip)
}
document.addEventListener('fullscreenchange',fullscreenState)
$('expand').onclick=async()=>{
  if (document.fullscreenElement)await document.exitFullscreen()
  else if ($('viewport').classList.contains('focus'))$('viewport').classList.remove('focus')
  else try{await $('viewport').requestFullscreen()}catch{$('viewport').classList.add('focus')}
  fullscreenState()
}
window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.target.matches?.('input[type=number]')||$('modal').open||e.ctrlKey||e.metaKey||e.altKey)return
  if(e.key==='Escape'){$('viewport').classList.remove('focus');closePanel();fullscreenState()}
  if(e.key.toLowerCase()==='f')$('home').click()
})

try{
  viewer=createViewer($('view'),$('gizmo'),markTerrainView,measure,linkCallbacks)
  applyStyle(0)
  await openModels(null)
}catch(err){
  busy()
  notify('三维视窗启动失败，请使用已开启 WebGL 2 的现代浏览器。'+err.message)
  console.error(err)
}
