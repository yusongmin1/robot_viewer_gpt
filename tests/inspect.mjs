import {chromium} from 'playwright-core'
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader','--no-sandbox']})
try{
const page=await browser.newPage({viewport:{width:1440,height:900}})
page.on('pageerror',err=>console.log('pageerror:',err.message,err.stack?.slice(0,300)))
page.on('console',msg=>console.log(msg.type(),msg.text().slice(0,1400)))
await page.goto(new URL('../index.html',import.meta.url).href)
await page.waitForSelector('#busy',{state:'hidden',timeout:15000})
await page.waitForTimeout(650)
console.log(await page.evaluate(()=>[document.getElementById('notice').innerText,document.getElementById('status').innerText,document.getElementById('scene').clientHeight,document.getElementById('scene').scrollHeight]))
for(let [width,height] of [[1440,900],[1280,720],[390,844]]){
  await page.setViewportSize({width,height})
  await page.waitForTimeout(200)
  await page.screenshot({path:'/tmp/rv'+width+'.png',timeout:8000})
}
}finally{await browser.close()}
