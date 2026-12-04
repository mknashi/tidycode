import ignore from 'ignore';
export const MAX_PROJECT_FILES = 2000;
export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_SEARCH_BYTES = 5 * 1024 * 1024;
const BLOCKED_DIRS = new Set(['.git','.svn','.hg','node_modules','vendor','dist','build','coverage','target','.next','.nuxt','.venv','venv','__pycache__']);
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|7z|tar|woff2?|ttf|eot|mp[34]|mov|wav|exe|dll|so|dylib|wasm|bin|sqlite3?|db|lock)$/i;
const SECRET = /(^|\/)(\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|keystore)|id_(?:rsa|ed25519|dsa)|credentials(?:\..*)?|secrets?(?:\..*)?|vault(?:\..*)?)$/i;
export function safeRelativePath(path) {
 if(typeof path!=='string' || path.length>1024 || path.split('/').length>32 || path.startsWith('/') || /[\\\x00-\x1f:]/.test(path) || path.split('/').some(p=>!p || p==='.' || p==='..')) throw new Error('Unsafe project path. Choose files inside one folder.');
 return path;
}
export function defaultExclusion(path) {
 safeRelativePath(path);
 if(SECRET.test(path))return 'Credential file';
 if(path.split('/').some(p=>BLOCKED_DIRS.has(p)))return 'Dependencies or generated output';
 if(path.split('/').some(p=>p.startsWith('.')))return 'Hidden file or folder';
 if(BINARY.test(path))return 'Binary or lock file';
 return '';
}
export function projectFilter(rules=[], extra='') {
 const custom=ignore().add(extra);
 return path=>{
  const blocked=defaultExclusion(path);if(blocked)return blocked;
  if(custom.ignores(path))return 'Your exclusions';
  let ignored=false;
  for(const rule of [...rules].sort((a,b)=>a.base.length-b.base.length)){if(!rule.base || path.startsWith(rule.base)){const relative=path.slice(rule.base.length);const parts=relative.split('/');
    for(let i=1;i<parts.length;i++)if(rule.matcher.ignores(parts.slice(0,i).join('/')+'/'))return 'Project .gitignore';
    const result=rule.matcher.test(relative);if(result.ignored)ignored=true;else if(result.unignored)ignored=false;
  }}
  return ignored?'Project .gitignore':'';
 };
}
export async function prepareProject(files,signal) {
 signal?.throwIfAborted();
 if(!files.length)throw new Error('Choose a folder containing text files.');
 if(files.length>MAX_PROJECT_FILES)throw new Error('Folder exceeds 2,000 files. Choose a smaller subfolder; nothing was attached.');
 const root=files[0].webkitRelativePath?.split('/')[0];if(!root)throw new Error('Choose a folder using the folder picker.');
 const seen=new Set(), entries=[],rules=[];let ignoreBytes=0;
 for(const file of files){
  signal?.throwIfAborted();
  const full=safeRelativePath(file.webkitRelativePath);
  if(!full.startsWith(root+'/'))throw new Error('Choose one folder at a time.');
  const path=safeRelativePath(full.slice(root.length+1));if(seen.has(path))throw new Error('Duplicate project path.');seen.add(path);
  entries.push({path,file,size:file.size,lastModified:file.lastModified});
  if(path.split('/').at(-1)==='.gitignore' && !path.split('/').slice(0,-1).some(p=>p.startsWith('.')||BLOCKED_DIRS.has(p))){
   ignoreBytes+=file.size;if(ignoreBytes>65536)throw new Error('Project ignore rules exceed 64 KiB. Choose a smaller subfolder.');
   rules.push({base:path.slice(0,-10),matcher:ignore().add(await file.text())});
  }
 }
 signal?.throwIfAborted();
 entries.sort((a,b)=>a.path.localeCompare(b.path));
 return {id:crypto.randomUUID(),name:root,entries,rules};
}
export async function readProjectText(entry,signal) {
 signal?.throwIfAborted();
 if(entry.size>MAX_FILE_BYTES)throw new Error('File exceeds 256 KiB. Open it in Code and attach a smaller selection.');
 const bytes=new Uint8Array(await entry.file.arrayBuffer());signal?.throwIfAborted();
 if(bytes.length>MAX_FILE_BYTES || bytes.includes(0))throw new Error('Binary or oversized file cannot be used as text context.');
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new Error('Only UTF-8 text files are supported.');}
 if(/[\x01-\x08\x0e-\x1f]/.test(text))throw new Error('Binary file cannot be used as text context.');
 return text;
}
export async function projectAttachment(project,entry,text,start=1,end=null) {
 const lines=text.split('\n');end=end??lines.length;
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end>lines.length)throw new Error('Choose a valid line range.');
 const content=lines.slice(start-1,end).join('\n');if(!content.trim())throw new Error('Selected context is empty.');
 if(content.length>100000)throw new Error('Select a smaller excerpt (maximum 100,000 characters).');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
 return {id:crypto.randomUUID(),projectId:project.id,projectName:project.name,title:entry.path,path:entry.path,content,kind:start===1&&end===lines.length?'project-file':'project-excerpt',startLine:start,endLine:end,sha256:hash,lastModified:entry.lastModified,capturedAt:new Date().toISOString()};
}
export async function searchProject(project,query,filter,signal) {
 const matches=[];let bytes=0,skipped=0,limited=false;
 if(!query.trim())return {matches,bytes,skipped,limited};
 const needle=query.toLowerCase();
 for(const entry of project.entries){
  signal?.throwIfAborted();if(filter(entry.path)||entry.size>MAX_FILE_BYTES){skipped++;continue;}
  if(bytes+entry.size>MAX_SEARCH_BYTES){limited=true;break;}bytes+=entry.size;
  let text;try{text=await readProjectText(entry,signal);}catch(error){signal?.throwIfAborted();skipped++;continue;}
  const lines=text.split('\n');for(let i=0;i<lines.length;i++)if(lines[i].toLowerCase().includes(needle)){matches.push({path:entry.path,line:i+1,preview:lines[i].slice(0,180)});if(matches.length===100){limited=true;break;}}
  if(limited)break;
 }
 return {matches,bytes,skipped,limited};
}
