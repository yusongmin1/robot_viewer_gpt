import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const out=fileURLToPath(new URL('../test-results/',import.meta.url))
await mkdir(out,{recursive:true})
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:1366,height:768}})
page.setDefaultTimeout(10000)
const errors=[]
page.on('pageerror',err=>{console.log(err.message);errors.push(err.message)})
const $=s=>page.locator(s)
const draw=async()=>{
  await $('#busy').waitFor({state:'hidden'})
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  assert.deepEqual(errors,[])
}
const shot=async name=>{await draw();await page.screenshot({path:out+name+'.png'})}
const drag=async (x,y,dx,dy,esc=false)=>{
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps:5})
  if(esc)await page.keyboard.press('Escape')
  await page.mouse.up()
  await draw()
}
const field=()=>$('.selected-joint input[type=number]').inputValue()
const info=()=>$('#linkInfo').innerText()
const model=async (name,xml)=>{
  await page.setInputFiles('#files',{name,mimeType:'text/xml',buffer:Buffer.from(xml)})
  await draw()
  assert.ok(await $('#linkInfo').isHidden())
}
try{
  await page.goto(new URL('../index.html',import.meta.url).href)
  await draw()
  await $('[data-tab=articulation]').click()
  const camera=()=>$('#gizmo').innerHTML()
  const before=await camera()
  await drag(549,497,43,-8)
  await shot('drag')
  console.log('Go2 calf',await info())
  assert.equal(await $('#linkName').innerText(),'FR_calf')
  assert.notEqual(await field(),'-103.132')
  assert.equal(await camera(),before)
  await $('[data-unit=rad]').click()
  assert.equal(await $('#linkValue').innerText(),await field()+' rad')
  await $('.selected-joint input[type=number]').fill('-1.4')
  assert.equal(await $('#linkValue').innerText(),'-1.4 rad')
  await $('#resetPose').click()
  await draw()
  await drag(549,497,43,-8,true)
  assert.equal(await field(),'-1.8')
  await page.mouse.click(438,288)
  console.log('Base',await info())
  assert.equal(await $('#linkName').innerText(),'base_link')
  await drag(94,292,85,35)
  assert.equal(await $('#linkName').innerText(),'base_link')
  await page.mouse.click(110,315)
  assert.ok(await $('#linkInfo').isHidden())
  assert.notEqual(await camera(),before)
  await $('#home').click()
  await $('#distanceToggle').click()
  await $('#toLink').selectOption({label:'FR_foot'})
  await draw()
  const firstDistance=await $('#measureValue').textContent()
  await drag(549,497,43,-8)
  assert.notEqual(await $('#measureValue').textContent(),firstDistance)
  await shot('drag-distance')
  await $('#stopMeasure').click()
  await $('[data-tab=articulation]').click()
  await $('#resetPose').click()
  await model('arm.urdf',`<robot name="test"><link name="base"><visual><geometry><box size=".2 .2 .1"/></geometry></visual></link>
    <link name="arm"><visual><origin xyz="0 0 .24"/><geometry><box size=".09 .09 .48"/></geometry></visual>
    <collision><origin xyz="0 0 .24"/><geometry><box size=".1 .1 .48"/></geometry></collision>
    <inertial><mass value="2.4"/><origin xyz="0 0 .23"/><inertia ixx=".05" iyy=".05" izz=".01"/></inertial></link>
    <joint name="elbow" type="revolute"><parent link="base"/><child link="arm"/><origin xyz="0 0 .05"/><axis xyz="0 1 0"/><limit lower="-.4" upper=".4"/></joint>
    </robot>`)
  await drag(525,330,190,0)
  await shot('drag-urdf')
  assert.equal(await field(),'0.4')
  assert.match(await info(),/2.4 kg/)
  await $('#resetPose').click()
  await $('[data-layer=collision]').click()
  await $('[data-layer=visual]').click()
  await draw()
  await drag(525,330,-185,0)
  assert.equal(await field(),'-0.4')
  await $('[data-layer=visual]').click()
  await $('[data-layer=collision]').click()
  await model('slide.xml',`<mujoco model="slider"><worldbody>
    <body name="slide"><joint type="slide" axis="1 0 0" name="slide_joint" range="-.2 .2" limited="true"/>
    <geom type="box" size=".15 .1 .1"/></body></worldbody></mujoco>`)
  await drag(525,391,66,5)
  assert.ok(Number(await field())>0)
  assert.equal(await $('#linkValue').innerText(),await field()+' m')
  await shot('drag-slide')
  await $('#closeLink').click()
  assert.ok(await $('#linkInfo').isHidden())
  console.log('Direct manipulation passed')
}finally{await browser.close()}
