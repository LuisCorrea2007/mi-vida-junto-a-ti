const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..'), out=process.env.QA_OUTPUT_DIR;
const files=n=>fs.existsSync(path.join(root,n))?fs.readFileSync(path.join(root,n),'utf8'):'';
const boot=files('src/lib/boot-recovery.js'), recovery=files('public/recuperar.html'),worker=files('public/app-sw.js');
const port=18938, origin='http://127.0.0.1:'+port;
const errors=[],wire=[];
const legacyWorker=require('node:child_process').execFileSync('git',['show','fe9650c9:public/app-sw.js'],{cwd:root,encoding:'utf8'});
let legacy=false;
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,origin);wire.push(u.pathname+u.search);
 const send=(status,type,body)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','Content-Length':Buffer.byteLength(body)});res.end(body)};
 if(u.pathname==='/recuperar.html')return recovery?send(200,'text/html',recovery):send(404,'text/plain','missing');
 if(u.pathname==='/app-sw.js')return send(200,'text/javascript',legacy&&!u.search?legacyWorker:worker);
 if(u.pathname==='/offline.html')return send(200,'text/html','offline');
 if(u.pathname==='/assets/current-12345678.js')return send(200,'text/javascript',"document.documentElement.dataset.neBootReady='1';window.dispatchEvent(new Event('ne:boot-ready'));document.querySelector('main').textContent='Loaded';");
 if(u.pathname.startsWith('/assets/'))return send(404,'text/plain','gone');
 if(u.pathname==='/legacy')return send(200,'text/html','<!doctype html><meta charset=utf-8><script>navigator.serviceWorker.register("/app-sw.js",{scope:"/"});</script><main></main>');
 const healthy=u.pathname==='/panel';
 return send(200,'text/html',`<!doctype html><html><head><meta charset="utf-8"><script>${boot}</script></head><body><main></main><script type="module" src="/assets/${healthy?'current':'missing'}-12345678.js"></script></body></html>`);
});
(async()=>{
 await new Promise(r=>server.listen(port,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']});
  const ctx=await browser.newContext({viewport:{width:280,height:640},deviceScaleFactor:4,serviceWorkers:'allow'});
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/broken');await page.evaluate(()=>localStorage.setItem('synthetic-session','keep'));
  const link=page.getByRole('link',{name:'Recuperar aplicación'});await link.waitFor({timeout:18000}).catch(async e=>{console.log({errors,boot:boot.length,wire,html:(await page.content()).slice(-3000)});throw e});assert.equal(await link.getAttribute('href'),'/recuperar.html');
  assert.equal(await page.locator('body').evaluate(b=>b.scrollWidth<=innerWidth),true);
  await link.click();await page.getByRole('button',{name:'Actualizar y abrir'}).click();
  await page.waitForURL(origin+'/panel',{timeout:15000});await page.getByText('Loaded').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('synthetic-session')),'keep');
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/app-sw.js?recovery=1')),true);
  assert.equal(await page.getByRole('link',{name:'Recuperar aplicación'}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.neBootReady),'1');
  await ctx.close();
  legacy=true;
  const legacyCtx=await browser.newContext({viewport:{width:320,height:720},serviceWorkers:'allow'});const old=await legacyCtx.newPage();old.on('pageerror',e=>errors.push(e.message));
  await old.goto(origin+'/legacy');await old.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/app-sw.js'));
  await old.evaluate(async()=>{localStorage.setItem('synthetic-session','legacy-keep');await(await caches.open('unrelated-synthetic')).put('/sentinel',new Response('keep'));});
  legacy=false;await old.goto(origin+'/recuperar.html');await old.getByRole('button',{name:'Actualizar y abrir'}).click();await old.waitForURL(origin+'/panel',{timeout:15000});await old.getByText('Loaded').waitFor();
  assert.equal(await old.evaluate(()=>localStorage.getItem('synthetic-session')),'legacy-keep');assert.equal(await old.evaluate(async()=>await(await caches.match('/sentinel')).text()),'keep');assert.equal(await old.evaluate(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/app-sw.js?recovery=1')),true);await legacyCtx.close();
  assert.equal(errors.length,0);if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'boot-recovery.json'),JSON.stringify({pass:true,wire,errors},null,2));}console.log('PASS: failed module → recovery → new worker/controller → visible application; session preserved');
 }finally{await browser?.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1});
