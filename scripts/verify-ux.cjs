// After building, run with Playwright installed: node scripts/verify-ux.cjs [html] [chromium|webkit|firefox] [1360,390] [ja-JP]
'use strict'
const fs = require('node:fs'), path=require('node:path'), {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const { chromium, webkit, firefox }=require('playwright')
async function run(check, options) {
  const [,,html='dist/index.html',engine='chromium',sizes='1360,390',locale='ja-JP']=process.argv
  const browser=await ({chromium,webkit,firefox})[engine].launch()
  let bad=0
  for(const width of sizes.split(',').map(Number)){
    const mobile=width<=480
    const ctx=await browser.newContext({locale,viewport:{width,height:mobile?844:900},hasTouch:mobile,isMobile:mobile&&engine!=='firefox',acceptDownloads:true, ...options})
    const p=await ctx.newPage()
    p.setDefaultTimeout(6000)
    const $=s=>typeof s==='string'?p.locator(s):s
    const tap=async s=>mobile?await $(s).tap():await $(s).click()
    const errors=[]
    p.on('pageerror',err=>errors.push(err.message))
    const pause=(ms=310)=>p.waitForTimeout(ms)
    const pointer=async(x,y)=>mobile?await p.touchscreen.tap(x,y):await p.mouse.click(x,y)
    const checkHit=async(s,x=0.5,y=0.5)=> {
      const hit=await $(s).evaluate((el,[x,y])=>{
        const r=el.getBoundingClientRect(),px=r.left+x*r.width,py=r.top+y*r.height
        const at=document.elementFromPoint(px,py)
        return {ok:el.contains(at),name:el.getAttribute('aria-label')||el.id,hit:(at?.closest('button,.node-card')||at)?.getAttribute('aria-label')||at?.id||at?.tagName,x:px,y:py}
      },[x,y])
      assert(hit.ok,JSON.stringify(hit))
      return hit
    }
    try{
      await p.goto(pathToFileURL(path.resolve(html)).href,{timeout:30000})
      await pause(560)
      await check({$,p,width,mobile,tap,pointer,pause,checkHit,locale,assert,fs,path,pathToFileURL,ctx})
      assert.deepEqual(errors,[])
      console.log('PASS',engine,width,locale)
    }catch(e){
      console.error('FAIL',engine,width,locale,e.stack?.slice(0,830),...errors.slice(-2))
      bad++
    }finally{await ctx.close()}
  }
  await browser.close()
  if(bad) process.exitCode=1
}

run(async({p,$,tap,checkHit,pointer,pause,mobile,assert,fs,path})=>{
  for (let i=0; i<2; i++) {
    const ja=await $('html').getAttribute('lang')==='ja'
    assert.equal(await $('#previewStartInput').getAttribute('aria-label'), ja?'プレビューの開始位置（秒）':'Preview start')
    assert.equal(await $('.preview-duration-row').getAttribute('aria-label'), ja?'プレビューの長さ':'Preview duration')
    assert.deepEqual(await $('[data-preview-duration]').allTextContents(), ja?['3秒','5秒','10秒']:['3 sec','5 sec','10 sec'])
    assert.equal(await $('[data-i18n="drawTextDesc"]').textContent(), ja?'動画に文字を重ねる':'Add text over the video')
    assert.equal(await $('[data-node-id="scale-1"] [data-port="input"]').getAttribute('aria-label'), ja?'映像入力':'Video input')
    await tap('#languageButton')
  }
  const scale='.node-card[aria-label="Scale"]', trim='.node-card[aria-label="Trim"]'
  async function add(){
    if(mobile)await tap('#mobileAddButton')
    await $('#paletteSearchInput').fill('Trim')
    await pause()
    await tap('button[data-add-node="trim"]')
    await pause()
  }
  async function close(){
    if(mobile&&await $('#mobileInspectorDoneButton').isVisible())await tap('#mobileInspectorDoneButton')
    await pause(550)
  }
  const checkNoOverlap=async()=>{
    const rects=await $('.node-card').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()))
    for(let i=0;i<rects.length;i++)for(const a of rects.slice(0,i)){
      const b=rects[i]
      assert(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top, 'Node overlap '+JSON.stringify([a,b]))
    }
  }
  const checkNodes=async()=>{
    await checkNoOverlap()
    for(const el of await $(trim+','+scale).all())await checkHit(el)
  }
  await add()
  const names=await p.getByRole('spinbutton',{name:/\S/}).count()
  await close()
  await checkNodes()
  assert(names>=2,'Trim fields must have names')
  assert.equal(await $('.node-card[role="button"] button').count(),0)
  for(const key of [scale,trim]){
    const hit=await checkHit(key)
    await pointer(hit.x,hit.y)
    await pause(260)
    assert(await $(key+'.selected').count())
    await close()
  }
  if(!mobile)await tap('#fitGraphButton')
  else {await tap('#mobileMoreButton');await tap('#mobileFitAction')}
  await pause()
  await checkNodes()
  await add()
  await close()
  assert.equal(await $(trim).count(),2)
  await checkNodes()
  const select=$(trim).first().getByRole('button',{name:'Trim',exact:true})
  for(const key of ['Enter','Space']){
    if(!mobile)await tap('#closeInspectorButton')
    await select.press(key)
    await $('#inspectorBody').waitFor()
    assert(await $(trim).first().evaluate(el=>el.classList.contains('selected')))
    await close()
  }
  await $(trim).first().locator('[data-port="input"]').press('Space')
  await pause()
  assert.equal(await $('.node-port.pending').count(),1)
  if(mobile)return

  await p.keyboard.press('Escape')
  await $('[data-node-id="input-1"] .node-select').press('Enter')
  const video=path.resolve(__dirname,'../tests/fixtures/smoke-input.mp4')
  await $('#fileInput').setInputFiles(video)
  await p.waitForFunction(()=>document.querySelector('#outputFilenameInput').value==='smoke-input-filtered.mp4')
  assert((await $('#commandCode').textContent()).endsWith("'smoke-input-filtered.mp4'"))
  await $('#outputFilenameInput').fill("my clip")
  await $('#outputFilenameInput').press('Tab')
  assert.equal(await $('#outputFilenameInput').inputValue(),'my clip.mp4')
  for (const shell of ['powershell','posix']) {
    await $('#commandShell').selectOption(shell)
    assert((await $('#commandCode').textContent()).endsWith("'my clip.mp4'"))
  }

  const positions=()=>$('.node-card').evaluateAll(cards=>Object.fromEntries(
    cards.map(c=>[c.dataset.nodeId,[c.style.left,c.style.top]])))
  const before=await positions()
  const target=$('.node-card[data-node-id="input-1"]')
  const inputs='.node-card[data-node-id^="input-"]'
  async function dropFiles(names){
    const count=await $(inputs).count()
    await $('#fitGraphButton').click()
    await target.evaluate((card,{bytes,names})=>{
      const dataTransfer=new DataTransfer(), r=card.getBoundingClientRect()
      for(const name of names){
        dataTransfer.items.add(new File([new Uint8Array(bytes)],name,{type:'video/mp4'}))
      }
      card.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer,
        clientX:r.x+r.width/2,clientY:r.y+r.height/2}))
    },{bytes:[...fs.readFileSync(video)],names})
    await p.waitForFunction(([selector,n])=>document.querySelectorAll(selector).length===n,[inputs,count+names.length])
    await checkNoOverlap()
  }
  await dropFiles(['second.mp4'])
  await tap('#undoButton')
  assert.equal(await $(inputs).count(),1)
  await tap('#redoButton')
  assert.equal(await $(inputs).count(),2)
  await checkNoOverlap()
  await dropFiles(['third.mp4','fourth.mp4'])
  await $('#paletteSearchInput').fill('')
  await $('#fitGraphButton').click()
  await $('[data-add-input="image"]').dragTo(target)
  await p.waitForFunction(selector=>document.querySelectorAll(selector).length===5,inputs)
  await checkNoOverlap()
  const after=await positions()
  for (const [id,position] of Object.entries(before)) assert.deepEqual(after[id],position,id+' moved')
})
