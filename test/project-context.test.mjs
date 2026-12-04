import test from 'node:test';
import assert from 'node:assert/strict';
import {safeRelativePath,defaultExclusion,prepareProject,projectFilter,readProjectText,projectAttachment,searchProject} from '../src/services/ai/context/project.js';
const file=(path,text)=>{const value=new File([text],path.split('/').at(-1),{lastModified:123});Object.defineProperty(value,'webkitRelativePath',{value:path});return value;};
test('project paths reject escapes, absolute paths, controls and mixed roots',async()=>{
 for(const path of ['../x','a/../x','/tmp/x','C:/x','a\\x','a//x','a/\nx'])assert.throws(()=>safeRelativePath(path));
 await assert.rejects(prepareProject([file('one/a','a'),file('two/b','b')]),/one folder/);
 await assert.rejects(prepareProject(Array(2001).fill(file('root/a','x'))),/2,000/);
});
test('hard exclusions and root/nested gitignore rules apply before reads',async()=>{
 for(const path of ['.env','.env.local','src/credentials.json','key.pem','.git/config','node_modules/a.js','build/out.js','photo.png','.ssh/key'])assert(defaultExclusion(path),path);
 const project=await prepareProject([file('app/.gitignore','ignored/\n*.log\n'),file('app/src/.gitignore','private.js'),file('app/ignored/a.js','x'),file('app/src/private.js','x'),file('app/src/main.js','safe')]);
 const filter=projectFilter(project.rules,'src/main.js');
 for(const path of ['ignored/a.js','test.log','src/private.js','src/main.js'])assert(filter(path),path);
 assert.equal(projectFilter(project.rules)('src/main.js'),'');
});
test('UTF-8 reading rejects binary and oversized content',async()=>{
 await assert.rejects(readProjectText({file:new File(['a\0b'],'binary'),size:3}),/Binary/);
 await assert.rejects(readProjectText({file:new File([Uint8Array.of(255)],'invalid'),size:1}),/UTF-8/);
 await assert.rejects(readProjectText({size:262145}),/256 KiB/);
 const controller=new AbortController();controller.abort();await assert.rejects(readProjectText({size:0},controller.signal));
});
test('explicit excerpts retain path, source hash and revision without including other files',async()=>{
 const project=await prepareProject([file('app/src/main.js','one\ntwo\nthree'),file('app/other.js','unrelated')]);
 const entry=project.entries.find(e=>e.path==='src/main.js');const text=await readProjectText(entry);
 const item=await projectAttachment(project,entry,text,2,2);
 assert.equal(item.content,'two');assert.equal(item.path,'src/main.js');assert.equal(item.kind,'project-excerpt');assert.equal(item.sha256.length,64);assert.equal(item.lastModified,123);
 assert(!JSON.stringify(item).includes('unrelated'));
 await assert.rejects(projectAttachment(project,entry,text,0,2),/valid line/);
});
test('local literal search honors exclusions and caps returned matches',async()=>{
 const project=await prepareProject([file('app/code.js','Needle\nneedle again'),file('app/.env','needle secret'),file('app/many.txt','needle\n'.repeat(120))]);
 const result=await searchProject(project,'needle',projectFilter(project.rules));
 assert.equal(result.matches.length,100);assert.equal(result.limited,true);assert(result.matches.every(hit=>hit.path!=='.env'));assert(result.skipped>=1);
});
test('nested gitignore negations can restore files but cannot reopen an excluded directory',async()=>{
 const project=await prepareProject([file('app/.gitignore','*.js\nignored/'),file('app/src/.gitignore','!main.js'),file('app/ignored/.gitignore','!main.js'),file('app/src/main.js','safe'),file('app/ignored/main.js','excluded')]);
 const filter=projectFilter(project.rules);assert.equal(filter('src/main.js'),'');assert(filter('ignored/main.js'));
});
test('search stops at its byte budget and project preparation is cancellable',async()=>{
 const project=await prepareProject(Array.from({length:24},(_,i)=>file(`app/${i}.txt`,'x'.repeat(250000))));
 const result=await searchProject(project,'missing',projectFilter(project.rules));assert(result.bytes<=5*1024*1024);assert.equal(result.limited,true);
 const controller=new AbortController();controller.abort();await assert.rejects(prepareProject([file('app/a','x')],controller.signal));
});
