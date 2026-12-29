const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QA_APP_URL,out=process.env.QA_OUTPUT_DIR;
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin??'')&&out);
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']});
 const ctx=await browser.newContext({viewport:{width:320,height:720},deviceScaleFactor:4,serviceWorkers:'allow'});
 const errors=[],requests=[];let failed=false,blockEntry=true;
 try{
  await ctx.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname.startsWith('/assets/index-')&&u.pathname.endsWith('.js')&&blockEntry){failed=true;requests.push(u.pathname);return route.fulfill({status:404,body:'gone'});}
   return route.continue();
  });
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/auth?mode=login');
  await page.evaluate(()=>localStorage.setItem('synthetic-recovery-session','keep'));
  const recovery=page.getByRole('link',{name:'Recuperar aplicación'});await recovery.waitFor({timeout:18000}).catch(async e=>{console.log({failed,requests,errors,ready:await page.evaluate(()=>document.documentElement.dataset.neBootReady),aside:await page.locator('aside').count()});throw e});
  assert.equal(failed,true);
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  assert.equal(await recovery.evaluate(a=>{const card=a.closest('aside'),r=card.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&card.scrollWidth<=card.clientWidth;}),true);
  blockEntry=false;
  await recovery.click();await page.getByRole('button',{name:'Actualizar y abrir'}).waitFor();
  await page.getByRole('button',{name:'Actualizar y abrir'}).click();
  await page.waitForURL(/\/panel|\/auth/,{timeout:30000});
  await page.waitForFunction(()=>document.documentElement.dataset.neBootReady==='1',{},{timeout:20000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('synthetic-recovery-session')),'keep');
  assert.equal(await page.getByRole('link',{name:'Recuperar aplicación'}).count(),0);
  assert.deepEqual(errors,[]);
  fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'actual-boot-recovery.json'),JSON.stringify({failed,requests,errors,pass:true},null,2));console.log('PASS actual built entry failure, independent recovery, app mounts again');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
