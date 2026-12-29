const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('fs'); const path = require('path');
const out=process.env.QA_OUTPUT_DIR || __dirname; fs.mkdirSync(out,{recursive:true}); const app='http://127.0.0.1:18764';
const user={id:'11111111-1111-4111-8111-111111111111',email:'qa-a@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{name:'Persona QA A'},created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
const partner='22222222-2222-4222-8222-222222222222', couple='33333333-3333-4333-8333-333333333333';
const jwt=[{alg:'HS256',typ:'JWT'},{sub:user.id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.synthetic';
const session={access_token:jwt,refresh_token:'synthetic-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const profiles=[{id:user.id,name:'Persona QA A',email:user.email,avatar_url:null,anniversary_date:'2024-02-14',location:null,latitude:null,longitude:null,location_shares_until:null,location_updated_at:null},{id:partner,name:'Persona QA B',email:'qa-b@example.invalid',avatar_url:null,anniversary_date:'2024-02-14',location:null,latitude:null,longitude:null,location_shares_until:null,location_updated_at:null}];
const reqs=[], writes=[], errors=[], blocked=[], results=[], records=new Map();
const routes=[];
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--mute-audio','--disable-background-networking','--disable-features=MediaRouter']});
const ctx=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block',permissions:[]});
await ctx.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url()); if(u.origin===app) {if(req.method()!=='GET' && req.method()!=='HEAD'){blocked.push('local non-GET '+u.pathname);return route.fulfill({status:200,json:{sent:0}})}return route.continue();}
 if(u.origin!=='http://127.0.0.1:18765'){blocked.push(u.hostname);return route.abort();}
 reqs.push(req.method()+' '+u.pathname);
 const headers={'access-control-allow-origin':app,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS','access-control-expose-headers':'content-range','content-range':'0-0/0'};
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
 if(u.pathname==='/auth/v1/token')return route.fulfill({status:200,headers,json:session});
 if(u.pathname==='/auth/v1/user')return route.fulfill({status:200,headers,json:user});
 if(u.pathname==='/auth/v1/logout')return route.fulfill({status:204,headers});
 if(u.pathname.includes('/rpc/'))return route.fulfill({status:200,headers,json:null});
 const tab=u.pathname.split('/').pop(); let data=records.get(tab)||[];
 if(tab==='profiles')data=u.searchParams.has('id')?profiles.filter(p=>u.searchParams.get('id').includes(p.id)):profiles;
 if(tab==='couple_members')data=[{id:"44444444-4444-4444-8444-444444444441",couple_id:couple,user_id:user.id},{id:"44444444-4444-4444-8444-444444444442",couple_id:couple,user_id:partner}];
 if(tab==='couples')data=[{id:couple,code:'synthetic',created_by:user.id}];
 if(!['profiles','couple_members','couples'].includes(tab)){
   const matches=row=>[...u.searchParams.entries()].every(([k,v])=>!v.startsWith('eq.')||String(row[k])===v.slice(3));
   if(req.method()==='POST'){
      writes.push('POST '+tab); let body=req.postDataJSON(); let next=(Array.isArray(body)?body:[body]).map(v=>({id:require('crypto').randomUUID(),created_at:new Date().toISOString(),updated_at:new Date().toISOString(),archived_at:null,is_archived:false,watched:false,kept_at:null,cooked_count:0,favorite:false,is_favorite:false,rating:null,...v}));
      records.set(tab,[...data,...next]);data=next;
   }else if(req.method()==='PATCH'){
      writes.push('PATCH '+tab);let body=req.postDataJSON();let updated=data.filter(matches).map(v=>({...v,...body}));records.set(tab,data.map(v=>matches(v)?{...v,...body}:v));data=updated;
   }else if(req.method()==='DELETE'){writes.push('DELETE '+tab);records.set(tab,data.filter(v=>!matches(v)));data=[];}
   else if(req.method()==='GET')data=data.filter(matches);
 }
 if(req.method()==='HEAD')return route.fulfill({status:200,headers,body:''});
 const single=(req.headers().accept||'').includes('vnd.pgrst.object'); return route.fulfill({status:200,headers,json:single?(data[0]||null):data});
});
const page=await ctx.newPage();
page.on('pageerror',e=>errors.push({url:page.url().replace(app,''),message:e.message.slice(0,300)}));
async function test(name,fn){try{await fn();results.push({name,success:true})}catch(e){results.push({name,success:false,detail:e.message.slice(0,350)})}console.log(JSON.stringify(results.at(-1)));}
await test('Landing desktop',async()=>{await page.goto(app);await page.getByRole('heading',{name:/Todo lo nuestro/}).waitFor();await page.screenshot({path:path.join(out,'landing.png')});});
await test('Acceso privado sin sesión redirige',async()=>{await page.goto(app+'/panel');await page.waitForURL('**/auth',{timeout:15000});await page.locator('#li-email').waitFor();});
await test('Pantalla auth y login simulado',async()=>{await page.screenshot({path:path.join(out,'auth.png')});await page.locator('#li-email').fill(user.email);await page.locator('#li-pass').fill('Synthetic1234!');await page.locator('form').filter({has:page.locator('#li-email')}).locator('button[type=submit]').click();await page.waitForURL('**/panel',{timeout:15000});await page.waitForTimeout(1200);if(!reqs.some(s=>s.includes('/auth/v1/token')))throw Error('No se observó login mock');await page.screenshot({path:path.join(out,'panel.png')});});
for(const r of routes){await test('Ruta /'+r,async()=>{await page.goto(app+'/'+r,{waitUntil:'domcontentloaded',timeout:25000});await page.locator('main').waitFor({state:'visible',timeout:15000});if(page.url().endsWith('/auth'))throw Error('Redirección inesperada a auth');const title=await page.title();const body=await page.locator('body').innerText({timeout:10000});if(body.length<100||/Algo salió mal|Something went wrong|Internal Server Error|Application Error/i.test(body))throw Error('Página sin contenido o error: '+body.slice(0,150));if(['cine','consejero','consejero/qa'].includes(r)&&!page.url().endsWith('/panel'))throw Error('No redirige a panel');if(['mundo','juegos','dados','libros'].includes(r))await page.screenshot({path:path.join(out,r+'.png')});results.push();console.log('TITLE',r,title,body.slice(0,75).replace(/\n/g,' '));});}
await test('Tres en raya: victoria y nueva ronda',async()=>{await page.goto(app+'/juegos');await page.getByRole('button',{name:/Casilla 1:/}).waitFor({timeout:15000});for(let i of [1,4,2,5,3])await page.getByRole('button',{name:new RegExp('Casilla '+i+':')}).click();await page.getByText('¡Ganó el jugador X!').waitFor();await page.getByRole('button',{name:'Nueva ronda'}).click();await page.getByText('Turno del jugador X').waitFor();});
await test('Callback de usuario autenticado redirige al panel móvil',async()=>{await page.setViewportSize({width:390,height:844});await page.goto(app);await page.waitForURL('**/panel',{timeout:15000});await page.locator('main').waitFor({state:'visible',timeout:15000});const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);if(overflow)throw Error('overflow horizontal');await page.screenshot({path:path.join(out,'mobile-landing.png')});});
await test('Diseño móvil 390 px, panel',async()=>{await page.goto(app+'/panel');await page.waitForTimeout(1500);if(page.url().endsWith('/auth'))throw Error('sin sesión mock');const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);if(overflow)throw Error('overflow horizontal');await page.screenshot({path:path.join(out,'mobile-panel.png')});});
await page.setViewportSize({width:1366,height:900});
await test('Pelis: crear, marcar vista, calificar y borrar (mock)',async()=>{
 await page.goto(app+'/pelis');await page.getByPlaceholder('Título',{exact:true}).fill('QA Película sintética');
 await page.getByRole('button',{name:'Agregar',exact:true}).click();await page.getByText('QA Película sintética',{exact:true}).waitFor({timeout:10000});
 await page.getByRole('button',{name:'La vimos'}).click();await page.getByRole('button',{name:/vistas/i}).click();
 await page.getByRole('button',{name:'5 estrellas'}).click();await page.waitForTimeout(400);
 if(records.get('watchlist')?.[0]?.rating!==5)throw Error('rating not persisted in mock');
 await page.getByRole('button',{name:'Borrar'}).click();await page.waitForTimeout(400);
 if(records.get('watchlist')?.length!==0)throw Error('record remains');
});
await test('Recetas: crear, consultar y marcar cocinada (mock)',async()=>{
 await page.goto(app+'/recetas');await page.getByRole('button',{name:'Nueva receta'}).click();await page.getByPlaceholder('Nombre del plato').fill('QA receta sintética');
 await page.getByPlaceholder('Ingredientes (uno por línea)').fill('Agua');
 await page.getByRole('button',{name:'Guardar receta'}).click();await page.getByText('QA receta sintética',{exact:true}).waitFor({timeout:10000});
 await page.getByRole('button',{name:'Ver receta'}).click();await page.getByText('Agua',{exact:true}).waitFor();
 await page.getByRole('button',{name:'La cocinamos'}).click();await page.waitForTimeout(400);
 if(records.get('recipes')?.[0]?.cooked_count!==1)throw Error('count not persisted in mock');
 await page.getByRole('button',{name:'Borrar'}).click();await page.waitForTimeout(400);
 if(records.get('recipes')?.length!==0)throw Error('record remains');
});
await test('Promesas: registrar, completar y borrar (mock)',async()=>{
 await page.goto(app+'/promesas');await page.getByPlaceholder('¿Qué prometes?').fill('QA promesa sintética');
 await page.getByRole('button',{name:'Hacer promesa'}).click();await page.getByText('QA promesa sintética',{exact:true}).waitFor({timeout:10000});
 await page.getByRole('button',{name:'¡Cumplida!'}).click();await page.getByRole('button',{name:'cumplidas',exact:true}).click();
 await page.getByText('QA promesa sintética',{exact:true}).waitFor({timeout:10000});
 if(!records.get('promises')?.[0]?.kept_at)throw Error('status not persisted in mock');
 await page.getByRole('button',{name:'Borrar'}).click();await page.waitForTimeout(400);
 if(records.get('promises')?.length!==0)throw Error('record remains');
});
await test('Notas: crear y localizar en lista (mock)',async()=>{
 await page.goto(app+'/notas');await page.getByRole('button',{name:'Nueva nota'}).click();
 await page.getByLabel('Título',{exact:true}).fill('QA nota sintética');await page.getByLabel('Contenido',{exact:true}).fill('Prueba ficticia de QA');
 await page.getByRole('button',{name:'Guardar nota'}).click();await page.waitForTimeout(700);
 if(!records.get('notes')?.some(r=>r.title==='QA nota sintética'))throw Error('no insert in mock');
 await page.getByPlaceholder('Buscar en las notas').fill('QA nota sintética');await page.getByText('QA nota sintética',{exact:true}).waitFor({timeout:10000});
});
await test('Cerrar sesión desde ajustes, bloquear panel',async()=>{await page.goto(app+'/ajustes');await page.getByRole('button',{name:'Cerrar sesión'}).waitFor({timeout:15000});await page.getByRole('button',{name:'Cerrar sesión'}).click();await page.waitForURL('**/auth',{timeout:15000});await page.goto(app+'/panel');await page.waitForURL('**/auth',{timeout:15000});});
await browser.close();fs.writeFileSync(path.join(out,'fixed-interactions.json'),JSON.stringify({results,errors,requests:reqs.length,writes,blocked:[...new Set(blocked)]},null,2));console.log('SUMMARY',results.filter(x=>x.success).length,results.filter(x=>!x.success).length,'pageerrors',errors.length,'mock requests',reqs.length);
})().catch(e=>{console.error(e);process.exit(1)});
