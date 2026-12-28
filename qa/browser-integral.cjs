const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('fs'); const path = require('path');
const out=process.env.QA_OUTPUT_DIR || __dirname; fs.mkdirSync(out,{recursive:true}); const app='http://127.0.0.1:18764';
const user={id:'11111111-1111-4111-8111-111111111111',email:'qa-a@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{name:'Persona QA A'},created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
const partner='22222222-2222-4222-8222-222222222222', couple='33333333-3333-4333-8333-333333333333';
const jwt=[{alg:'HS256',typ:'JWT'},{sub:user.id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.synthetic';
const session={access_token:jwt,refresh_token:'synthetic-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const profiles=[{id:user.id,name:'Persona QA A',email:user.email,avatar_url:null,anniversary_date:'2024-02-14',location:null,latitude:null,longitude:null,location_shares_until:null,location_updated_at:null},{id:partner,name:'Persona QA B',email:'qa-b@example.invalid',avatar_url:null,anniversary_date:'2024-02-14',location:null,latitude:null,longitude:null,location_shares_until:null,location_updated_at:null}];
const reqs=[], writes=[], errors=[], blocked=[], results=[];
const routes=['panel','nosotros','recuerdos','planes','juntos','mundo','mensajes','conexion','cartas','cupones','cumplidos','sorpresas','dedicatorias','libros','rituales','cuidarnos','promesas','calendario','cerca','metas','tareas','deseos','lugares','recetas','pelis','notas','galeria','videos','diario','canciones','capsulas','libro','estadisticas','juegos','dados','ruleta','retos','diversion','trivia','ajustes','cine','consejero','consejero/qa','citas','fotos','notas/44444444-4444-4444-8444-444444444444'];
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
 if(u.pathname.includes('/storage/v1/object/sign/') && req.method()==='POST')return route.fulfill({status:200,headers,json:{signedURL:'/object/sign/media/qa-image.jpg?token=synthetic'}});
 if(u.pathname.includes('/storage/v1/object/sign/') && req.method()==='GET')return route.fulfill({status:200,headers:{...headers,'content-type':'image/jpeg'},body:fs.readFileSync(path.join(__dirname,'../src/assets/arcade-room.jpg'))});
 const tab=u.pathname.split('/').pop(); let data=[];
 if(tab==='profiles')data=u.searchParams.has('id')?profiles.filter(p=>u.searchParams.get('id').includes(p.id)):profiles;
 if(tab==='couple_members')data=[{couple_id:couple,user_id:user.id},{couple_id:couple,user_id:partner}];
 if(tab==='couples')data=[{id:couple,code:'synthetic',created_by:user.id}];
 if(tab==='private_messages')data=[{id:'77777777-7777-4777-8777-777777777777',user_id:partner,content:'¿Ya tienes un plan para este fin de semana?',reply_to:null,read_at:'2026-12-27T20:00:00Z',created_at:'2026-12-27T19:58:00Z'},{id:'88888888-8888-4888-8888-888888888888',user_id:user.id,content:'Sí, tengo una idea para los dos.',reply_to:null,read_at:null,created_at:'2026-12-27T20:00:00Z'}];
 if(tab==='private_message_reactions')data=[];
 if(tab==='photos')data=[{id:'99999999-9999-4999-8999-999999999999',user_id:user.id,file_path:'qa-image.jpg',caption:'Imagen de laboratorio',is_favorite:true,album_id:null,created_at:'2026-12-27T19:00:00Z'}];
 if(tab==='notes' && !u.searchParams.has('id'))data=[{id:'44444444-4444-4444-8444-444444444444',user_id:user.id,title:'Una nota de laboratorio',content:'Texto ficticio para verificar el lector.',category:'general',created_at:'2026-12-27T19:00:00Z',is_archived:false}];
 if(tab==='notes' && u.searchParams.has('id'))data=[{id:'44444444-4444-4444-8444-444444444444',user_id:user.id,title:'Una nota de laboratorio',content:'Texto ficticio para verificar el lector.',category:'general',created_at:'2026-12-27T19:00:00Z',is_archived:false}];
 if(req.method()!=='GET' && req.method()!=='HEAD'){writes.push(req.method()+' '+tab);let body;try{body=req.postDataJSON()}catch{};data=Array.isArray(body)?body:body?[{id:'44444444-4444-4444-8444-444444444444',...body}]:[];}
 if(req.method()==='HEAD')return route.fulfill({status:200,headers,body:''});
 const single=(req.headers().accept||'').includes('vnd.pgrst.object'); return route.fulfill({status:200,headers,json:single?(data[0]||null):data});
});
const page=await ctx.newPage();
page.on('pageerror',e=>errors.push({url:page.url().replace(app,''),message:e.message.slice(0,300)}));
async function test(name,fn){try{await fn();results.push({name,success:true})}catch(e){results.push({name,success:false,detail:e.message.slice(0,350)})}console.log(JSON.stringify(results.at(-1)));}
await test('Sesión sintética',async()=>{await page.goto(app+'/auth');await page.locator('#li-email').fill(user.email);await page.locator('#li-pass').fill('Synthetic1234!');await page.locator('form').filter({has:page.locator('#li-email')}).locator('button[type=submit]').click();await page.waitForURL('**/panel');await page.locator('main[data-screen="panel"]').waitFor();});
const active=routes.filter(r=>!['cine','consejero','consejero/qa','citas','fotos'].includes(r));
for(const [width,height,mode] of [[390,844,'mobile'],[1366,900,'desktop']]){
 await page.setViewportSize({width,height});
 for(const route of active){await test(mode+' /'+route,async()=>{
  await page.goto(app+'/'+route,{waitUntil:'domcontentloaded',timeout:25000});
  const key=route.startsWith('notas/')?'nota':route;
  const main=page.locator('main[data-screen="'+key+'"]');await main.waitFor({timeout:15000});
  const arch=await main.getAttribute('data-archetype');if(!arch||arch==='default')throw Error('Arquetipo ausente');
  if(!['panel','nosotros','recuerdos','planes','juntos','nota'].includes(key)&&!(await main.locator('.feature-header').count()))throw Error('Cabecera específica ausente');
  if(await page.evaluate(()=>{const el=document.documentElement;return el.scrollWidth>innerWidth+1}))throw Error('Desbordamiento documento');
  if(await page.getByRole('navigation',{name:'Navegación principal'}).getByRole('link').count()!==5)throw Error('Navegación inconsistente');
  const body=await main.innerText();if(/Algo salió mal|Something went wrong|Internal Server Error|Application Error/i.test(body))throw Error('Error visible');
  await page.waitForTimeout(300);await page.screenshot({path:path.join(out,mode+'-'+key+'.png')});
 });}
}
await test('Mensajes: compositor visible y reacción accesible en móvil',async()=>{await page.setViewportSize({width:390,height:844});await page.goto(app+'/mensajes');await page.getByRole('log',{name:'Conversación privada'}).waitFor();await page.getByText('¿Ya tienes un plan para este fin de semana?').waitFor();const composer=await page.getByRole('button',{name:'Enviar',exact:true}).boundingBox(),navbar=await page.getByRole('navigation',{name:'Navegación principal'}).boundingBox();if(!composer||!navbar||composer.y+composer.height>navbar.y+2)throw Error('Compositor cubierto por barra inferior');await page.getByRole('button',{name:'Reaccionar'}).first().click();await page.getByRole('button',{name:'Reacción heart'}).waitFor();await page.screenshot({path:path.join(out,'mobile-chat-reaction.png')});});
await test('Galería: buscar y limpiar sin perder fotos',async()=>{await page.goto(app+'/galeria');await page.getByRole('textbox',{name:'Buscar fotos por descripción'}).fill('inexistente');await page.getByText('No hay fotos con estos filtros').waitFor();await page.getByRole('button',{name:'Limpiar búsqueda de fotos'}).click();await page.getByRole('button',{name:'Abrir foto: Imagen de laboratorio'}).waitFor();});
await test('Hoja de creación accesible, móvil y teclado',async()=>{await page.goto(app+'/metas');await page.getByRole('button',{name:'Nueva meta'}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();if(await dialog.getAttribute('data-ne-presentation')!=='sheet')throw Error('No es hoja móvil');const bounds=await dialog.boundingBox();if(!bounds||bounds.x>2||bounds.width<386||bounds.y+bounds.height>846)throw Error('Hoja fuera de pantalla');await page.getByLabel('¿Qué quieren lograr?').fill('Meta ficticia sin guardar');await page.screenshot({path:path.join(out,'mobile-goal-sheet.png')});await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});});
await test('Conexión: pestañas legibles a 320 px',async()=>{await page.setViewportSize({width:320,height:640});await page.goto(app+'/conexion');await page.getByRole('tab',{name:'Gratitud'}).waitFor();if(!(await page.getByRole('tab',{name:'Gratitud'}).isVisible()))throw Error('Etiqueta oculta');await page.getByRole('tab',{name:'Gratitud'}).click();if(await page.getByRole('tab',{name:'Gratitud'}).getAttribute('aria-selected')!=='true')throw Error('No seleccionada');});
await test('Transición del indicador: medición rAF en Chrome local',async()=>{await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'no-preference'});await page.goto(app+'/panel');await page.getByRole('navigation',{name:'Navegación principal'}).waitFor();const sampling=page.evaluate(()=>new Promise(resolve=>{const start=performance.now();let prev=start;const delays=[];function frame(now){delays.push(now-prev);prev=now;if(now-start<600)requestAnimationFrame(frame);else resolve(delays.slice(1));}requestAnimationFrame(frame)}));await page.getByRole('navigation',{name:'Navegación principal'}).getByRole('link',{name:'Nosotros'}).click();await page.waitForURL('**/nosotros');const delays=await sampling;const sorted=[...delays].sort((a,b)=>a-b);const p95=sorted[Math.floor(sorted.length*.95)]??0;const result={sampleFrames:delays.length,p95FrameMs:Number(p95.toFixed(2)),avgFrameMs:Number((delays.reduce((a,b)=>a+b,0)/Math.max(1,delays.length)).toFixed(2)),longFrames:delays.filter(x=>x>25).length,environment:'local Chrome headless, synthetic user, 600ms sample; not a device-independent FPS guarantee'};fs.writeFileSync(path.join(out,'motion-sample.json'),JSON.stringify(result,null,2));if(delays.length<5)throw Error('Muestreo insuficiente');});
await test('Preferencia de movimiento reducido: indicador sin transición',async()=>{await page.emulateMedia({reducedMotion:'reduce'});await page.goto(app+'/panel');await page.getByRole('navigation',{name:'Navegación principal'}).waitFor();let dur=await page.locator('.area-nav-list').evaluate(el=>getComputedStyle(el,'::before').transitionDuration);if(dur!=='0s')throw Error('Movimiento no reducido '+dur);await page.getByRole('link',{name:'Nosotros',exact:true}).click();await page.waitForURL('**/nosotros');await page.getByRole('link',{name:'Recuerdos',exact:true}).click();await page.waitForURL('**/recuerdos');});
await test('Cerrar sesión y bloquear rutas',async()=>{await page.goto(app+'/ajustes');await page.getByRole('button',{name:'Cerrar sesión'}).click();await page.waitForURL('**/auth');await page.goto(app+'/recuerdos');await page.waitForURL('**/auth');});
await browser.close();fs.writeFileSync(path.join(out,'integral-results.json'),JSON.stringify({results,errors,requests:reqs.length,writes,blocked:[...new Set(blocked)]},null,2));console.log('SUMMARY',results.filter(x=>x.success).length,results.filter(x=>!x.success).length,'pageerrors',errors.length,'mock requests',reqs.length);if(results.some(x=>!x.success)||errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
