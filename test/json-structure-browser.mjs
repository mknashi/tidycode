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
  const source = JSON.stringify({ books: [{ title: 'Private', meta: { edition: 2 }, tags: ['secret'] }], settings: { enabled: true } });
  await evaluate(`localStorage.setItem('notepad-tabs',JSON.stringify([{id:1,title:'structure.json',content:${JSON.stringify(source)},isModified:false}]));localStorage.setItem('notepad-active-tab','1');localStorage.setItem('tidycode-structure-layout','compact');localStorage.setItem('privacy-banner-dismissed','true');localStorage.setItem('tidycode-analytics-consent','denied');`);
  await send('Page.reload');
  await new Promise(resolve => setTimeout(resolve, 2200));
  await click('[aria-label="add JSON node books"]');
  const templateSelector = '[role=dialog] label:last-of-type select';
  const firstId = await evaluate(`document.querySelector(${JSON.stringify(templateSelector)}).options[1].value`);
  await fill(templateSelector, firstId);
  const scaffold = { title: null, meta: { edition: null }, tags: [null] };
  assert.deepEqual(JSON.parse(await evaluate("document.querySelector('[role=dialog] textarea').value")), scaffold);
  assert.equal(await evaluate("document.querySelector('[role=dialog] select').value"), 'json');
  await submit();
  assert.deepEqual(JSON.parse(await content()).books[1], scaffold);
  assert.equal(JSON.parse(await content()).books[0].title, 'Private');
  assert.ok(await evaluate("document.activeElement.classList.contains('cm-content')"));
  assert.match(await evaluate("document.querySelector('button.font-semibold[title]')?.textContent || ''"), /\[1\]/);
  await shortcut('z');
  assert.equal(JSON.parse(await content()).books.length, 1);
  await shortcut('z', 12);
  assert.equal(JSON.parse(await content()).books.length, 2);
  await click('[aria-label="add JSON node root"]');
  await fill('[role=dialog] input', 'newSettings');
  const settingsId = await evaluate(`(()=>{const select=document.querySelector(${JSON.stringify(templateSelector)});return [...select.options].find(option=>option.textContent.includes('settings')).value})()`);
  await fill(templateSelector, settingsId);
  await submit();
  assert.deepEqual(JSON.parse(await content()).newSettings, { enabled: null });
  assert.deepEqual(JSON.parse(await content()).settings, { enabled: true });
  assert.match(await evaluate("document.querySelector('button.font-semibold[title]')?.textContent || ''"), /newSettings/);
  console.log('PASS: JSON object and array templates, editable preview, null placeholders, automatic formatting, selection and undo/redo');
} finally {
  await send('Page.close');
  ws.close();
}
