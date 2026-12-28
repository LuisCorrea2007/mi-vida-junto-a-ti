// Shared service worker: static application shell + private push notifications.
// Never store private navigations or API responses in the shared HTTP cache.
const CACHE = "nuestro-espacio-v3";
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("nuestro-espacio")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const req=event.request;
  if(req.method!=="GET")return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return;
  if(req.mode==="navigate"){
    const isPublic=url.pathname==="/"||url.pathname==="/auth";
    event.respondWith(fetch(req).then(async res=>{
      if(isPublic&&res.ok&&!url.search&&!url.hash){const cache=await caches.open(CACHE);await cache.put(req,res.clone());}
      return res;
    }).catch(async()=>{
      return (isPublic?await caches.match(req):undefined)||await caches.match("/")||new Response("Sin conexión. Vuelve a intentarlo.",{status:503,headers:{"content-type":"text/plain; charset=utf-8"}});
    }));
    return;
  }
  // Only versioned bundler assets and known public icons (no arbitrary JSON or same-origin API).
  if(url.pathname.startsWith("/assets/")||/^\/(icon-192\.png|icon-512\.png|icon-maskable-512\.png|apple-touch-icon\.png|favicon\.png|brand-mark\.svg|manifest\.json)$/.test(url.pathname)){
    event.respondWith(caches.match(req).then(cached=>cached||fetch(req).then(async res=>{
      if(res.ok){const cache=await caches.open(CACHE);await cache.put(req,res.clone());}
      return res;
    })));
  }
});
function safeLink(value){
  try{
    if(typeof value!=="string"||!value.startsWith("/")||value.startsWith("//")||value.includes("\\"))return "/panel";
    const url=new URL(value,self.location.origin);
    if(url.origin!==self.location.origin)return "/panel";
    return url.pathname+url.search;
  }catch{return "/panel";}
}
self.addEventListener("push",(event)=>{
  let data={title:"Nuestro Espacio",body:"Hay algo nuevo para ti",link:"/panel"};
  try{if(event.data)data={...data,...event.data.json()};}catch{}
  const link=safeLink(data.link);
  event.waitUntil(self.registration.showNotification(String(data.title).slice(0,140),{
    body:String(data.body).slice(0,300),icon:"/icon-192.png?v=3",badge:"/icon-192.png?v=3",tag:link,data:{link}
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const url=new URL(safeLink(event.notification.data?.link),self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async clients=>{
    const open=clients.find(c=>"focus" in c);
    if(open){await open.navigate(url);return open.focus();}
    return self.clients.openWindow(url);
  }));
});
