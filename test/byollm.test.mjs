import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfile, writeProfiles, PROFILES_KEY } from '../src/services/ai/connections/profiles.js';
import { createResponseParser } from '../src/services/ai/connections/transport.js';
const profile = { id: '00000000-0000-4000-8000-000000000001', name: 'Local', baseUrl: 'http://localhost:11434/v1/', model: 'local-model', auth: 'none' };
const encoder = new TextEncoder();
const event = value => `data: ${JSON.stringify(value)}\r\n\r\n`;
const stream = event({ choices: [{ delta: { content: 'Hello 🌍' } }] }) + event({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + 'data: [DONE]\r\n\r\n';
test('SSE and UTF-8 survive every possible chunk boundary including CRLF splits', () => {
 const bytes = encoder.encode(stream);
 for(let i=0;i<=bytes.length;i++) {
  let output=''; const parser=createResponseParser(true,text=>output+=text);
  parser.push(bytes.slice(0,i)); parser.push(bytes.slice(i));
  assert.equal(parser.finish().text,'Hello 🌍'); assert.equal(output,'Hello 🌍');
 }
 const parser=createResponseParser(true); for(const byte of bytes)parser.push(Uint8Array.of(byte)); assert.equal(parser.finish().text,'Hello 🌍');
});
test('malformed, incomplete and non-text streams fail without pretending to complete', () => {
 for(const text of ['data: {invalid}\n\n',event({choices:[{delta:{content:'partial'}}]}),event({choices:[{delta:{content:{bad:true}}}]}),'data: [DONE]\n\n']) {
  const parser=createResponseParser(true); assert.throws(()=>{parser.push(encoder.encode(text));parser.finish();});
 }
 const parser=createResponseParser(true); assert.throws(()=>parser.push(new Uint8Array(4*1024*1024+1)));
});
test('nonstreaming JSON and multiline SSE data are supported explicitly',()=>{
 const parser=createResponseParser(false);parser.push(encoder.encode(JSON.stringify({choices:[{message:{content:'OK'}}],usage:{total_tokens:3}})));assert.equal(parser.finish().usage.total_tokens,3);
 const multiline=createResponseParser(true);multiline.push(encoder.encode('data: {"choices":\ndata: [{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\n'));assert.equal(multiline.finish().text,'ok');
});
test('profile validation rejects credential URLs, remote HTTP without consent and invalid budgets',()=>{
 assert.equal(normalizeProfile(profile).baseUrl,'http://localhost:11434/v1');
 for(const baseUrl of ['https://u:p@host/v1','https://host/v1?key=x','file:///tmp/model','http://remote.example/v1','https://host/v1#secret'])assert.throws(()=>normalizeProfile({...profile,baseUrl}));
 assert.equal(normalizeProfile({...profile,baseUrl:'http://remote.example/v1',allowHttp:true}).allowHttp,true);
 assert.throws(()=>normalizeProfile({...profile,maxOutput:0})); assert.throws(()=>normalizeProfile({...profile,maxInputChars:999}));
 assert.equal(normalizeProfile({...profile,model:''}).model,'');
});
test('persisted connection metadata excludes all credential fields and unknown properties',()=>{
 let saved; globalThis.localStorage={setItem:(key,value)=>{assert.equal(key,PROFILES_KEY);saved=value;}};
 writeProfiles([{...profile,apiKey:'do-not-save',key:'do-not-save',headers:{Authorization:'do-not-save'}}]);
 assert.doesNotMatch(saved,/do-not-save|apiKey|Authorization/);
 delete globalThis.localStorage;
});

test('browser transport omits cookies, rejects redirects, freezes the model and never retries errors',async()=>{
 const { streamConnection }=await import('../src/services/ai/connections/transport.js');
 const original=globalThis.fetch;let calls=[];
 try{
  globalThis.fetch=async(url,options)=>{calls.push({url,options});return new Response(stream,{headers:{'content-type':'text/event-stream'}});};
  const result=await streamConnection({profile:normalizeProfile({...profile,auth:'bearer'}),key:'synthetic-header-key'},[{role:'user',content:'test'}],()=>{});
  assert.equal(result.text,'Hello 🌍');assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.redirect,'error');
  assert.equal(calls[0].options.headers.Authorization,'Bearer synthetic-header-key');
  assert.doesNotMatch(calls[0].options.body,/synthetic-header-key/);
  calls=[];globalThis.fetch=async()=>{calls.push(1);return new Response('sensitive error body',{status:401});};
  await assert.rejects(()=>streamConnection({profile:normalizeProfile(profile)},[{role:'user',content:'test'}],()=>{}),error=>/401/.test(error.message)&&!error.message.includes('sensitive'));
  assert.equal(calls.length,1);
 }finally{globalThis.fetch=original;}
});

test('caller cancellation aborts the browser request',async()=>{
 const {streamConnection}=await import('../src/services/ai/connections/transport.js');
 const original=globalThis.fetch;const controller=new AbortController();let aborted=false;
 try{
  globalThis.fetch=async(url,{signal})=>new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>{aborted=true;reject(new DOMException('Cancelled','AbortError'));});});
  const pending=streamConnection({profile:normalizeProfile(profile)},[{role:'user',content:'test'}],()=>{},{signal:controller.signal});
  controller.abort();await assert.rejects(pending,error=>error.name==='AbortError');assert.equal(aborted,true);
 }finally{globalThis.fetch=original;}
});

test('header and stalled-body deadlines abort instead of hanging indefinitely',async t=>{
 const {streamConnection}=await import('../src/services/ai/connections/transport.js');
 const original=globalThis.fetch;
 t.mock.timers.enable({apis:['setTimeout']});
 try{
  globalThis.fetch=async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError'))));
  let pending=streamConnection({profile:normalizeProfile(profile)},[{role:'user',content:'test'}],()=>{});
  t.mock.timers.tick(10001);
  await assert.rejects(pending,/timed out/);
  globalThis.fetch=async(url,{signal})=>new Response(new ReadableStream({start(controller){signal.addEventListener('abort',()=>controller.error(new DOMException('Cancelled','AbortError')));}}),{headers:{'content-type':'text/event-stream'}});
  pending=streamConnection({profile:normalizeProfile(profile)},[{role:'user',content:'test'}],()=>{});
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(20001);
  await assert.rejects(pending,/timed out/);
 }finally{globalThis.fetch=original;t.mock.timers.reset();}
});
