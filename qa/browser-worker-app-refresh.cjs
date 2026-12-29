// Anonymous local built candidate with real ServiceWorkerRegistration; no
// user account or production requests. Instrument calls, not worker internals.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const app=process.env.QA_APP_URL,out=process.env.QA_OUTPUT_DIR;
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(app??"")&&out);
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--disable-background-networking"]});
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"allow"}),errors=[],blocked=[];
 try{
  await ctx.route("**/*",route=>{const req=route.request(),u=new URL(req.url());if(u.origin===app&&["GET","HEAD"].includes(req.method()))return route.continue();blocked.push({origin:u.origin,method:req.method()});return route.abort();});
  await ctx.addInitScript(()=>{
    window.__qaWorker={calls:[],updates:0,offset:0,doc:"same-document"};
    const sw=navigator.serviceWorker,register=sw.register.bind(sw);
    sw.register=(url,options)=>{window.__qaWorker.calls.push({url:String(url),scope:options?.scope,updateViaCache:options?.updateViaCache});return register(url,options);};
    const proto=ServiceWorkerRegistration.prototype,update=proto.update;
    proto.update=function(){window.__qaWorker.updates++;return update.call(this);};
    const now=performance.now.bind(performance);
    Object.defineProperty(performance,"now",{value:()=>now()+window.__qaWorker.offset});
  });
  const page=await ctx.newPage();page.on("pageerror",e=>errors.push(String(e)));
  await page.goto(app+"/auth?mode=login");
  await page.locator("#li-email").fill("qa-unsaved@example.invalid");
  await page.waitForFunction(()=>window.__qaWorker.updates>=1&&!!navigator.serviceWorker.controller);
  const first=await page.evaluate(async()=>({calls:window.__qaWorker.calls,updates:window.__qaWorker.updates,mode:(await navigator.serviceWorker.getRegistration("/")).updateViaCache,doc:window.__qaWorker.doc}));
  assert.deepEqual(first.calls,[{url:"/app-sw.js",scope:"/",updateViaCache:"none"}]);assert.equal(first.updates,1);assert.equal(first.mode,"none");
  await page.evaluate(()=>{for(let i=0;i<10;i++){window.dispatchEvent(new Event("focus"));document.dispatchEvent(new Event("visibilitychange"));window.dispatchEvent(new Event("pageshow"));}});
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(()=>window.__qaWorker.updates),1,"burst cannot duplicate worker update");
  await ctx.setOffline(true);await page.waitForFunction(()=>!navigator.onLine);
  await page.evaluate(()=>{window.__qaWorker.offset=61_000;});
  await ctx.setOffline(false);await page.waitForFunction(()=>navigator.onLine&&window.__qaWorker.updates>=2);
  const last=await page.evaluate(()=>({calls:window.__qaWorker.calls,updates:window.__qaWorker.updates,doc:window.__qaWorker.doc,email:document.querySelector("#li-email")?.value}));
  assert.equal(last.calls.length,2);assert.equal(last.updates,2);assert.equal(last.doc,"same-document");assert.equal(last.email,"qa-unsaved@example.invalid");
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  const result={pass:true,first,last,errors,blocked};
  fs.writeFileSync(path.join(out,"worker-app-refresh.json"),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
