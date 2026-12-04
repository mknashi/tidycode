import {useCallback,useEffect,useRef,useState} from 'react';
import {buildSkill} from '../services/skills/packages.js';
import {loadSkills,saveSkills} from '../services/skills/storage.js';
export function useInstructionSkills(){
 const [skills,setSkills]=useState([]),[ready,setReady]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const current=useRef(skills),writing=useRef(false);current.current=skills;
 useEffect(()=>{let alive=true;setReady(false);loadSkills().then(value=>{if(alive){current.current=value;setSkills(value);setError('');setReady(true);}}).catch(e=>{if(alive){setError(e.message);setReady(true);}});return()=>{alive=false;};},[revision]);
 const mutate=useCallback(async transform=>{
  if(!ready||error)throw new Error('Skill storage is unavailable. Retry loading before modifying the library.');if(writing.current)throw new Error('Wait for the current library save.');writing.current=true;setBusy(true);
  try{const next=await transform(current.current),saved=await saveSkills(next);current.current=saved;setSkills(saved);return saved;}finally{writing.current=false;setBusy(false);}
 },[ready,error]);
 const save=useCallback(async(draft,replaceId=null)=>{let result;await mutate(async previous=>{const existing=replaceId?previous.find(item=>item.id===replaceId):null;if(replaceId&&!existing)throw new Error('The skill to update no longer exists.');result=await buildSkill({...draft,id:existing?.id||crypto.randomUUID(),revision:existing?existing.revision+1:1,enabled:existing?.enabled??true});return [...previous.filter(item=>item.id!==result.id),result];});return result;},[mutate]);
 const setEnabled=useCallback((id,enabled)=>mutate(previous=>previous.map(item=>item.id===id?{...item,enabled}:item)),[mutate]);
 const remove=useCallback(id=>mutate(previous=>previous.filter(item=>item.id!==id)),[mutate]);
 return {skills,ready,error,busy,save,setEnabled,remove,retry:()=>{if(!writing.current)setRevision(value=>value+1);}};
}
