const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:5193/';
const response = 'Suggested change:\n```javascript\nconst value = 2;\n```';
const frame = text => 'data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\ndata: [DONE]\n\n';
const history = page => page.evaluate(async () => {
  const { loadChatHistory } = await import('/src/services/ai/chat/history.js');
  return loadChatHistory();
});
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.setDefaultTimeout(15000);
    const errors = [], requests = [];
    let delayed = false, failNext = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://api.groq.com/**', async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { data: [{ id: 'llama-3.3-70b-versatile' }] } });
      requests.push(route.request().postDataJSON());
      if (delayed) await new Promise(resolve => setTimeout(resolve, 2200));
      if (failNext) { failNext = false; return route.fulfill({ status: 500, json: { error: { message: 'Fixture failure' } } }); }
      await route.fulfill({ contentType: 'text/event-stream', body: frame(response) }).catch(() => {});
    });
    await page.addInitScript(() => {
      localStorage.setItem('tidycode-analytics-consent', 'denied');
      localStorage.setItem('privacy-banner-dismissed', 'true');
      if (!sessionStorage.getItem('assistant-fixture-seeded')) {
        sessionStorage.setItem('assistant-fixture-seeded', 'yes');
        localStorage.setItem('tidycode-ai-settings', JSON.stringify({ provider: 'groq', groqApiKey: 'gsk_fixture_only_fake_key_123456789', groqModel: 'llama-3.3-70b-versatile' }));
        localStorage.setItem('tidycode-chat-sessions', JSON.stringify([{ id: 'legacy', title: 'Legacy conversation', messages: [{ id: 1, role: 'user', content: 'Legacy question' }, { id: 2, role: 'assistant', content: 'Legacy answer' }], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }]));
      }
    });
    await page.goto(APP_URL + '?tool=assistant');
    await page.getByRole('heading', { name: 'AI Assistant', exact: true }).waitFor();
    await page.waitForFunction(() => localStorage.getItem('tidycode-chat-sessions') === null);
    assert.equal((await history(page))[0].id, 'legacy');
    const chat = () => page.locator('[data-assistant-pane="chat"]');
    const send = async text => {
      await chat().getByLabel('Message AI Assistant', { exact: true }).fill(text);
      await chat().getByTitle('Send message', { exact: true }).click();
    };
    await chat().getByTitle('Chat history', { exact: true }).click();
    await chat().getByRole('button', { name: 'Legacy conversation', exact: true }).click();
    await chat().getByText('Legacy answer', { exact: true }).waitFor();
    await chat().getByTitle('New chat session', { exact: true }).click();
    await page.locator('#file-input').setInputFiles({ name: 'first.js', mimeType: 'text/plain', buffer: Buffer.from('const value = 1;') });
    await chat().getByTitle('Add a snapshot of the open file to context', { exact: true }).click();
    await page.locator('.cm-content:visible').first().click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
    await chat().getByTitle('Add selected editor text to context', { exact: true }).click();
    await chat().getByText('first.js · selection · 5 chars', { exact: true }).waitFor();
    await page.locator('#file-input').setInputFiles({ name: 'second.js', mimeType: 'text/plain', buffer: Buffer.from('const unrelated = 99;') });
    await chat().getByRole('button', { name: 'GPT-OSS 120B', exact: true }).click();
    await chat().getByRole('button', { name: /^GPT-OSS 20B/ }).click();
    await page.waitForTimeout(200);
    await send('Review the attached file');
    await chat().getByText('Suggested change:', { exact: true }).waitFor();
    assert.equal(requests[0].model, 'openai/gpt-oss-20b');
    assert.match(JSON.stringify(requests[0].messages), /const value = 1;/);
    assert.doesNotMatch(JSON.stringify(requests[0].messages), /unrelated|second\.js/);
    assert.deepEqual((await history(page)).map(item => item.id), ['legacy']);
    // Shared document state and Undo remain available across app navigation.
    await page.getByRole('button', { name: 'Code', exact: true }).click();
    await page.locator('.cm-content:visible').first().click();
    await page.keyboard.press('Meta+End');
    await page.keyboard.insertText('\n// shared edit');
    await page.getByRole('button', { name: 'AI Assistant', exact: true }).click();
    assert.match(await page.locator('.cm-content:visible').first().innerText(), /shared edit/);
    await page.locator('.cm-content:visible').first().click();
    await page.keyboard.press('Meta+z');
    await page.waitForTimeout(100);
    assert.doesNotMatch(await page.locator('.cm-content:visible').first().innerText(), /shared edit/);
    await page.keyboard.press('Meta+Shift+z');
    await page.waitForTimeout(100);
    assert.match(await page.locator('.cm-content:visible').first().innerText(), /shared edit/);

    await chat().getByRole('button', { name: 'Review changes', exact: true }).click();
    const review = page.getByRole('dialog', { name: 'Review AI changes', exact: true });
    await review.waitFor();
    await review.getByRole('button', { name: 'Accept All Changes', exact: true }).click();
    await review.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent.includes('const value = 2'));
    await page.locator('.cm-content:visible').first().click();
    await page.keyboard.press('Meta+z');
    await page.waitForTimeout(150);
    assert.match(await page.locator('.cm-content:visible').first().innerText(), /unrelated/);
    await chat().getByRole('button', { name: 'Open as draft', exact: true }).click();
    await page.waitForTimeout(150);
    await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent.includes('const value = 2'));
    const tabs = await page.evaluate(() => JSON.parse(localStorage.getItem('notepad-tabs')));
    assert.ok(!tabs.some(tab => tab.title.startsWith('Assistant draft')));
    // Saving is opt-in; rename and export are explicit actions.
    await chat().getByLabel('Save conversation on this device', { exact: true }).check();
    await page.waitForTimeout(700);
    assert.equal((await history(page)).length, 2);
    await chat().getByTitle('Chat history', { exact: true }).click();
    await chat().getByTitle('Rename Review the attached file', { exact: true }).click();
    await chat().getByLabel('Conversation name', { exact: true }).fill('Reviewed example');
    await chat().getByTitle('Save conversation name', { exact: true }).click();
    await chat().getByTitle('Close conversation history', { exact: true }).click();
    const download = page.waitForEvent('download');
    await chat().getByTitle('Export conversation', { exact: true }).click();
    assert.equal((await download).suggestedFilename(), 'conversation.txt');
    await page.waitForTimeout(500);
    assert.ok((await history(page)).some(item => item.title === 'Reviewed example'));
    // Streams survive workspace changes, and Stop prevents late callbacks.
    delayed = true;
    await send('Continue reviewing');
    await chat().getByTitle('Stop generating', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'API Client', exact: true }).click();
    await page.getByRole('button', { name: 'AI Assistant', exact: true }).click();
    await chat().getByTitle('Stop generating', { exact: true }).click();
    await chat().getByTitle('Send message', { exact: true }).waitFor();
    delayed = false;
    failNext = true;
    await send('Test retry');
    await chat().getByRole('button', { name: 'Retry', exact: true }).waitFor();
    const count = requests.length;
    await chat().getByRole('button', { name: 'Retry', exact: true }).click();
    await chat().getByTitle('Stop generating', { exact: true }).waitFor({ state: 'detached' });
    assert.equal(requests.length, count + 1);
    // Session-only mode removes this conversation from persistent storage.
    await chat().getByLabel('Save conversation on this device', { exact: true }).uncheck();
    await page.waitForTimeout(600);
    assert.deepEqual((await history(page)).map(item => item.id), ['legacy']);
    const separator = page.getByRole('separator', { name: 'Resize conversation and editor', exact: true });
    await separator.focus(); await page.keyboard.press('ArrowRight');
    assert.equal(await separator.getAttribute('aria-valuenow'), '42');
    await page.getByTitle('Maximize editor', { exact: true }).click();
    assert.equal(await chat().isVisible(), false);
    await page.getByTitle('Show both panes', { exact: true }).click();
    await page.setViewportSize({ width: 390, height: 850 });
    await page.getByTitle('Show editor', { exact: true }).click();
    assert.equal(await chat().isVisible(), false);
    await page.getByTitle('Show conversation', { exact: true }).click();
    assert.equal(await chat().isVisible(), true);
    await page.screenshot({ path: '/tmp/tidycode-assistant-mobile.png' });
    await page.reload();
    await page.getByRole('heading', { name: 'AI Assistant', exact: true }).waitFor();
    assert.equal(await chat().getByText('Suggested change:', { exact: true }).count(), 0);
    assert.equal((await history(page)).length, 1);
    assert.deepEqual(errors, []);
    console.log('AI Assistant: migration, explicit context, shared edits/Undo, drafts, opt-in persistence, rename/export, navigation, cancellation/retry, responsive layout passed');
  } finally { await browser.close(); }
})();
