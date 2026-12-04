const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('tidycode-analytics-consent', 'denied');
      localStorage.setItem('privacy-banner-dismissed', 'true');
      localStorage.setItem('tidycode-chat-sessions', JSON.stringify({ invalid: 'source must survive' }));
    });
    await page.goto((process.env.APP_URL || 'http://127.0.0.1:5193/') + '?tool=assistant');
    await page.getByText('Could not load chat history.', { exact: false }).first().waitFor();
    assert.match(await page.evaluate(() => localStorage.getItem('tidycode-chat-sessions')), /source must survive/);
    assert.equal(await page.getByLabel('Save conversation on this device', { exact: true }).isChecked(), false);
    const result = await page.evaluate(async () => {
      localStorage.removeItem('tidycode-chat-sessions');
      const { loadChatHistory, saveChatHistory } = await import('/src/services/ai/chat/history.js');
      const session = { id: 'saved', title: 'Saved', persisted: true, messages: [{ id: 1, role: 'user', content: 'keep me' }] };
      await saveChatHistory([session]);
      let oversized = false, tooMany = false;
      try { await saveChatHistory([{ ...session, messages: [{ role: 'user', content: 'x'.repeat(10 * 1024 * 1024) }] }]); } catch { oversized = true; }
      try { await saveChatHistory(Array.from({ length: 21 }, (_, id) => ({ ...session, id: String(id) }))); } catch { tooMany = true; }
      return { oversized, tooMany, saved: await loadChatHistory() };
    });
    assert.equal(result.oversized, true);
    assert.equal(result.tooMany, true);
    assert.equal(result.saved[0].messages[0].content, 'keep me');
    const blocked = await browser.newPage();
    await blocked.addInitScript(() => {
      localStorage.setItem('tidycode-analytics-consent', 'denied');
      localStorage.setItem('privacy-banner-dismissed', 'true');
      Object.defineProperty(indexedDB, 'open', { value: () => { throw new Error('Storage unavailable'); } });
    });
    await blocked.goto((process.env.APP_URL || 'http://127.0.0.1:5193/') + '?tool=assistant');
    await blocked.getByText('Could not load chat history.', { exact: false }).first().waitFor();
    await blocked.getByLabel('Message AI Assistant', { exact: true }).waitFor();
    console.log('History: malformed legacy source preserved, bounds reject without data loss, storage failure visible with session-only editing available');
  } finally { await browser.close(); }
})();
