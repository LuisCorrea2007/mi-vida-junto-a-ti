const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("fs");
const path = require("path");
const out = process.env.QA_OUTPUT_DIR || __dirname;
fs.mkdirSync(out, { recursive: true });
const app = process.env.QA_APP_URL || "http://127.0.0.1:18764";
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "qa-a@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "Persona QA A" },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};
const partner = "22222222-2222-4222-8222-222222222222",
  couple = "33333333-3333-4333-8333-333333333333";
const jwt =
  [
    { alg: "HS256", typ: "JWT" },
    {
      sub: user.id,
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
    .join(".") + ".synthetic";
const session = {
  access_token: jwt,
  refresh_token: "synthetic-refresh",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user,
};
const profiles = [
  {
    id: user.id,
    name: "Persona QA A",
    email: user.email,
    avatar_url: null,
    anniversary_date: "2024-02-14",
    location: null,
    latitude: null,
    longitude: null,
    location_shares_until: null,
    location_updated_at: null,
  },
  {
    id: partner,
    name: "Persona QA B",
    email: "qa-b@example.invalid",
    avatar_url: null,
    anniversary_date: "2024-02-14",
    location: null,
    latitude: null,
    longitude: null,
    location_shares_until: null,
    location_updated_at: null,
  },
];
const reqs = [],
  writes = [],
  errors = [],
  blocked = [],
  results = [];
const routes = [
  "panel",
  "nosotros",
  "recuerdos",
  "planes",
  "juntos",
  "mundo",
  "mensajes",
  "conexion",
  "cartas",
  "cupones",
  "cumplidos",
  "sorpresas",
  "dedicatorias",
  "libros",
  "rituales",
  "cuidarnos",
  "promesas",
  "calendario",
  "cerca",
  "metas",
  "tareas",
  "deseos",
  "lugares",
  "recetas",
  "pelis",
  "notas",
  "galeria",
  "videos",
  "diario",
  "canciones",
  "capsulas",
  "libro",
  "estadisticas",
  "juegos",
  "dados",
  "ruleta",
  "retos",
  "diversion",
  "trivia",
  "ajustes",
  "cine",
  "consejero",
  "consejero/qa",
  "citas",
  "fotos",
  "notas/44444444-4444-4444-8444-444444444444",
];
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    serviceWorkers: "block",
    permissions: [],
  });
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if(u.protocol==="blob:"||u.protocol==="data:")return route.continue();
    if(u.origin==="http://127.0.0.1:18551")return ["GET","HEAD"].includes(req.method())?route.continue():route.abort();
    if (u.origin === app) {
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        blocked.push("local non-GET " + u.pathname);
        return route.fulfill({ status: 200, json: { sent: 0 } });
      }
      return route.continue();
    }
    if (u.origin !== "http://127.0.0.1:18905") {
      blocked.push(u.hostname);
      return route.abort();
    }
    reqs.push(req.method() + " " + u.pathname);
    const headers = {
      "access-control-allow-origin": app,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
      "content-range": "0-0/0",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/token")
      return route.fulfill({ status: 200, headers, json: session });
    if (u.pathname === "/auth/v1/user") return route.fulfill({ status: 200, headers, json: user });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    if (u.pathname.includes("/storage/v1/object/sign/") && req.method() === "POST")
      return route.fulfill({
        status: 200,
        headers,
        json: { signedURL: "/object/sign/media/qa-image.jpg?token=synthetic" },
      });
    if (u.pathname.includes("/storage/v1/object/sign/") && req.method() === "GET")
      return route.fulfill({
        status: 200,
        headers: { ...headers, "content-type": "image/jpeg" },
        body: fs.readFileSync('/Users/eduardo/Documents/Nuestro_Espacio_Fluidez_Lab/src/assets/arcade-room.jpg'),
      });
    const tab = u.pathname.split("/").pop();
    let data = [];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = [
        { couple_id: couple, user_id: user.id },
        { couple_id: couple, user_id: partner },
      ];
    if (tab === "couples") data = [{ id: couple, code: "synthetic", created_by: user.id }];
    if (tab === "private_messages")
      data = [
        {
          id: "77777777-7777-4777-8777-777777777777",
          user_id: partner,
          content: "¿Ya tienes un plan para este fin de semana?",
          reply_to: null,
          read_at: "2026-12-27T20:00:00Z",
          created_at: "2026-12-27T19:58:00Z",
        },
        {
          id: "88888888-8888-4888-8888-888888888888",
          user_id: user.id,
          content: "Sí, tengo una idea para los dos.",
          reply_to: null,
          read_at: null,
          created_at: "2026-12-27T20:00:00Z",
        },
      ];
    if (tab === "private_message_reactions") data = [];
    if (tab === "photos")
      data = [
        {
          id: "99999999-9999-4999-8999-999999999999",
          user_id: user.id,
          file_path: "qa-image.jpg",
          caption: "Imagen de laboratorio",
          is_favorite: true,
          album_id: null,
          created_at: "2026-12-27T19:00:00Z",
        },
      ];
    if (tab === "notes" && !u.searchParams.has("id"))
      data = [
        {
          id: "44444444-4444-4444-8444-444444444444",
          user_id: user.id,
          title: "Una nota de laboratorio",
          content: "Texto ficticio para verificar el lector.",
          category: "general",
          created_at: "2026-12-27T19:00:00Z",
          is_archived: false,
        },
      ];
    if (tab === "notes" && u.searchParams.has("id"))
      data = [
        {
          id: "44444444-4444-4444-8444-444444444444",
          user_id: user.id,
          title: "Una nota de laboratorio",
          content: "Texto ficticio para verificar el lector.",
          category: "general",
          created_at: "2026-12-27T19:00:00Z",
          is_archived: false,
        },
      ];
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      writes.push(req.method() + " " + tab);
      let body;
      try {
        body = req.postDataJSON();
      } catch {}
      data = Array.isArray(body)
        ? body
        : body
          ? [{ id: "44444444-4444-4444-8444-444444444444", ...body }]
          : [];
    }
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ status: 200, headers, json: single ? data[0] || null : data });
  });
  await ctx.addInitScript(origin=>{
    if(window.top===window&&location.origin===origin){
      window.__mockPad={buttons:[],axes:[0,0],connected:true};
      Object.defineProperty(navigator,"getGamepads",{configurable:true,value:()=>window.__mockPad.connected?[{index:0,connected:true,mapping:"standard",id:"Synthetic pad",axes:window.__mockPad.axes,buttons:Array.from({length:17},(_,i)=>({pressed:window.__mockPad.buttons.includes(i),value:window.__mockPad.buttons.includes(i)?1:0}))}]:[]});
    }
  },app);
  await ctx.addInitScript(({s,origin})=>{if(window.top===window&&location.origin===origin)localStorage.setItem("sb-127-auth-token",JSON.stringify(s));},{s:session,origin:app});
  const page = await ctx.newPage();
  const initialMedia = await ctx.newCDPSession(page);
  await initialMedia.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "no-preference" }],
  });
  page.on("pageerror", (e) =>
    errors.push({ url: page.url().replace(app, ""), message: e.message.slice(0, 300) }),
  );
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, success: true });
    } catch (e) {
      results.push({ name, success: false, detail: e.message.slice(0, 350) + " | " + await page.locator(".retro-message").allTextContents().catch(()=>[]) });
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  await test("Sesión sintética", async () => {
    await page.goto(app + "/panel");
    await page.locator('main[data-screen="panel"]').waitFor({timeout:60000});
    if(!page.url().endsWith("/panel"))throw Error("Auth sintética no activa");
  });



  const child=require("node:child_process");
  const gba=path.join(out,"synthetic-qa.gba");
  child.execFileSync("python3",[path.resolve(__dirname,"../retro-synthetic-rom.py"),gba]);
  const screen=page.locator(".retro-screen canvas");
  async function until(fn,timeout=25000){const start=Date.now();while(!(await fn())){if(Date.now()-start>timeout)throw Error("timed out");await page.waitForTimeout(100);}}
  const pixel=()=>screen.evaluate(c=>Array.from(c.getContext("2d").getImageData(100,100,1,1).data));
  const color=async(name)=>{const p=await pixel();return name==="red"?p[0]>220&&p[1]<30:p[1]>220&&p[0]<30;};
  await test("Biblioteca voluntaria, persistencia tras recarga y consentimiento nuevo",async()=>{
    await page.goto(app+"/mundo");await page.getByLabel("Archivo de cartucho").waitFor();
    await page.getByLabel("Archivo de cartucho").setInputFiles(gba);
    const save=page.getByRole("button",{name:"Guardar cartucho localmente"});
    if(!await save.isDisabled())throw Error("guardado sin consentimiento");
    await page.getByLabel("Confirmo que puedo usar este archivo.").check();
    await save.click();await page.getByText("Cartucho añadido a la biblioteca local.").waitFor();
    await page.reload();await page.getByRole("button",{name:"Seleccionar synthetic-qa.gba"}).click();
    if(await page.getByLabel("Confirmo que puedo usar este archivo.").isChecked())throw Error("consentimiento reutilizado");
    await page.getByLabel("Confirmo que puedo usar este archivo.").check();await page.getByRole("button",{name:"Iniciar juego"}).click();
    await until(()=>color("green"),45000);
  });
  await test("GBA teclado configurable y mando estándar simulado con desconexión",async()=>{
    await page.locator(".retro-control-choice select").selectOption("wasd");
    await screen.focus();await page.keyboard.down("k");await until(()=>color("red"));await page.keyboard.up("k");await until(()=>color("green"));
    await page.getByLabel("Usar mando Bluetooth o USB").check();
    await page.getByText("Mando estándar conectado.").waitFor();
    await page.evaluate(()=>window.__mockPad.buttons=[1]);await until(()=>color("red"));
    await page.evaluate(()=>window.__mockPad.connected=false);await until(()=>color("green"));
    await page.evaluate(()=>{window.__mockPad.connected=true;window.__mockPad.buttons=[]});
    await page.getByRole("button",{name:"Cerrar",exact:true}).click();
    await page.getByRole("button",{name:"Seleccionar synthetic-qa.gba"}).waitFor();
  });
  await test("Biblioteca elimina solo copia mediante confirmación",async()=>{
    const close=page.getByRole("button",{name:"Cerrar",exact:true});
    if(await close.isVisible())await close.click();
    await page.getByRole("button",{name:"Quitar synthetic-qa.gba"}).click();
    await page.getByRole("button",{name:"Confirmar quitar synthetic-qa.gba"}).click();
    await page.getByText("Todavía no tienes cartuchos en la biblioteca.").waitFor();
    await page.reload();await page.getByText("Todavía no tienes cartuchos en la biblioteca.").waitFor();
  });
  await test("NDS sandbox, teclado real y controlador estándar parent bridge",async()=>{
    const close=page.getByRole("button",{name:"Cerrar",exact:true});
    if(await close.isVisible())await close.click();
    await page.getByRole("button",{name:/Nintendo DS/}).click();
    await page.getByRole("button",{name:"Abrir consola DS"}).click();
    const frame=page.frameLocator('iframe[title="Consola Nintendo DS"]');
    await frame.locator("#rom").setInputFiles("/tmp/ne-multisystem-lab/ne-qa-original.nds");
    await frame.locator("#authorized").check();await frame.locator("#start").click();
    await frame.locator("#status").filter({hasText:/Emulación iniciada/}).waitFor({timeout:90000});
    const canvas=frame.locator("#game canvas").first();
    const screenshot=async()=>canvas.screenshot({timeout:20000});
    const count=(buf)=>JSON.parse(child.execFileSync("python3",["-c","import sys,io,json;from PIL import Image;im=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGB');p=list(im.getdata());print(json.dumps([sum(r>200 and g<80 and b<80 for r,g,b in p),sum(g>200 and r<80 and b<80 for r,g,b in p)]))"],{input:buf}).toString());
    const original=count(await screenshot());if(original[0]<1000)throw Error("No framebuffer rojo: "+original);
    await canvas.click();await page.keyboard.down("z");await until(async()=>count(await screenshot())[1]>1000);await page.keyboard.up("z");await until(async()=>count(await screenshot())[0]>1000);
    await page.getByLabel("Usar mando Bluetooth o USB").check();await page.getByText("Mando estándar conectado",{exact:true}).waitFor();
    await page.evaluate(()=>window.__mockPad.buttons=[1]);await until(async()=>count(await screenshot())[1]>1000);
    await page.evaluate(()=>window.__mockPad.connected=false);await until(async()=>count(await screenshot())[0]>1000);
    await page.getByRole("button",{name:"Volver",exact:true}).click();await page.getByRole("button",{name:"Cerrar consola",exact:true}).click();
    await page.locator('iframe[title="Consola Nintendo DS"]').waitFor({state:"detached"});
  });
  await browser.close();
  fs.writeFileSync(path.join(out,"aurora-retro-results.json"),JSON.stringify({results,errors,blocked,writes},null,2));
  console.log("SUMMARY",results.filter(r=>r.success).length,results.filter(r=>!r.success).length,errors.length);
  if(results.some(r=>!r.success)||errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
