import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {groundSampler} from '../src/ground.js'
import * as T from 'three'

// Check both triangles of each height field cell against a geometric raycast.
const field=new T.Mesh(new T.PlaneGeometry(5,4,7,6))
const vertices=field.geometry.attributes.position
for(let i=0;i<vertices.count;i++)vertices.setZ(i,Math.sin(i))
field.rotation.z=.6;field.position.set(2,4,.7)
field.updateMatrixWorld(true)
const sample=groundSampler([field],-3)
for(let x=0;x<4;x+=.19)for(let y=1;y<7;y+=.23){
  const ray=new T.Raycaster(new T.Vector3(x,y,4),new T.Vector3(0,0,-1))
  const z=ray.intersectObject(field)[0]?.point.z??-3
  assert.ok(Math.abs(sample(x,y,4)-z)<1e-6)
}
const boxes=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),2)
boxes.setMatrixAt(0,new T.Matrix4().makeTranslation(0,0,.5))
boxes.setMatrixAt(1,new T.Matrix4().makeTranslation(0,0,2.5))
const surface=groundSampler([boxes],-.6)
assert.equal(surface(0,0,1.2),1)
assert.equal(surface(0,0,4),3)
assert.equal(surface(2,0,4),-.6)
const out=fileURLToPath(new URL('../test-results/',import.meta.url))
await mkdir(out,{recursive:true})
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:1440,height:900}})
page.setDefaultTimeout(12000)
const errors=[]
page.on('pageerror',err=>errors.push(err.message))
page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
const $=s=>page.locator(s)
async function done(){
  await $('#busy').waitFor({state:'hidden'})
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  assert.deepEqual(errors,[])
}
const click=async s=>{await $(s).click();await done()}
const shot=async name=>{await page.mouse.move(3,5);await page.screenshot({path:out+name+'.png'})}
const value=()=>$('#measureValue').textContent()
try{
  await page.goto(new URL('../index.html',import.meta.url).href)
  await done()
  await click('#avatar')
  await shot('avatars')
  await $('#avatarList button').first().click()
  await page.reload()
  await done()
  assert.equal(await $('#avatarList button').first().getAttribute('aria-pressed'),'true')
  await click('#treeToggle')
  assert.equal(await $('.link-name').count(),17)
  await $('.branch-arrow').first().click()
  assert.equal(await $('.link-name:visible').count(),1)
  await $('.branch-arrow').first().click()
  await $('.link-name').first().click()
  await $('.link-name').nth(4).click()
  await done()
  console.log('Go2',await $('#measureNames').textContent(),await value())
  await shot('measure')
  const download=page.waitForEvent('download')
  await click('#shot')
  const png=await download
  await png.saveAs(out+'measure-export.png')
  const baseDistance=await value()
  assert.equal(await $('#linkName').innerText(),'FL_foot')
  assert.equal(await $('#linkJoint').innerText(),'FL_calf_joint')
  const restAngle=await $('#linkValue').innerText()
  await click('[data-tab=articulation]')
  await $('#scrub').fill('25');await done()
  assert.notEqual(await value(),baseDistance)
  assert.notEqual(await $('#linkValue').innerText(),restAngle)
  await click('#resetPose')
  await click('#heightToggle')
  assert.equal(await $('#heights input:checked').count(),12)
  await shot('heights')
  await click('#noHeights')
  assert.ok(await $('#readout').isHidden())
  await $('.height-row').nth(3).click();await done()
  await shot('single-height')
  const flatHeight=await value()
  await click('[data-tab=scene]')
  await $('#terrain').selectOption('gap');await done()
  assert.equal(await value(),flatHeight)
  await $('#terrain').selectOption('scene');await done()
  await $('#place').selectOption('2');await done()
  // The spawn point precedes the rough patch by one metre.
  assert.equal(await value(),flatHeight)
  await $('#terrain').selectOption('flat');await done()
  await page.setInputFiles('#files',{name:'ruler.urdf',mimeType:'text/xml',buffer:Buffer.from(`<robot name="标尺">
  <link name="base"><visual><geometry><box size=".2 .2 .2"/></geometry></visual></link>
  <link name="arm"><visual><geometry><sphere radius=".05"/></geometry></visual></link>
  <link name="probe"/>
  <joint name="high_probe" type="fixed"><parent link="base"/><child link="probe"/><origin xyz="1.35 0 .6"/></joint>
  <joint name="lift" type="prismatic"><parent link="base"/><child link="arm"/>
   <origin xyz=".3 0 .4"/><axis xyz="0 0 1"/><limit lower="0" upper=".5"/></joint></robot>`)})
  await done()
  assert.ok(await $('#readout').isHidden())
  await click('#distanceToggle')
  assert.equal(await value(),'0.5000 m')
  await $('#lengthUnit').selectOption('mm');await done()
  assert.equal(await value(),'500.0 mm')
  await click('[data-tab=articulation]')
  await $('.joint input[type=number]').fill('0.2');await done()
  assert.equal(await value(),'670.8 mm')
  await click('#heightToggle')
  assert.equal(await value(),'700.0 mm')
  await click('[data-tab=scene]')
  await $('#terrain').selectOption('climb');await done()
  assert.equal(await $('.height-row:has-text("high_probe") output').textContent(),'400.0 mm')
  await $('#terrain').selectOption('flat');await done()
  assert.equal(await $('.height-row:has-text("high_probe") output').textContent(),'700.0 mm')
  await click('#expand')
  await click('#treeToggle')
  assert.ok(await $('#structure').isVisible())
  await click('#closePanel');await click('#expand')
  await page.setViewportSize({width:390,height:844})
  await done()
  await shot('measure-mobile')
  await click('#distanceToggle')
  await click('#closePanel')
  await shot('distance-mobile')
  await click('#stopMeasure')
  assert.ok(await $('#dimensions').isHidden())
  console.log('Structure, avatars, distances, height, playback, mobile and fullscreen passed')
}finally{console.log(errors);await browser.close()}
