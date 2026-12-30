import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {mkdir,stat} from 'node:fs/promises'
import {Matrix3,Matrix4,Object3D,Vector3} from 'three'
import {principalInertia,inertiaHalfSize} from '../src/inertia.js'
import {weightedCenter} from '../src/inspection.js'

// Recover a non-diagonal URDF tensor after rotating into principal coordinates.
const {moments:[a,b,c],rotation}=principalInertia([4,6,7,.42,.24,.38])
const r=new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromQuaternion(rotation))
const tensor=r.clone().multiply(new Matrix3().set(a,0,0,0,b,0,0,0,c)).multiply(r.transpose())
const expected=[4,.42,.24,.42,6,.38,.24,.38,7]
tensor.elements.forEach((n,i)=>assert.ok(Math.abs(n-expected[i])<1e-12))
assert.equal(inertiaHalfSize(1,[1,1,3]),null)
assert.ok(inertiaHalfSize(3,[13,10,5]).distanceTo(new Vector3(1,2,3))<1e-12)
// Go2 reference from mjv_updateScene, mjVIS_INERTIA with mjVIS_SCLINERTIA off.
const go2Base=inertiaHalfSize(6.921,[.107027,.0980771,.0244531])
assert.ok(go2Base.distanceTo(new Vector3(.057966,.085085,.197871))<1e-6)
const base=new Object3D(),link=new Object3D()
base.position.set(1,2,3);base.rotation.z=Math.PI/2
base.add(link);link.position.x=4
base.updateMatrixWorld(true)
assert.ok(weightedCenter([{frame:base,mass:3},{frame:link,mass:1}]).distanceTo(new Vector3(1,3,3))<1e-12)

