const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async () => {
 const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
 try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { localStorage.setItem('tidycode-analytics-consent','denied'); localStorage.setItem('privacy-banner-dismissed','true'); window.showSaveFilePicker = undefined; });
  await page.goto((process.env.APP_URL || 'http://127.0.0.1:5193/') + '?tool=assistant');
  await page.locator('#file-input').setInputFiles({ name: 'tools.json', mimeType: 'text/plain', buffer: Buffer.from('{"hello":1}') });
  const toolbar = page.getByRole('toolbar', { name: 'Assistant editor tools', exact: true });
  await toolbar.waitFor();
  for (const name of ['New file','Open file','Save file','Find and replace','Format document','More editor tools']) await toolbar.getByRole('button',{name,exact:true}).waitFor();
  assert.equal(await page.getByTitle('AI Chat - Open conversation panel (⇧⌘L)', {exact:true}).count(), 0);
  assert.equal(await page.getByRole('button',{name:'hello: 1',exact:true}).count(), 0);
  const openMenu = async () => { await toolbar.getByRole('button',{name:'More editor tools',exact:true}).click(); return page.getByRole('menu',{name:'Assistant editor tools',exact:true}); };
  let menu = await openMenu();
  assert.equal(await menu.evaluate(node => node.parentElement === document.body), true);
  await menu.getByRole('menuitemcheckbox',{name:'Show structure',exact:true}).click();
  await page.locator('[data-assistant-pane="editor"] button[title^="Line "]').first().waitFor();
  menu = await openMenu();
  await menu.getByRole('menuitem',{name:'Convert to YAML',exact:true}).click();
  await page.waitForTimeout(250);
  assert.match(await page.locator('.cm-content:visible').first().innerText(), /hello: 1/);
  menu = await openMenu();
  await menu.getByRole('menuitemcheckbox',{name:'Show graph',exact:true}).click();
  await page.getByTitle('Fit to view',{exact:true}).waitFor();
  menu = await openMenu(); await menu.getByRole('menuitemcheckbox',{name:'Show graph',exact:true}).click();
  // Pane-width responsive controls remain reachable without toolbar scrolling.
  const separator = page.getByRole('separator',{name:'Resize conversation and editor',exact:true});
  await separator.focus();
  for(let i=0;i<13;i++) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);
  assert.equal(await toolbar.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
  const bounds = await toolbar.boundingBox();
  const more = await toolbar.getByRole('button',{name:'More editor tools',exact:true}).boundingBox();
  assert.ok(more.x >= bounds.x && more.x + more.width <= bounds.x + bounds.width + 1);
  menu = await openMenu(); await page.keyboard.press('Escape');
  assert.equal(await toolbar.getByRole('button',{name:'More editor tools',exact:true}).evaluate(node => document.activeElement === node), true);
  // New/Save actions run with no click event accidentally used as a tab ID.
  await toolbar.getByRole('button',{name:'New file',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'New file',exact:true});
  await dialog.getByLabel('File type',{exact:true}).selectOption('text');
  await dialog.getByRole('button',{name:'Create',exact:true}).click();
  await page.locator('.cm-content:visible').first().click(); await page.keyboard.insertText('save this');
  const download = page.waitForEvent('download');
  await toolbar.getByRole('button',{name:'Save file',exact:true}).click();
  await download;
  await page.setViewportSize({ width:390, height:850 });
  await page.getByTitle('Show editor',{exact:true}).click();
  await page.waitForTimeout(100);
  assert.equal(await toolbar.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
  await page.screenshot({path:'/tmp/tidycode-assistant-editor-toolbar-mobile.png'});
  assert.deepEqual(errors,[]);
  console.log('Assistant editor toolbar: scoped controls, portaled overflow, structure/graph, conversion, narrow panes, keyboard focus, New and Save passed');
 } finally { await browser.close(); }
})();
