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
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:5187/' });
  await new Promise(resolve => setTimeout(resolve, 2500));
  const source = '<root>\n  <item id="1">before</item>\n  <item id="2"/>\n</root>';
  await evaluate(`localStorage.setItem('notepad-tabs',JSON.stringify([{id:1,title:'structure.xml',content:${JSON.stringify(source)},isModified:false}]));localStorage.setItem('notepad-active-tab','1');localStorage.setItem('tidycode-structure-layout','aligned');localStorage.setItem('privacy-banner-dismissed','true');localStorage.setItem('tidycode-analytics-consent','denied');`);
  await send('Page.reload');
  await new Promise(resolve => setTimeout(resolve, 2200));
  assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"edit XML node item\"]').length"), 2);
  // Browser XML validation also rejects namespace, entity and attribute errors.
  assert.deepEqual(await evaluate(`(async()=>{const {editableXMLStructure}=await import('/src/utils/xmlStructureEditing.js');return ['<root p="1" p="2"/>','<p:root/>','<root>&missing;</root>'].map(text=>{try{editableXMLStructure(text);return false}catch{return true}})})()`), [true, true, true]);
  const row = await evaluate("(()=>{const el=document.querySelector('[aria-label=\"edit XML node item\"]');const r=el.parentElement.parentElement.getBoundingClientRect();return {x:r.x+30,y:r.y+r.height/2}})()");
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1400, y: 900 });
  assert.equal(await evaluate("getComputedStyle(document.querySelector('[aria-label=\"edit XML node item\"]').parentElement).opacity"), '0');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...row });
  assert.equal(await evaluate("getComputedStyle(document.querySelector('[aria-label=\"edit XML node item\"]').parentElement).opacity"), '1');
  await click('[aria-label="edit XML node item"]');
  await fill('[role=dialog] input', 'renamed');
  await fill('[role=dialog] label:nth-of-type(4) textarea', 'edited & text');
  await submit();
  assert.match(await content(), /<renamed id="1">edited &amp; text<\/renamed>/);
  assert.ok(await evaluate("document.activeElement.classList.contains('cm-content')"));
  assert.match(await evaluate("document.querySelector('[data-node-id] .font-semibold')?.textContent || document.querySelector('.font-semibold[title^=\"Line 2\"]')?.textContent || ''"), /renamed/);
  await click('[aria-label="add XML node renamed"]');
  await fill('[role=dialog] input', 'added');
  await fill('[role=dialog] label:last-of-type textarea', 'new text');
  await submit();
  assert.match(await content(), /<added>new text<\/added>/);
  assert.ok(await evaluate("document.activeElement.classList.contains('cm-content')"));
  await click('[aria-label="delete XML node added"]');
  await submit();
  assert.doesNotMatch(await content(), /<added>/);
  await shortcut('z');
  assert.match(await content(), /<added>new text<\/added>/);
  await shortcut('z', 12);
  assert.doesNotMatch(await content(), /<added>/);
  await click('[title="Aligned with the code: click for a compact outline"]');
  assert.ok(await evaluate("document.querySelector('[data-node-id] [aria-label=\"edit XML node renamed\"]') !== null"));
  const beforeInvalidEdit = await content();
  await click('[aria-label="edit XML node renamed"]');
  await fill('[role=dialog] label:nth-of-type(2) textarea', 'id="1" id="2"');
  await submit();
  assert.match(await evaluate("document.querySelector('[role=alert]')?.textContent || ''"), /Invalid XML/);
  assert.equal(await content(), beforeInvalidEdit);
  await click('[role=dialog] button[type=button]');
  await click('[aria-label="add XML node item"]');
  await fill('[role=dialog] select', 'child');
  await fill('[role=dialog] input', 'child');
  await fill('[role=dialog] label:nth-of-type(4) select', 'xml');
  await fill('[role=dialog] label:last-of-type textarea', '<inner/>');
  await submit();
  assert.match(await content(), /<item id="2">\s*<child>\s*<inner\/>\s*<\/child>\s*<\/item>/);
  await click('[aria-label="add XML node root"]');
  await fill('[role=dialog] input', 'item');
  assert.ok(await evaluate("(()=>{const button=[...document.querySelectorAll('[role=dialog] button')].find(el=>el.textContent.includes('Use nested structure'));if(!button)return false;button.click();return true;})()"));
  await wait();
  assert.equal(await evaluate("document.querySelector('[role=dialog] label:last-of-type textarea').value"), '<child><inner></inner></child>');
  await submit();
  assert.match(await content(), /<item>\s*<child>\s*<inner><\/inner>\s*<\/child>\s*<\/item>/);
  await click('[aria-label="add XML node root"]');
  await fill('[role=dialog] input', 'empty');
  await submit();
  assert.match(await content(), /<empty><\/empty>/);
  console.log('PASS: XML validation, hover controls, edit, add sibling/child, nested XML, delete, selection, focus, undo/redo and compact layout');
} finally {
  await send('Page.close');
  ws.close();
}
