import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfile } from '../src/services/ai/connections/profiles.js';
import { createAIExecution, createConnectionDispatcher, executeConnection } from '../src/services/ai/connections/execution.js';
const profile=normalizeProfile({id:'00000000-0000-4000-8000-000000000001',name:'Shared local',baseUrl:'http://localhost:11434/v1',model:'chosen-model',auth:'none',stream:false});
const snapshot={profile};
test('shared actions, note transforms and repairs use the captured model and destination',async()=>{
 const original=globalThis.fetch, calls=[];
 globalThis.fetch=async(url,options)=>{calls.push({url,options,body:JSON.parse(options.body)});return new Response(JSON.stringify({choices:[{message:{content:'```json\n{"ok":true}\n```'}}]}),{headers:{'Content-Type':'application/json'}});};
 try {
  const dispatcher=createConnectionDispatcher(snapshot);
  const result=await dispatcher.complete({task:'explain',prompt:'Explain a loop'});
  assert.equal(result.metadata.model,'chosen-model');
  await dispatcher.transformText('A short note','summarize');
  assert.equal(await dispatcher.repair('{"ok":true,}','JSON'),'{'+'"ok":true}');
  assert.equal(calls.length,3);
  for(const call of calls){assert.equal(call.url,'http://localhost:11434/v1/chat/completions');assert.equal(call.body.model,'chosen-model');assert.equal(call.options.credentials,'omit');}
  await assert.rejects(dispatcher.transformText('text','unknown'),/Unsupported/);
  await assert.rejects(dispatcher.complete({task:'tools',prompt:'text'}),/not supported/);
  assert.equal(calls.length,3);
 }finally{globalThis.fetch=original;}
});
test('missing selected connection never falls back to legacy',async()=>{
 let legacyCalls=0;
 const execution=createAIExecution({selectedId:'missing',capture(){throw new Error('Connection unavailable');}}, {transformText(){legacyCalls++;}});
 assert.throws(()=>execution.transformText('note','improve'),/unavailable/);
 assert.equal(legacyCalls,0);
});
test('shared guard blocks oversized, secret and non-text content before networking',async()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw new Error('unexpected');};
 try{
  await assert.rejects(executeConnection(snapshot,[{role:'user',content:'x'.repeat(profile.maxInputChars+1)}]),/budget/);
  await assert.rejects(executeConnection(snapshot,[{role:'user',content:[{type:'image'}]}]),/text only/);
  await assert.rejects(executeConnection(snapshot,[{role:'user',content:'-----BEGIN PRIVATE KEY-----\nconfidential\n-----END PRIVATE KEY-----'}]),/Sensitive/);
  assert.equal(calls,0);
 }finally{globalThis.fetch=original;}
});
test('shared execution respects cancellation without retry',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(_url,{signal})=>{calls++;return new Promise((resolve,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});};
 try{const controller=new AbortController();const pending=createConnectionDispatcher(snapshot).transformText('note','improve',{signal:controller.signal});controller.abort();await assert.rejects(pending);assert.equal(calls,1);}finally{globalThis.fetch=original;}
});
