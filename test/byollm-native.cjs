const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});try{
 const page=await browser.newPage();await page.goto((process.env.APP_URL || 'http://127.0.0.1:5193/')+'test/byollm-native.html');await page.getByText('Ready',{exact:true}).waitFor();
 const id=await page.evaluate(async()=>{
  const profile=await window.connections.save({id:crypto.randomUUID(),name:'Native fixture',baseUrl:'https://models.example/v1',model:'fixture',auth:'bearer'},'SYNTHETIC_NATIVE_KEY');
  window.savedProfile=profile;return profile.id;
 });
 await page.waitForFunction(id=>window.connections.profiles.some(profile=>profile.id===id),id);
 const result=await page.evaluate(async()=>{
  const snapshot=window.connections.capture(window.savedProfile);
  const response=await window.streamNative(snapshot,[{role:'user',content:'hello'}],()=>{});
  return {response,keyVisible:snapshot.key,local:JSON.stringify({...localStorage}),calls:window.bridgeCalls.map(call=>({command:call.command,args:call.command==='llm_stream_request'?call.args.request:call.args}))};
 });
 assert.equal(result.response.text,'Native 🌍');assert.equal(result.keyVisible,undefined);assert.doesNotMatch(result.local,/SYNTHETIC_NATIVE_KEY/);
 assert.ok(result.calls.some(call=>call.command==='llm_stream_ack'));
 const request=result.calls.find(call=>call.command==='llm_stream_request').args;
 assert.equal(request.credentialId,result.calls.find(call=>call.command==='llm_credential_set').args.id);
 assert.doesNotMatch(JSON.stringify(request),/SYNTHETIC_NATIVE_KEY/);
 const failure=await page.evaluate(async()=>{window.nativeMode='bad-order';try{await window.streamNative(window.connections.capture(window.savedProfile),[{role:'user',content:'hello'}],()=>{});}catch(error){return error.message;}});
 assert.match(failure,/out of order/);
 const cancelled=await page.evaluate(async()=>{
  window.nativeMode='wait';const controller=new AbortController();
  const pending=window.streamNative(window.connections.capture(window.savedProfile),[{role:'user',content:'hello'}],()=>{},{signal:controller.signal});
  setTimeout(()=>controller.abort(),20);try{await pending;}catch(error){return error.name;}
 });
 assert.equal(cancelled,'AbortError');
 const rejected=await page.evaluate(async()=>{try{await window.connections.save({...window.savedProfile,baseUrl:'https://other.example/v1'},'');}catch(error){return error.message;}});
 assert.match(rejected,/Enter the API key/);
 console.log('Native BYOLLM bridge: UUID vault references without JS key reads, bytewise streaming/ack, ordering failure, cancellation and destination binding passed');
}finally{await browser.close();}})();
