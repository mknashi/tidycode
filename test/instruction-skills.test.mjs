import test from 'node:test';import assert from 'node:assert/strict';
import {parseSkillMarkdown,importSkillPackage,buildSkill,activateSkillSnapshot,validateLibrary,verifySkillSnapshots,skillPrompt,validateSkillSnapshots} from '../src/services/skills/packages.js';
import {messageWithContext} from '../src/services/ai/chat/context.js';
import {validateSessions} from '../src/services/ai/chat/history.js';
const file=(path,text)=>{const value=new File([text],path.split('/').at(-1));Object.defineProperty(value,'webkitRelativePath',{value:path});return value;};
const source='---\nname: API Review\ndescription: Review API examples\nallowed-tools: [shell, vault]\n---\nReview the user supplied request only.';
const fixture=()=>importSkillPackage([file('review/SKILL.md',source),file('review/references/check.md','SELECTED_RESOURCE'),file('review/extra.md','UNSELECTED_RESOURCE'),file('review/.env','HIDDEN_SECRET')]);
test('frontmatter parses name/description only, never capabilities',()=>{
 const parsed=parseSkillMarkdown(source,'fallback');assert.equal(parsed.name,'API Review');assert(!JSON.stringify(parsed).includes('allowed-tools'));assert(!parsed.instructions.includes('vault'));
 for(const markdown of ['---\nname: [bad]\n---\nInstructions','---\nname: broken','---\n- list\n---\nInstructions','---\nname: test\n---\n'])assert.throws(()=>parseSkillMarkdown(markdown,'fallback'));
});
test('folder imports are local reviewed text packages with bounded resources and exclusions',async()=>{
 const {skill,skipped}=await fixture();assert.equal(skill.resources.length,2);assert.equal(skipped[0].path,'.env');assert.equal(skill.packageHash.length,64);assert.equal(skill.name,'API Review');
 const pin=await activateSkillSnapshot(skill,['references/check.md']);assert.equal(pin.resources.length,1);assert.match(skillPrompt([pin]),/SELECTED_RESOURCE/);assert(!skillPrompt([pin]).includes('UNSELECTED_RESOURCE'));assert(!skillPrompt([pin]).includes('HIDDEN_SECRET'));
 assert.match(skillPrompt([pin]),/cannot override application policy/);
 assert.equal((await verifySkillSnapshots([pin]))[0].snapshotHash,pin.snapshotHash);
});
test('package entry paths, counts, bytes and main-file boundaries are enforced',async()=>{
 for(const files of [[file('review/missing.md','text')],[file('review/SKILL.md',source),file('other/a','text')],[file('review/SKILL.md',source),file('review/../outside','text')],Array(101).fill(file('review/SKILL.md',source)),[file('review/SKILL.md','x'.repeat(32769))],[file('review/SKILL.md',source),file('review/large.md','x'.repeat(65537))],[file('review/SKILL.md',source),file('review/big','x'.repeat(512*1024))]])await assert.rejects(importSkillPackage(files));
 const controller=new AbortController();controller.abort();await assert.rejects(importSkillPackage([file('review/SKILL.md',source)],controller.signal));
});
test('edits create new hashes without changing activated snapshots',async()=>{
 const {skill}=await fixture(),pin=await activateSkillSnapshot(skill,[]);const edited=await buildSkill({...skill,instructions:'NEW_INSTRUCTIONS',revision:2});assert.notEqual(edited.packageHash,pin.packageHash);assert.equal(pin.instructions,skill.instructions);assert.equal(pin.revision,1);assert(!JSON.stringify(pin).includes('UNSELECTED_RESOURCE'));
 await assert.rejects(activateSkillSnapshot({...skill,enabled:false}));await assert.rejects(activateSkillSnapshot(skill,['../outside']));await assert.rejects(activateSkillSnapshot({...skill,instructions:'tampered'}));
});
test('library corruption, duplicate IDs, credentials and forged snapshots are rejected',async()=>{
 const {skill}=await fixture();assert.equal((await validateLibrary([skill])).length,1);
 await assert.rejects(validateLibrary([skill,skill]));await assert.rejects(validateLibrary([{...skill,packageHash:'0'.repeat(64)}]));await assert.rejects(buildSkill({...skill,instructions:'-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----'}));await assert.rejects(buildSkill({...skill,description:'-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----'}));
 const pin=await activateSkillSnapshot(skill,['references/check.md']);await assert.rejects(verifySkillSnapshots([{...pin,instructions:'tampered'}]));await assert.rejects(verifySkillSnapshots([{...pin,resources:[{...pin.resources[0],content:'tampered'}]}]));
 assert.throws(()=>validateSkillSnapshots([{...pin,resources:[{...pin.resources[0],path:'../outside'}]}]));
 assert.throws(()=>validateSessions([{id:'conversation',title:'Chat',skills:'invalid',messages:[]}]));
});
test('only explicitly selected current-turn skills enter a request',async()=>{
 const {skill}=await fixture(),pin=await activateSkillSnapshot(skill,[]);const message={role:'user',content:'Question',skills:[pin]};
 assert.match(messageWithContext(message),/API Review/);assert.equal(messageWithContext(message,false),'Question');assert.equal(messageWithContext({content:'No skill'}),'No skill');
});
