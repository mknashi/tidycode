const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');
(async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'tidy-context-'));const root=path.join(temp,'project');
 await fs.mkdir(path.join(root,'src'),{recursive:true});await fs.mkdir(path.join(root,'ignored'));
 await fs.writeFile(path.join(root,'src','main.js'),'FIRST_NOT_SELECTED\nSELECTED_REFERENCE\nLAST_NOT_SELECTED');
 await fs.writeFile(path.join(root,'other.js'),'UNRELATED_FILE_MARKER');await fs.writeFile(path.join(root,'.env'),'CREDENTIAL_FILE_MARKER');await fs.writeFile(path.join(root,'.gitignore'),'ignored/');await fs.writeFile(path.join(root,'ignored','out.js'),'IGNORED_MARKER');
 const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1500,height:1050}});page.setDefaultTimeout(10000);const calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{localStorage.setItem('privacy-banner-dismissed','true');localStorage.setItem('tidycode-analytics-consent','denied');});
  await page.route('http://localhost:11434/**',r=>{calls.push(r.request().postDataJSON());return r.fulfill({contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"Reviewed"}}]}\n\ndata: [DONE]\n\n'});});
  await page.goto('http://127.0.0.1:5193/?tool=assistant');const chat=page.locator('[data-assistant-pane="chat"]');
  await chat.getByTitle('Models & connections',{exact:true}).click();const connections=page.getByRole('dialog',{name:'Models & connections',exact:true});
  await connections.getByRole('button',{name:'Ollama preset',exact:true}).click();await connections.getByLabel('Connection model ID',{exact:true}).fill('fixture-model');await connections.getByRole('button',{name:'Save connection',exact:true}).click();await connections.getByText('Connection saved.',{exact:false}).waitFor();await connections.getByRole('button',{name:'Use connection',exact:true}).click();await connections.getByText('Selected for the next AI Assistant message.',{exact:true}).waitFor();await connections.getByRole('button',{name:'Close',exact:true}).click();
  await chat.getByRole('button',{name:'Add folder',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Project context',exact:true});await dialog.locator('input[type=file]').setInputFiles(root);
  await dialog.getByRole('button',{name:'src/main.js',exact:true}).waitFor();assert.equal(calls.length,0);
  await dialog.getByRole('button',{name:'src/main.js',exact:true}).click();await dialog.getByLabel('Project file preview').waitFor();await dialog.getByLabel('From line',{exact:true}).fill('2');await dialog.getByLabel('To line',{exact:true}).fill('2');await dialog.getByRole('button',{name:'Attach snapshot',exact:true}).click();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();await chat.getByTitle('Preview src/main.js',{exact:true}).click();await chat.getByText(/SHA-256:/).waitFor();
  assert.equal(calls.length,0);await chat.locator('textarea').fill('Review the attached excerpt');await chat.getByTitle('Send message',{exact:true}).click();await page.waitForFunction(()=>document.body.textContent.includes('Reviewed'));
  assert.equal(calls.length,1);const sent=JSON.stringify(calls[0]);assert.match(sent,/SELECTED_REFERENCE/);assert.match(sent,/sha256/);assert(!/FIRST_NOT_SELECTED|LAST_NOT_SELECTED|UNRELATED_FILE_MARKER|CREDENTIAL_FILE_MARKER|IGNORED_MARKER/.test(sent));
  await chat.getByRole('button',{name:'Folder: project',exact:true}).click();await dialog.getByLabel('Search project text',{exact:true}).fill('SELECTED_REFERENCE');await dialog.getByRole('button',{name:'Search',exact:true}).click();await dialog.getByText('src/main.js:2',{exact:true}).waitFor();assert.equal(calls.length,1);
  await dialog.getByText(/Exclusions ·/).click();await dialog.getByLabel('Show excluded paths and reasons').check();await dialog.getByRole('button',{name:'.env',exact:true}).waitFor();assert.equal(await dialog.getByRole('button',{name:'.env',exact:true}).isDisabled(),true);
  await dialog.getByLabel('Additional exclusions').fill('other.js');await dialog.getByRole('button',{name:'Close',exact:true}).click();await chat.getByRole('button',{name:'Folder: project',exact:true}).click();assert.equal(await dialog.getByLabel('Additional exclusions').inputValue(),'other.js');
  await dialog.getByRole('button',{name:'Remove folder & context',exact:true}).click();await dialog.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await chat.getByTitle('Preview src/main.js',{exact:true}).count(),0);
  await page.setViewportSize({width:390,height:844});await chat.getByRole('button',{name:'Add folder',exact:true}).click();const box=await dialog.boundingBox();assert(box.x>=0&&box.x+box.width<=391);assert.deepEqual(errors,[]);
  console.log('PASS: folder selection sends nothing; explicit hashed excerpt only; exclusions and local search; session exclusions persist; removal clears pending snapshots; narrow layout');
 }finally{await browser.close();await fs.rm(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
