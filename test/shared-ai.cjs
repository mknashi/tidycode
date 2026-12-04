const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{
  const page=await browser.newPage(),calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('http://localhost:11434/**',r=>{calls.push(r.request().postDataJSON());return r.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'{"type":"object","properties":{"hello":{"type":"string"}}}'}}]})});});
  await page.goto('http://127.0.0.1:5193/test/shared-ai.html');await page.waitForFunction(()=>window.fixture);
  for(const [action,options] of [['explain',{}],['refactor',{}],['convert',{targetFormat:'yaml'}],['infer-schema',{}],['summarize-logs',{}],['generate-tests',{}]]){
   const result=await page.evaluate(async({action,options})=>window.fixture.actions.executeAction(action,options),{action,options});
   assert.equal(result?.success,true,action+': '+JSON.stringify(result)+' '+await page.evaluate(()=>window.fixture.actions.actionError));assert.equal(result.metadata.model,'fixture-model',action+JSON.stringify(result.metadata));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await page.waitForFunction(()=>!window.fixture.actions.actionLoading);
  }
  assert.equal(calls.length,6);assert(calls.every(c=>c.model==='fixture-model'));
  await page.evaluate(()=>window.fixture.setTabs(t=>t.map(x=>({...x,content:'new user edit'}))));
  await page.evaluate(()=>window.fixture.actions.acceptSuggestion());
  assert.equal(await page.evaluate(()=>window.fixture.tabs[0].content),'new user edit');
  assert.match(await page.evaluate(()=>window.lastToast),/changed|new suggestion/i);
  const html=await page.evaluate(()=>window.fixture.sanitize('<img src="https://tracking.example/pixel"><svg><image href="https://tracking.example/a"/></svg><div style="background:url(https://tracking.example/b)">Safe</div><script>alert(1)</script>'));
  assert(!/tracking|script|style=|<svg|<img/.test(html));assert.match(html,/Safe/);
  assert.deepEqual(errors,[]);console.log('PASS: all six editor actions use the custom connection without legacy setup; stale replacements refused; generated note markup sanitized');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