const url=new URL('../index.html',import.meta.url)
const out=fileURLToPath(new URL('../test-results/',import.meta.url))
await mkdir(out,{recursive:true})
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
const errors=[]
try{
  const page=await browser.newPage({viewport:{width:1366,height:768}})
  page.setDefaultTimeout(12000)
  page.on('console',m=>{if(m.type()==='error'||/shader error|GL_INVALID/i.test(m.text()))errors.push(m.text().slice(0,850))})
  page.on('pageerror',e=>errors.push(e.message))
  const layer=key=>page.locator('[data-layer="'+key+'"]')
  const count=async key=>Number(await layer(key).getAttribute('data-count'))
  const painting=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  async function ready(){
    await page.locator('#busy').waitFor({state:'hidden'})
    await painting()
    assert.ok(await page.locator('#notice').isHidden(),await page.locator('#notice').innerText())
    assert.deepEqual(errors,[])
  }
  async function set(key,value){
    const btn=layer(key)
    if(await btn.getAttribute('aria-pressed')!==String(value))await btn.click()
    assert.equal(await btn.getAttribute('aria-pressed'),String(value))
    await painting()
    assert.deepEqual(errors,[])
  }
  const shot=async name=>{
    await page.mouse.move(5,5)
    await page.screenshot({path:out+name+'.png'})
  }
  const model=async (name,xml)=>{
    await page.setInputFiles('#files',{name,mimeType:'text/xml',buffer:Buffer.from(xml)})
    await ready()
  }
  await page.goto(url.href)
  await ready()
  console.log('Go2',await page.locator('[data-layer]').evaluateAll(buttons=>buttons.map(b=>b.title)),await page.locator('#massValue').textContent())
  assert.equal(await count('frames'),17)
  assert.equal(await count('jointAxes'),12)
  assert.ok(await count('collision')>=13)
  assert.ok(await count('inertia')>=13)
  assert.ok(await count('com')>=13)
  assert.equal(await page.locator('[data-layer][aria-pressed=true]').count(),1)
  assert.equal(await layer('visual').getAttribute('aria-pressed'),'true')
  for(const width of [1440,1366,1280,1220,1140,1000,900,801,800,630,390,320]){
    await page.setViewportSize({width,height:768})
    const [bar,viewport,heading,gizmo]=await Promise.all(['#inspectionTools','#viewport','#modelInfo','#gizmo'].map(id=>page.locator(id).boundingBox()))
    assert.ok(Math.abs(bar.x+bar.width/2-viewport.x-viewport.width/2)<1 && bar.x>0 && bar.y<viewport.y+125,'toolbar alignment '+width)
    assert.ok(heading.x+heading.width<bar.x||heading.y+heading.height<bar.y,'heading overlap '+width)
    assert.ok(gizmo.x>bar.x+bar.width||gizmo.y+gizmo.height<bar.y,'gizmo overlap '+width)
  }
  await page.setViewportSize({width:1366,height:768})
  await set('collision',true)
  await shot('collision-overlay')
  await set('visual',false)
  await shot('collision')
  await set('visual',true);await set('collision',false)
  await set('frames',true);await set('jointAxes',true)
  await set('com',true)
  await shot('inspection')
  await set('frames',false);await set('jointAxes',false)
  await set('inertia',true)
  await shot('mass')
  await set('com',false)
  const pick=page.locator('#inertiaLink')
  assert.equal(await pick.locator('option').count(),14)
  // Compare model pixels only, excluding the dropdown and focus ring.
  const robotPixels=()=>page.screenshot({clip:{x:225,y:200,width:620,height:440}})
  const fullModel=await robotPixels()
  await pick.selectOption({label:'base_link'})
  await painting()
  assert.match(await pick.getAttribute('title'),/6\.921 kg/)
  assert.ok(!(await robotPixels()).equals(fullModel))
  await shot('inertia-link')
  await pick.selectOption('-1')
  await painting()
  assert.ok((await robotPixels()).equals(fullModel))
  await set('visual',false)
  await shot('inertia-boxes')
  await set('com',true)
  await page.click('[data-tab=articulation]')
  await page.fill('#scrub','15')
  await painting()
  const before=await page.locator('#view').screenshot()
  await page.fill('#scrub','38')
  await painting()
  assert.notDeepEqual(await page.locator('#view').screenshot(),before)
  await shot('mass-replay')
  await set('visual',true)
  await model('arm.urdf',`<robot name="测试机械臂">
    <link name="base"><visual><geometry><box size=".4 .4 .1"/></geometry></visual>
      <collision><geometry><box size=".41 .41 .11"/></geometry></collision>
      <inertial><mass value="3"/><inertia ixx=".06" iyy=".06" izz=".08"/></inertial>
    </link>
    <link name="arm"><visual><origin xyz=".15 0 0"/><geometry><box size=".4 .1 .12"/></geometry></visual>
      <collision><origin xyz=".15 0 0"/><geometry><box size=".42 .11 .13"/></geometry></collision>
      <inertial><origin xyz=".15 0 0" rpy="0 0 .785398"/><mass value="1"/>
        <inertia ixx=".02" iyy=".02" izz=".035" ixy=".017" ixz="0" iyz="0"/></inertial>
    </link>
    <joint name="hinge" type="revolute"><parent link="base"/><child link="arm"/>
      <origin xyz="0 0 .16"/><axis xyz="0 1 0"/><limit lower="-2" upper="2"/></joint></robot>`)
  assert.equal(await count('com'),2)
  assert.equal(await count('inertia'),2)
  assert.equal(await pick.locator('option').count(),3)
  assert.equal(await count('collision'),2)
  assert.equal(await page.locator('#massValue').innerText(),'4 kg')
  await set('collision',true);await set('jointAxes',true);await set('frames',true)
  await page.fill('.joint input[type=number]','-55')
  await page.click('#home')
  await painting()
  await shot('inspection-urdf')
  await set('visual',false)
  await model('slide.xml',`<mujoco model="Hidden collider"><worldbody><body name="slide">
    <joint name="slider" type="slide" axis="1 0 0" range="-.2 .2"/>
    <inertial mass="1.5" pos="0 0 0" diaginertia=".01 .02 .02"/>
    <geom type="box" group="2" size=".1 .2 .15" contype="0" conaffinity="0"/>
    <geom type="sphere" size=".13" group="3" rgba="0 0 0 0"/>
  </body></worldbody></mujoco>`)
  assert.equal(await count('collision'),1)
  assert.equal(await count('jointAxes'),1)
  assert.equal(await page.locator('#massValue').innerText(),'1.5 kg')
  await shot('inspection-slide')
  await model('box.urdf',`<robot name="Visual only"><link name="box">
    <visual><geometry><box size=".2 .4 .5"/></geometry></visual>
    <collision><geometry><mesh filename="missing.stl"/></geometry></collision>
  </link></robot>`)
  for(const key of ['collision','inertia','com','jointAxes']){
    assert.ok(await layer(key).isDisabled())
    assert.equal(await layer(key).getAttribute('aria-pressed'),'false')
  }
  assert.match(await layer('collision').getAttribute('title'),/missing.stl/)
  assert.ok(await page.locator('#massLegend').isHidden())
  await set('visual',true)
  const go2=process.env.ROBOVIEW_GO2
  if(go2 && await stat(go2+'/urdf/go2.urdf').catch(()=>null)){
    const client=await page.context().newCDPSession(page)
    const data={items:[],files:[go2+'/urdf',go2+'/dae'],dragOperationsMask:1}
    for(const type of ['dragEnter','dragOver','drop'])
      await client.send('Input.dispatchDragEvent',{type,x:280,y:260,data})
    await ready()
    assert.equal(await page.locator('#format').innerText(),'URDF')
    assert.equal(await count('jointAxes'),12)
    assert.equal(await count('collision'),27)
    // IMU and radar both have zero mass in this URDF.
    assert.equal(await count('com'),19)
    assert.equal(await page.locator('#massValue').textContent(),'15.019 kg')
    assert.ok(await count('inertia')>=13)
    await set('frames',false);await set('collision',true);await set('jointAxes',true)
    await set('com',true)
    await shot('go2-urdf')
    console.log('Native directory drop of Go2 URDF + DAE passed')
  }
  assert.deepEqual(errors,[])
  console.log('Inspection passed for Go2, replay, URDF, MJCF and missing data')
}finally{await browser.close()}
