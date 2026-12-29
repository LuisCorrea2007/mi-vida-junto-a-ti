// Synthetic Chromium recovery: actual historical v3 worker from this repository.
// No account, private data, production or external network.
const http=require("node:http"),fs=require("node:fs"),assert=require("node:assert/strict");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const port=Number(process.env.QA_UPGRADE_PORT||18933);
if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error("Invalid loopback QA port");
const origin="http://127.0.0.1:"+port;
const out=process.env.QA_OUTPUT_DIR;if(!out)throw Error("QA_OUTPUT_DIR required");fs.mkdirSync(out,{recursive:true});
const root=path.resolve(__dirname,"..");
const old=execFileSync("git",["show","fe9650c9:public/app-sw.js"],{cwd:root,encoding:"utf8"});
const newSw=fs.readFileSync(path.join(root,"public","app-sw.js"),"utf8");
assert(newSw.includes('const CACHE = "nuestro-espacio-v7"'));
const oldPath="/assets/styles-OLD12345678.css",newPath="/assets/styles-NEW12345678.css";
const legacyUrl=process.env.QA_LEGACY_ALIAS==="1"?"/push-sw.js":"/app-sw.js";
const oldAlias=execFileSync("git",["show","fe9650c9:public/push-sw.js"],{cwd:root,encoding:"utf8"});
const newAlias=fs.readFileSync(path.join(root,"public","push-sw.js"),"utf8");
let version=3,oldCss=true,failNav=false;
const wire=[];
const legacyHtml='<!doctype html><html><head><link rel="stylesheet" href="'+oldPath+'"></head><body><a href="/auth">Legacy public entry</a><script>navigator.serviceWorker.register("'+legacyUrl+'",{scope:"/"});</script></body></html>';
const freshHtml='<!doctype html><html><head><meta name="ne-app-release" content="'+"a".repeat(64)+'"><link rel="stylesheet" href="'+newPath+'"></head><body><a href="/auth">Current public entry</a></body></html>';
const css="body{margin:0;font-family:system-ui}a{text-decoration:none}";
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,origin);wire.push({path:u.pathname,search:!!u.search,version,failNav});
 const send=(status,type,body,cache="no-store")=>{res.writeHead(status,{"content-type":type,"cache-control":cache,"content-length":Buffer.byteLength(body)});res.end(body);};
 if(u.pathname==="/app-sw.js")return send(200,"text/javascript",version===3?old:newSw,version===3?"max-age=86400":"no-cache,must-revalidate,max-age=0");
 if(u.pathname==="/push-sw.js")return send(200,"text/javascript",version===3?oldAlias:newAlias,version===3?"max-age=86400":"no-cache,must-revalidate,max-age=0");
 if(u.pathname==="/offline.html")return send(200,"text/html","<!doctype html><body>Public offline fallback only.</body>");
 if(u.pathname===oldPath)return oldCss?send(200,"text/css",css):send(404,"text/plain","gone");
 if(u.pathname===newPath)return version===7?send(200,"text/css",css,"public,max-age=31536000,immutable"):send(404,"text/plain","gone");
 if(u.pathname==="/"){if(failNav){req.socket.destroy();return;}return send(200,"text/html",version===3?legacyHtml:freshHtml);}
 return send(404,"text/plain","not found");
});
(async()=>{
 await new Promise((resolve,reject)=>server.listen(port,"127.0.0.1",resolve).on("error",reject));
 let browser;
 try{
   browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--disable-background-networking"]});
   const ctx=await browser.newContext({serviceWorkers:"allow"});
   await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const page=await ctx.newPage();
   await page.goto(origin+"/");
   await page.waitForFunction(()=>navigator.serviceWorker.controller);
   oldCss=false;
   await page.goto(origin+"/");
   await page.waitForFunction(async()=>{const c=await caches.open("nuestro-espacio-v3");return !!await c.match("/");});
   await page.evaluate(async()=>{localStorage.setItem("synthetic-session","keep");const c=await caches.open("unrelated-qa");await c.put("/sentinel",new Response("keep"));});
   failNav=true;
   const oldResponse=await page.goto(origin+"/?fresh-query=1",{waitUntil:"domcontentloaded"});
   await page.waitForLoadState("load");
   const legacy=await page.evaluate(()=>({hasRelease:!!document.querySelector('meta[name="ne-app-release"]'),margin:getComputedStyle(document.body).margin,text:document.body.textContent.includes("Legacy public entry"),worker:navigator.serviceWorker.controller?.scriptURL}));
   assert.equal(oldResponse.fromServiceWorker(),true);assert.equal(legacy.hasRelease,false);assert.equal(legacy.margin,"8px");assert.equal(legacy.text,true);assert.equal(new URL(legacy.worker).pathname,legacyUrl);
   // Publish exact safe worker body (only version bump) and explicit update
   // of worker transport. No localStorage/IndexedDB clearing or automatic reload.
   failNav=false;version=7;
   await page.evaluate(async()=>{
     const reg=await navigator.serviceWorker.register("/app-sw.js",{scope:"/",updateViaCache:"none"});
     await reg.update();
   });
   await page.waitForFunction(async()=>{const keys=await caches.keys();return keys.includes("nuestro-espacio-v7")&&!keys.includes("nuestro-espacio-v3");},{},{timeout:15000});
   const stillOld=await page.evaluate(()=>({text:document.body.textContent.includes("Legacy public entry"),session:localStorage.getItem("synthetic-session")}));
   assert.equal(stillOld.text,true);assert.equal(stillOld.session,"keep");
   const freshResponse=await page.goto(origin+"/?fresh-query=2",{waitUntil:"load"});
   const fresh=await page.evaluate(async()=>({release:document.querySelector('meta[name="ne-app-release"]')?.content,margin:getComputedStyle(document.body).margin,text:document.body.textContent.includes("Current public entry"),session:localStorage.getItem("synthetic-session"),worker:navigator.serviceWorker.controller?.scriptURL,cacheNames:await caches.keys(),cachedNav:!!await caches.match("/"),unrelated:await(await caches.match("/sentinel")).text()}));
   assert.equal(freshResponse.fromServiceWorker(),true);assert.equal(fresh.release,"a".repeat(64));assert.equal(fresh.margin,"0px");assert.equal(fresh.text,true);assert.equal(fresh.session,"keep");assert.equal(fresh.cachedNav,false);assert.equal(fresh.unrelated,"keep");assert.equal(new URL(fresh.worker).pathname,"/app-sw.js");
   failNav=true;
   const offlineResponse=await page.goto(origin+"/?fresh-query=3",{waitUntil:"load"});
   const offline=await page.evaluate(()=>({generic:document.body.textContent.includes("Public offline fallback only"),legacy:document.body.textContent.includes("Legacy public entry"),session:localStorage.getItem("synthetic-session")}));
   assert.equal(offlineResponse.fromServiceWorker(),true);assert.equal(offline.generic,true);assert.equal(offline.legacy,false);assert.equal(offline.session,"keep");
   const result={legacyUrl,legacy,fresh,offline,oldFallbackFromWorker:true,unchangedDocumentUntilManualReload:stillOld.text,wire:wire.filter(r=>r.path==="/"||r.path==="/app-sw.js"||r.path==="/push-sw.js")};
   fs.writeFileSync(path.join(out,"legacy-upgrade.json"),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
