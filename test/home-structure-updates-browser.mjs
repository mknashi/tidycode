// Run Vite on 5187 and isolated Chrome with CDP on 9337 before this test.
import assert from 'node:assert/strict';
const tab = await (await fetch('http://127.0.0.1:9337/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id) { pending.get(message.id)?.(message); pending.delete(message.id); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const seq = ++id;
  pending.set(seq, message => message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result));
  ws.send(JSON.stringify({ id: seq, method, params }));
});
const evaluate = async expression => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
};
const wait = () => new Promise(resolve => setTimeout(resolve, 300));
const click = async selector => { assert.ok(await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;el.click();return true;})()`), selector); await wait(); };
const fill = async (selector, value) => {
  await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
  await wait();
};
const content = () => evaluate("[...document.querySelectorAll('.cm-content .cm-line')].map(el=>el.textContent).join('\\n')");
const submit = async () => { await evaluate("document.querySelector('[role=dialog] button[type=submit]').click()"); await wait(); };
const shortcut = async (key, modifiers = 4) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers }); await wait(); };
try {
  await send('Page.navigate', { url: 'http://127.0.0.1:5187/' });
  await new Promise(resolve => setTimeout(resolve, 2200));
  for (const [theme, width] of [['dark', 1440], ['light', 390]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await evaluate(`localStorage.setItem('tidycode-theme',${JSON.stringify(theme)});localStorage.setItem('notepad-tabs',JSON.stringify([{id:1,title:'Welcome',content:'',isModified:false}]));localStorage.setItem('notepad-active-tab','1');localStorage.setItem('privacy-banner-dismissed','true');localStorage.setItem('tidycode-analytics-consent','denied');`);
    await send('Page.reload');
    await new Promise(resolve => setTimeout(resolve, 1500));
    const section = await evaluate(`(()=>{const el=document.querySelector('section[aria-label="New in Tidy Code"]');const assistant=document.querySelector('[aria-label="Open AI Assistant (Beta)"]');return {text:el.textContent,width:el.clientWidth,scroll:el.scrollWidth,assistantText:assistant.textContent,assistantWidth:assistant.clientWidth,assistantScroll:assistant.scrollWidth,localTagline:[...el.querySelectorAll('article')].filter(card=>card.textContent.includes('Free · No API key · Local')).map(card=>card.textContent)}})()`);
    assert.match(section.text, /JSON, XML, YAML, and TOML/);
    assert.match(section.text, /AI Assistant\s*Beta/);
    assert.match(section.text, /nested structures/);
    assert.match(section.text, /Undo/);
    assert.equal(section.localTagline.length, 1);
    assert.match(section.localTagline[0], /Gemini Nano/);
    assert.ok(section.scroll <= section.width + 1, 'Feature cards overflow');
    assert.ok(section.assistantScroll <= section.assistantWidth + 1, 'Assistant entry overflows');
    assert.match(section.assistantText, /Beta/);
    await click('[aria-label="Open AI Assistant (Beta)"]');
    assert.ok(await evaluate("[...document.querySelectorAll('section[aria-label=\"AI Assistant workspace\"]')].some(el=>getComputedStyle(el).display!=='none')"));
    assert.match(await evaluate("document.querySelector('section[aria-label=\"AI Assistant workspace\"] h1').textContent"), /AI Assistant Beta/);
    await click('button[aria-label="Code"]');
    await click('section[aria-label="New in Tidy Code"] button');
    assert.ok(await evaluate("document.body.textContent.includes('Private AI (on-device)')"));
    console.log(`PASS: ${theme} ${width}px Home, feature cards, local-AI tagline, Assistant Beta entry and AI Settings`);
  }
  for (const path of ['/docs/index.html', '/docs/features.html', '/docs/tips-and-tricks.html', '/docs/release-notes.html']) {
    await send('Page.navigate', { url: `http://127.0.0.1:5187${path}` });
    await new Promise(resolve => setTimeout(resolve, 250));
    const text = await evaluate('document.body.textContent');
    assert.match(text, /AI Assistant.*Beta/);
    assert.match(text, /nested (?:structure )?templates?/i);
    assert.match(text, /TOML/);
  }
  console.log('PASS: public documentation pages describe structure editing and AI Assistant Beta');
} finally {
  await send('Page.close');
  ws.close();
}
