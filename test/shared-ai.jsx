import React, {useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {useAIActions} from '../src/hooks/useAIActions.js';
import {createAIExecution} from '../src/services/ai/connections/execution.js';
import {normalizeProfile} from '../src/services/ai/connections/profiles.js';
import {sanitizeAIHtml,renderMarkdown} from '../src/utils/markdown.js';
const profile=normalizeProfile({id:'00000000-0000-4000-8000-000000000001',name:'Shared fixture',baseUrl:'http://localhost:11434/v1',model:'fixture-model',auth:'none',stream:false});
const execution=createAIExecution({selectedId:profile.id,selected:profile,capture:()=>({profile})},null);
function Harness(){
 const [tabs,setTabs]=useState([{id:1,title:'source.json',language:'json',content:'{"hello":"world"}'}]);
 const [activeTabId,setActiveTabId]=useState(1);const nextIdRef=useRef(2);
 const actions=useAIActions({execution,aiSettings:{},tabs,activeTabId,setTabs,setActiveTabId,nextIdRef,showTransientMessage:message=>window.lastToast=message});
 window.fixture={actions,tabs,setTabs,execution,sanitize:text=>sanitizeAIHtml(renderMarkdown(text))};
 return <div>Shared AI ready</div>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
