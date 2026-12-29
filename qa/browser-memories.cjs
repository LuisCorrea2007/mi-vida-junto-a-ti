// Local-only synthetic end-to-end test. Never use a real account or backend URL.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const out = process.env.QA_OUTPUT_DIR || "/tmp/aurora-recuerdos-browser";
fs.mkdirSync(out, { recursive: true });
const app = process.env.QA_APP_URL || "http://127.0.0.1:18821";
const backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18822";
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(app) && /^http:\/\/127\.0\.0\.1:\d+$/.test(backend));
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "qa-memory@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "Persona QA" },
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
const uid = (n) => "aaaaaaaa-aaaa-4aaa-8aaa-" + String(n).padStart(12, "0");
const records = {
  profiles: [
    { id: user.id, name: "Persona QA", avatar_url: null, anniversary_date: "2024-02-14" },
    { id: partner, name: "Pareja QA", avatar_url: null, anniversary_date: "2024-02-14" },
  ],
  couple_members: [
    { id: "44444444-4444-4444-8444-444444444441", couple_id: couple, user_id: user.id },
    { id: "44444444-4444-4444-8444-444444444442", couple_id: couple, user_id: partner },
  ],
  couples: [{ id: couple, code: "synthetic", created_by: user.id }],
  photos: [
    {
      id: uid(1),
      user_id: user.id,
      file_path: `photos/${user.id}/a.jpg`,
      caption: "Café del aniversario",
      taken_at: "2025-02-03",
      created_at: "2026-09-01T12:00:00Z",
      album_id: null,
      is_favorite: false,
    },
    {
      id: uid(2),
      user_id: partner,
      file_path: `photos/${partner}/b.jpg`,
      caption: "Paseo de abril",
      taken_at: null,
      created_at: "2026-04-03T12:00:00Z",
      album_id: null,
      is_favorite: false,
    },
  ],
  notes: [
    {
      id: uid(3),
      user_id: user.id,
      title: "Carta de febrero",
      created_at: "2025-02-04T12:00:00Z",
      scheduled_date: null,
      is_archived: false,
    },
    {
      id: uid(4),
      user_id: user.id,
      title: "NOTA_ARCHIVADA",
      created_at: "2025-02-04T12:00:00Z",
      scheduled_date: null,
      is_archived: true,
    },
    {
      id: uid(5),
      user_id: user.id,
      title: "NOTA_FUTURA",
      created_at: "2025-02-04T12:00:00Z",
      scheduled_date: "2099-01-01",
      is_archived: false,
    },
  ],
  videos_diarios: [
    {
      id: uid(6),
      user_id: user.id,
      titulo: "Video de febrero",
      created_at: "2025-02-05T12:00:00Z",
    },
  ],
  events: [
    { id: uid(7), user_id: user.id, title: "Cita de febrero", date: "2025-02-02" },
    { id: uid(8), user_id: user.id, title: "CITA_FUTURA", date: "2099-02-01" },
  ],
  milestones: [
    { id: uid(9), user_id: partner, title: "Primer viaje", date: "2025-02-01" },
    { id: uid(10), user_id: user.id, title: "HITO_FUTURO", date: "2099-01-01" },
  ],
  albums: [],
  photo_reactions: [],
  photo_comments: [],
};
const results = [],
  requests = [],
  errors = [],
  unexpected = [],
  writes = [];
let jpeg = Buffer.alloc(0),
  denySelected = false,
  denyMilestone = false,
  denyDirect = false,
  denyDownload = false,
  denyAfterDownload = false,
  uploads = 0,
  unlinkOnPrintPhoto = false;
const pinnedHistory=[];
let holdAnnual=false,holdReachedResolve,holdReleaseResolve,holdDoneResolve;
let holdScope=false,scopeReachedResolve,scopeReleaseResolve,scopeReads=0;
const bUser={...user,id:"55555555-5555-4555-8555-555555555555",email:"qa-other@example.invalid"};
const bJwt=[{alg:"HS256",typ:"JWT"},{sub:bUser.id,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString("base64url")).join(".")+".synthetic";
const bSession={...session,user:bUser,access_token:bJwt,refresh_token:"synthetic-refresh-b"};
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    timezoneId:"America/Guayaquil",
    hasTouch: true,
    isMobile: true,
    acceptDownloads: true,
    serviceWorkers: "block",
  });
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      method = req.method();
    if (u.origin === app) {
      if (["GET", "HEAD"].includes(method)) return route.continue();
      return route.fulfill({ status: 200, json: { sent: 0 } });
    }
    if (u.origin !== backend) {
      unexpected.push(u.origin);
      return route.abort();
    }
    const headers = {
      "access-control-allow-origin": app,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
      "content-range": "0-0/0",
    };
    requests.push(method + " " + u.pathname + " " + u.search);
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/token")
      return route.fulfill({ status: 200, headers, json: session });
    if (u.pathname === "/auth/v1/user") return route.fulfill({ status: 200, headers, json: user });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.includes("/storage/v1/object/sign/") && method === "POST")
      return route.fulfill({
        status: 200,
        headers,
        json: { signedURL: "/object/sign/media/qa.jpg?token=synthetic" },
      });
    if (u.pathname.includes("/storage/v1/object/sign/") && method === "GET")
      return route.fulfill({
        status: 200,
        headers: { ...headers, "content-type": "image/jpeg" },
        body: jpeg,
      });
    if (u.pathname.includes("/storage/v1/object/") && method === "GET") {
      if(!u.pathname.includes("/sign/"))pinnedHistory.push(req.headers().authorization===`Bearer ${jwt}`);
      if(unlinkOnPrintPhoto){unlinkOnPrintPhoto=false;records.couple_members=records.couple_members.filter(row=>row.user_id===user.id);}
      if(u.pathname.endsWith("/hostile.jpg"))return route.fulfill({status:200,headers:{...headers,"content-type":"image/jpeg"},body:Buffer.from([255,216,255,192,0,11,8,255,255,255,255,1,1,17,0,255,217])});
      if (denyAfterDownload) denySelected = true;
      return denyDownload
        ? route.fulfill({ status: 403, headers, json: { message: "Forbidden QA" } })
        : route.fulfill({
            status: 200,
            headers: { ...headers, "content-type": "image/jpeg" },
            body: jpeg,
          });
    }
    if (u.pathname.includes("/storage/v1/object/") && method === "POST") {
      uploads++;
      return route.fulfill({ status: 200, headers, json: { Key: u.pathname } });
    }
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    const table = u.pathname.split("/").pop();
    let rows = records[table] ?? [];
    if(table==="couple_members"&&u.searchParams.get("select")==="id,user_id,couple_id"){
      scopeReads++;
      if(holdScope){
        holdScope=false;scopeReachedResolve();
        await new Promise(resolve=>{scopeReleaseResolve=resolve;});
      }
    }
    if(u.searchParams.get("select")?.includes("taken_at")&&u.searchParams.has("or")){
      const bearer=req.headers().authorization;
      pinnedHistory.push(bearer===`Bearer ${jwt}`||bearer===`Bearer ${bJwt}`);
      if(holdAnnual&&bearer===`Bearer ${jwt}`){
        holdAnnual=false;holdReachedResolve();
        await new Promise(resolve=>{holdReleaseResolve=resolve;});
        try{return await route.fulfill({status:200,headers:{...headers,"content-range":"0-0/1"},json:[{...rows[0],caption:"LATE OTHER ACCOUNT HISTORY CANARY"}]});}
        catch{return;}
        finally{holdDoneResolve();}
      }
    }
    if(req.headers().authorization===`Bearer ${bJwt}`){
      rows=table==="profiles"?[{id:bUser.id,name:"Otro usuario QA",anniversary_date:null}]:[];
    }
    const filter = (row) =>
      [...u.searchParams.entries()].every(([key, value]) => {
        if(key==="or"&&table==="photos"&&value.includes("taken_at.gte.")){
          const year=value.match(/taken_at\.gte\.(\d{4})-01-01/)?.[1];assert(year,"Expected explicit bounded capture-date filter");
          const capture=typeof row.taken_at==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(row.taken_at)&&row.taken_at>="0001-01-01"&&row.taken_at<="9999-12-31"?row.taken_at:row.created_at;
          if(capture===row.taken_at)return capture.startsWith(year+"-");
          const lower=value.match(/created_at\.gte\.([^,]+)/)?.[1],upper=value.match(/created_at\.lt\.([^,]+)/)?.[1];
          assert(lower&&upper,"Local timestamp bounds required");
          return new Date(capture).getTime()>=new Date(lower).getTime()&&new Date(capture).getTime()<new Date(upper).getTime();
        }
        if (value.startsWith("eq."))
          return (
            String(row[key]) === value.slice(3) &&
            !(denyDirect && table === "photos" && key === "id")
          );
        if (value.startsWith("in.("))
          return (
            value.slice(4, -1).split(",").includes(row[key]) &&
            !(denySelected && row.id === uid(1)) &&
            !(denyMilestone && row.id === uid(9))
          );
        if (value.startsWith("lt.")) return String(row[key]) < value.slice(3);
        if (value.startsWith("gte.")) return String(row[key]) >= value.slice(4);
        if (value.startsWith("lte.")) return String(row[key]) <= value.slice(4);
        return true;
      });
    if (method === "PATCH") {
      const matching = rows.filter(filter).filter((r) => r.user_id === user.id);
      writes.push({ method, table, count: matching.length, body: req.postDataJSON() });
      matching.forEach((row) => Object.assign(row, req.postDataJSON()));
      rows = matching;
    } else if (method === "POST") {
      const body = req.postDataJSON(),
        items = Array.isArray(body) ? body : [body];
      rows = items.map((r, i) => ({
        id: uid(100 + uploads + i),
        created_at: new Date().toISOString(),
        taken_at: null,
        caption: null,
        is_favorite: false,
        ...r,
      }));
      records[table] = [...(records[table] ?? []), ...rows];
      writes.push({ method, table, count: rows.length, body });
    } else if (method === "GET" || method === "HEAD") {
      rows = rows.filter(filter);
      const total=rows.length;
      if (u.searchParams.get("order")?.startsWith("created_at.desc"))
        rows = [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const start = Number(u.searchParams.get("offset") || 0),
        limit = Number(u.searchParams.get("limit") || rows.length);
      rows = rows.slice(start, start + limit);
      headers["content-range"]=rows.length?`${start}-${start+rows.length-1}/${total}`:`*/${total}`;
    }
    if (method === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ status: 200, headers, json: single ? (rows[0] ?? null) : rows });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(String(e)));
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e).slice(0, 500) });
      await page.screenshot({ path: path.join(out, `fail-${results.length}.png`) }).catch(() => {});
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  await test("Inicio sintético e imagen original", async () => {
    await page.goto(app + "/auth");
    await page.waitForTimeout(2000);
    await page.locator("#li-email").fill(user.email);
    await page.locator("#li-pass").fill("Synthetic1234!");
    await page
      .locator("form")
      .filter({ has: page.locator("#li-email") })
      .locator("button[type=submit]")
      .click();
    await page.waitForURL("**/panel");
    const data = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 2600;
      c.height = 1300;
      const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, c.width, c.height);
      g.addColorStop(0, "#a23f6f");
      g.addColorStop(1, "#294f89");
      x.fillStyle = g;
      x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = "#fff";
      x.font = "72px sans-serif";
      x.fillText("Synthetic QA", 100, 100);
      return c.toDataURL("image/jpeg", 0.97).split(",")[1];
    });
    jpeg = Buffer.from(data, "base64");
  });
  await test("Timeline: fechas, filtros y exclusión de privados archivados/futuros", async () => {
    await page.goto(app + "/recuerdos");
    const tl = page.getByRole("region", { name: "Línea de tiempo" });
    await tl.getByText("Café del aniversario", { exact: true }).waitFor();
    assert.equal(await tl.getByText("Carta de febrero", { exact: true }).count(), 1);
    assert.equal(await tl.getByText("Video de febrero", { exact: true }).count(), 1);
    assert.equal(await tl.getByText("Cita de febrero", { exact: true }).count(), 1);
    await tl.getByText("Primer viaje", { exact: true }).waitFor();
    for (const absent of ["NOTA_ARCHIVADA", "NOTA_FUTURA", "CITA_FUTURA", "HITO_FUTURO"])
      assert.equal(await tl.getByText(absent, { exact: true }).count(), 0);
    await page.locator("#memory-month").selectOption("2025-02");
    await page.locator("#memory-kind").selectOption("foto");
    await page.locator("#memory-search").fill("CAFE");
    await tl.getByText("1 recuerdo encontrado", { exact: true }).waitFor();
    await page.screenshot({ path: path.join(out, "timeline-mobile.png"), fullPage: true });
  });
  await test("Hitos del diario: filtro, enlace y RLS de exportación", async () => {
    await page.locator("#memory-kind").selectOption("hito");
    await page.locator("#memory-search").fill("");
    const row = page.getByRole("link", { name: /Primer viaje/ });
    await row.waitFor();
    assert.equal(await row.getAttribute("href"), "/diario");
    assert.equal(await page.getByText("HITO_FUTURO", { exact: true }).count(), 0);
    denyMilestone = true;
    await page.getByRole("button", { name: "Descargar PDF" }).click();
    await page
      .getByText(/Los recuerdos cambiaron/)
      .last()
      .waitFor();
    await page.getByRole("button", { name: "Descargar PDF" }).waitFor();
    denyMilestone = false;
    const dlWait = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar PDF" }).click();
    const dl = await dlWait;
    await dl.saveAs(path.join(out, "hito-privado.pdf"));
    assert(requests.some((r) => r.includes("/rest/v1/milestones") && r.includes("id=in.")));
    await page.locator("#memory-kind").selectOption("foto");
    await page.locator("#memory-search").fill("CAFE");
  });
  await test("PDF real descargado: una página, JPEG válido y acceso revalidado", async () => {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar PDF" }).click();
    const dl = await downloadPromise;
    await dl.saveAs(path.join(out, "recuerdo-synthetic.pdf"));
    const bytes = fs.readFileSync(path.join(out, "recuerdo-synthetic.pdf"));
    assert(bytes.toString("ascii", 0, 8) === "%PDF-1.4");
    assert(bytes.toString("latin1").includes("/Count 1"));
    assert(bytes.length > 10000);
    assert(requests.some((r) => r.includes("id=in.")));
    assert(requests.some((r) => r.includes("/storage/v1/object/") && !r.includes("/sign/")));
  });
  await test("Revocación de acceso impide exportar datos de caché", async () => {
    denySelected = true;
    let downloaded = false;
    const listener = () => {
      downloaded = true;
    };
    page.on("download", listener);
    await page.getByRole("button", { name: "Descargar PDF" }).click();
    await page
      .getByText(/Los recuerdos cambiaron/)
      .last()
      .waitFor();
    await page.getByRole("button", { name: "Descargar PDF" }).waitFor();
    assert.equal(downloaded, false);
    page.off("download", listener);
    denySelected = false;
  });
  await test("Revocación durante el renderizado impide la descarga", async () => {
    denyAfterDownload = true;
    let downloaded = false;
    const listener = () => {
      downloaded = true;
    };
    page.on("download", listener);
    try {
      await page.getByRole("button", { name: "Descargar PDF" }).click();
      await page
        .getByText(/Los recuerdos cambiaron/)
        .last()
        .waitFor();
      await page.getByRole("button", { name: "Descargar PDF" }).waitFor();
      assert.equal(denySelected, true, "Debe revocarse durante una descarga de foto");
      assert.equal(downloaded, false);
    } finally {
      page.off("download", listener);
      denySelected = false;
      denyAfterDownload = false;
    }
  });
  await test("Foto sin permiso de almacenamiento: PDF conserva título y avisa", async () => {
    denyDownload = true;
    const dlWait = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar PDF" }).click();
    const dl = await dlWait;
    await dl.saveAs(path.join(out, "recuerdo-sin-foto.pdf"));
    await page.getByText(/1 fotos no estaban disponibles/).waitFor();
    denyDownload = false;
  });
  await test("Álbum inteligente por captura y permiso del propietario", async () => {
    await page.goto(app + "/galeria");
    await page.getByRole("button", { name: /febrero de 2025 · 1/ }).click();
    assert.equal(
      await page.getByRole("button", { name: "Abrir foto: Café del aniversario" }).count(),
      1,
    );
    assert.equal(await page.getByRole("button", { name: "Abrir foto: Paseo de abril" }).count(), 0);
    await page.getByRole("button", { name: "Abrir foto: Café del aniversario" }).click();
    await page.locator("#photo-memory-date").fill("2024-12-12");
    await page.getByRole("button", { name: "Guardar fecha" }).click();
    await page.getByText("Fecha del recuerdo guardada").waitFor();
    assert.equal(records.photos[0].taken_at, "2024-12-12");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Abrir foto: Paseo de abril" }).click();
    assert.equal(await page.locator("#photo-memory-date").count(), 0);
    await page.keyboard.press("Escape");
    await page.screenshot({ path: path.join(out, "gallery-mobile.png"), fullPage: true });
  });
  await test("Carga JPEG: dimensiones reales comprimidas; formato inválido bloqueado", async () => {
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: "sintetica.jpg", mimeType: "image/jpeg", buffer: jpeg });
    await page.getByText("1 foto subida", { exact: true }).waitFor();
    const row = records.photos.at(-1);
    assert.equal(row.width, 2000);
    assert.equal(row.height, 1000);
    assert(row.file_size < jpeg.length);
    assert.equal(uploads, 1);
    await page.locator("input[type=file]").setInputFiles({
      name: "mal.svg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("<svg onload='alert(1)'/>"),
    });
    await page.getByText(/Formato no compatible/).waitFor();
    assert.equal(uploads, 1);
    await page.getByText("Optimizar JPEG nuevos en este dispositivo").click();
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: "original.jpg", mimeType: "image/jpeg", buffer: jpeg });
    await page.waitForFunction(() => {
      const input = document.querySelector("input[type=file]");
      return input && !input.value && !document.querySelector("progress");
    });
    assert.equal(records.photos.at(-1).width, 2600);
    assert.equal(records.photos.at(-1).file_size, jpeg.length);
    assert.equal(uploads, 2);
  });
  await test("Responsive ancho 280 DPR 3, sin desbordamiento", async () => {
    await page.setViewportSize({ width: 280, height: 680 });
    for (const sub of ["galeria", "recuerdos"]) {
      await page.goto(app + "/" + sub);
      await page
        .getByRole("heading", {
          name: sub === "galeria" ? "Galería" : "Línea de tiempo",
          exact: true,
        })
        .waitFor();
      await page.waitForTimeout(400);
      const size = await page.evaluate(() => ({
        w: document.documentElement.clientWidth,
        s: document.documentElement.scrollWidth,
      }));
      assert(size.s <= size.w + 1, `${sub} overflow ${size.s} > ${size.w}`);
    }
  });
  await test("Reflujo con texto al 200% y escritorio", async () => {
    await page.setViewportSize({ width: 320, height: 800 });
    for (const sub of ["galeria", "recuerdos"]) {
      await page.goto(app + "/" + sub);
      await page
        .getByRole("heading", {
          name: sub === "galeria" ? "Galería" : "Línea de tiempo",
          exact: true,
        })
        .waitFor();
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await page.waitForTimeout(250);
      const size = await page.evaluate(() => ({
        w: document.documentElement.clientWidth,
        s: document.documentElement.scrollWidth,
      }));
      assert(size.s <= size.w + 1, `${sub} overflow al 200% ${size.s} > ${size.w}`);
    }
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto(app + "/recuerdos");
    await page.getByRole("link", { name: "Ver línea de tiempo" }).click();
    await page.getByRole("heading", { name: "Línea de tiempo", exact: true }).waitFor();
    await page.screenshot({ path: path.join(out, "timeline-desktop.png") });
  });
  await test("Galería grande: render limitado, firma diferida y carga progresiva", async () => {
    for (let i = 0; i < 120; i++)
      records.photos.push({
        id: uid(500 + i),
        user_id: user.id,
        file_path: `photos/${user.id}/fixture-${i}.jpg`,
        caption: `Fixture ${i}`,
        taken_at: null,
        created_at: "2026-03-01T12:00:00Z",
        album_id: null,
        is_favorite: false,
      });
    const countSigned = () =>
      requests.filter((s) => s.startsWith("POST /storage/v1/object/sign/")).length;
    const before = countSigned();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(app + "/galeria");
    await page.waitForFunction(() => document.querySelectorAll(".memory-tile").length === 100);
    await page.waitForTimeout(800);
    assert.equal(await page.locator(".memory-tile").count(), 100);
    assert(countSigned() - before <= 25, "Se firmaron demasiadas imágenes al inicio");
    await page.getByRole("button", { name: /Mostrar más fotos/ }).click();
    assert.equal(await page.locator(".memory-tile").count(), records.photos.length);
    await page.getByRole("button", { name: "Abrir foto: Fixture 119" }).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
  });
  await test("Inicio: un día como hoy usa fecha de captura y abre la foto exacta", async () => {
    const d = new Date();
    let day = d.getDate(),
      month = d.getMonth() + 1,
      year = d.getFullYear() - 1;
    if (month === 2 && day === 29) year = d.getFullYear() - 4;
    const same = year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const uploaded = "2026-01-01T12:00:00Z";
    records.photos.push({
      id: uid(45),
      user_id: user.id,
      file_path: `photos/${user.id}/aniversario.jpg`,
      caption: "ANIVERSARIO_CAPTURADO",
      taken_at: same,
      created_at: uploaded,
      album_id: null,
      is_favorite: false,
    });
    records.notes.push(
      {
        id: uid(46),
        user_id: user.id,
        title: "ANIVERSARIO_NOTA_ARCHIVADA",
        created_at: same + "T12:00:00Z",
        scheduled_date: null,
        is_archived: true,
      },
      {
        id: uid(47),
        user_id: user.id,
        title: "ANIVERSARIO_NOTA_PROGRAMADA",
        created_at: same + "T12:00:00Z",
        scheduled_date: "2099-01-01",
        is_archived: false,
      },
    );
    await page.goto(app + "/panel");
    const card = page.getByRole("heading", { name: "Un día como hoy" }).locator("xpath=../..");
    const link = card.getByRole("link", { name: /ANIVERSARIO_CAPTURADO/ });
    await link.waitFor();
    assert.equal(await card.getByText("ANIVERSARIO_NOTA_ARCHIVADA", { exact: true }).count(), 0);
    assert.equal(await card.getByText("ANIVERSARIO_NOTA_PROGRAMADA", { exact: true }).count(), 0);
    await link.click();
    await page.waitForURL("**/galeria?foto=" + uid(45));
    await page.getByRole("dialog").waitFor();
  });
  await test("Enlace directo de foto revocado no abre visor", async () => {
    denyDirect = true;
    await page.goto(app + "/galeria?foto=" + uid(45));
    await page.getByText(/La foto no está disponible o ya no tienes acceso/).waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    denyDirect = false;
  });
  await test("Nuestra historia: mes completo, navegación, foto exacta y año por captura", async()=>{
    records.photos=[
      {id:uid(800),user_id:user.id,file_path:`photos/${user.id}/captura.jpg`,caption:"CAPTURA 2020",created_at:"2021-01-10T12:00:00Z",taken_at:"2020-02-01",is_favorite:false},
      {id:uid(801),user_id:partner,file_path:`photos/${partner}/carga.jpg`,caption:"CARGA 2020",created_at:"2020-02-02T12:00:00Z",taken_at:null,is_favorite:false},
      {id:uid(802),user_id:user.id,file_path:`photos/${user.id}/otra.jpg`,caption:"OTRO 2021",created_at:"2021-02-02T12:00:00Z",taken_at:null,is_favorite:false},
      {id:uid(803),user_id:user.id,file_path:`photos/${user.id}/frontera.jpg`,caption:"BORDE 2020",created_at:"2021-01-01T02:00:00Z",taken_at:null,is_favorite:false},
    ];
    records.notes=[];records.events=[];records.milestones=[];records.videos_diarios=[];
    await page.goto(app+"/recuerdos");
    const tl=page.getByRole("region",{name:"Línea de tiempo"});
    const recap=page.locator('section[aria-labelledby="history-recap-title"]');
    await recap.getByRole("heading",{name:/febrero de 2021/i}).waitFor();
    await page.getByLabel("Elegir mes de recuerdos").fill("2020-02");
    await recap.getByRole("heading",{name:/febrero de 2020/i}).waitFor();
    await recap.getByText("2 recuerdos del mes · 2 días representados",{exact:true}).waitFor();
    assert.equal(await recap.getByRole("link",{name:"CAPTURA 2020"}).getAttribute("href"),"/galeria?foto="+uid(800));
    await recap.getByRole("button",{name:"Mes anterior"}).click();
    await recap.getByText("Este mes aún no tiene recuerdos.",{exact:true}).waitFor();
    await recap.getByRole("button",{name:"Mes siguiente"}).click();
    await recap.getByRole("link",{name:"Libro 2020"}).click();
    await page.waitForURL("**/libro?year=2020");
    await page.getByText("CAPTURA 2020",{exact:true}).waitFor();
    await page.getByText("CARGA 2020",{exact:true}).waitFor();
    await page.getByText("BORDE 2020",{exact:true}).waitFor();
    assert.equal(await page.getByText("OTRO 2021",{exact:true}).count(),0);
    assert.equal(await page.getByLabel("Seleccionar año del álbum").inputValue(),"2020");
    await page.screenshot({path:path.join(out,"history-book-mobile.png"),fullPage:true});
  });
  await test("Libro anual: impresión explícita completa, texto y retiro de acceso durante preparación",async()=>{
    await page.evaluate(()=>{
      window.__historyPrint=[];
      window.print=()=>{
        const images=[...document.querySelectorAll('img[data-history-print-photo="true"]')];
        window.__historyPrint.push({count:images.length,all:images.every(img=>img.complete&&img.naturalWidth>0&&img.src.startsWith("blob:"))});
      };
    });
    const print=page.getByRole("button",{name:"Imprimir / PDF"}),text=page.getByRole("button",{name:"Solo texto"});
    await print.click();
    await page.waitForFunction(()=>window.__historyPrint.length===1);
    assert.deepEqual(await page.evaluate(()=>window.__historyPrint[0]),{count:3,all:true});
    const annualPdf=await page.pdf({path:path.join(out,"annual-private-photo.pdf"),format:"A4",printBackground:true});
    assert.equal(annualPdf.toString("ascii",0,4),"%PDF");assert(annualPdf.length>10000);
    await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
    await text.click();
    await page.waitForFunction(()=>window.__historyPrint.length===2);
    assert.equal(await page.evaluate(()=>window.__historyPrint[1].count),0);
    const textPdf=await page.pdf({path:path.join(out,"annual-private-text.pdf"),format:"A4",printBackground:true});
    assert.equal(textPdf.toString("ascii",0,4),"%PDF");assert(textPdf.length>1000);
    await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
    // Ensure the current preview is already loaded; only a new explicitly
    // prepared image retrieval can synchronously simulate unlink.
    await page.locator("figure").first().scrollIntoViewIfNeeded();
    await page.locator('figure img[src^="blob:"]').first().waitFor();
    unlinkOnPrintPhoto=true;
    await print.click();
    await page.getByText(/No se pudo verificar o preparar el libro/).waitFor();
    assert.equal(await page.evaluate(()=>window.__historyPrint.length),2);
    assert.equal(unlinkOnPrintPhoto,false);
    records.couple_members=[{id:"44444444-4444-4444-8444-444444444441",couple_id:couple,user_id:user.id},{id:"44444444-4444-4444-8444-444444444443",couple_id:couple,user_id:partner}];
  });
  await test("Nuestra historia: una colección mayor al límite se anuncia parcial; texto no omite silenciosamente",async()=>{
    // Isolate a known 121-row total, sorted with all records in a single month.
    records.photos=Array.from({length:121},(_,i)=>({id:uid(900+i),user_id:user.id,file_path:`photos/${user.id}/large-${i}.jpg`,caption:`HISTORIA ${i}`,created_at:"2020-02-03T12:00:00Z",taken_at:null,is_favorite:false}));
    await page.goto(app+"/recuerdos");
    const recap=page.locator('section[aria-labelledby="history-recap-title"]');
    await recap.getByText(/100 recuerdos cargados · resumen parcial/).waitFor();
    await page.getByRole("button",{name:"Cargar recuerdos anteriores"}).click();
    await recap.getByText("121 recuerdos del mes · 1 día representado",{exact:true}).waitFor();
    await recap.getByRole("link",{name:"Libro 2020"}).click();
    await page.getByRole("button",{name:"Imprimir / PDF"}).waitFor();
    const first=page.locator("figure").first();
    await first.scrollIntoViewIfNeeded();
    await first.locator('img[src^="blob:"]').waitFor();
    const firstUrl=await first.locator("img").getAttribute("src");
    await page.locator("figure").last().scrollIntoViewIfNeeded();
    await first.locator("img").waitFor({state:"detached"});
    assert.equal(await page.evaluate(async url=>{try{await fetch(url);return true;}catch{return false;}},firstUrl),false,"Offscreen URL is revoked");
    assert(await page.locator('figure img[src^="blob:"]').count()<=20,"Bounded near-viewport photo cache");
    await first.scrollIntoViewIfNeeded();
    await first.locator('img[src^="blob:"]').waitFor();
    assert.notEqual(await first.locator("img").getAttribute("src"),firstUrl,"Return reloads a fresh private preview URL");
    await page.evaluate(()=>{window.__historyPrint=0;window.print=()=>{window.__historyPrint++;window.dispatchEvent(new Event("afterprint"));};});
    await page.getByRole("button",{name:"Imprimir / PDF"}).click();
    await page.getByText(/No se pueden preparar todas las fotos de forma segura/).waitFor();
    assert.equal(await page.evaluate(()=>window.__historyPrint),0);
    await page.getByRole("button",{name:"Solo texto"}).click();
    await page.waitForFunction(()=>window.__historyPrint===1);
    assert(pinnedHistory.length>0&&pinnedHistory.every(Boolean),"History photos and annual reads must use the pinned JWT");
  });
  await test("Libro privado: verificación periódica estable y vencimiento sin evento Realtime",async()=>{
    await page.goto(app+"/libro?year=2020");
    const first=page.locator("figure").first();
    await first.scrollIntoViewIfNeeded();
    await first.locator('img[src^="blob:"]').waitFor();
    await page.waitForTimeout(1500); // allow near-viewport downloads to settle
    const old=await first.locator("img").getAttribute("src"),before=scopeReads;
    // Ordinary matching-generation verification does not churn the photo.
    await page.waitForFunction(()=>document.visibilityState==="visible");
    await new Promise((resolve,reject)=>{
      const start=Date.now(),timer=setInterval(()=>{
        if(scopeReads>before){clearInterval(timer);resolve();}
        else if(Date.now()-start>11000){clearInterval(timer);reject(Error("No periodic scope verification"));}
      },100);
    });
    await page.waitForTimeout(250);
    assert.equal(await first.locator("img").getAttribute("src"),old,"Same-generation poll does not churn URL");
    const reached=new Promise(resolve=>{scopeReachedResolve=resolve;});
    holdScope=true;
    await Promise.race([reached,new Promise((_,reject)=>setTimeout(()=>reject(Error("Scope wire barrier timeout")),11000))]);
    try{
      // Mock does not publish realtime. Old bytes may be displayed briefly
      // during ordinary poll, but lease must expire despite a stuck response.
      await first.locator("img").waitFor({state:"detached",timeout:6500});
      assert.equal(await page.evaluate(async url=>{try{await fetch(url);return true;}catch{return false;}},old),false);
    }finally{scopeReleaseResolve();}
    // Lease expiry removes the entire private book, collapsing scroll to top.
    // Once scope returns, enter the near viewport again before decoding.
    await first.scrollIntoViewIfNeeded({timeout:15000});
    await first.locator('img[src^="blob:"]').waitFor({timeout:15000});
    assert.notEqual(await first.locator("img").getAttribute("src"),old);
  });
  await test("Libro privado: respuesta tardía nunca cruza una transición de sesión ABA",async()=>{
    const reached=new Promise(resolve=>{holdReachedResolve=resolve;});
    const done=new Promise(resolve=>{holdDoneResolve=resolve;});
    holdAnnual=true;
    await page.goto(app+"/libro?year=2020",{waitUntil:"domcontentloaded"});
    await Promise.race([reached,new Promise((_,reject)=>setTimeout(()=>reject(Error("Annual wire barrier timeout")),15000))]);
    try{
      await page.evaluate(async({a,b})=>{
        window.__historyLateSeen=false;
        const check=()=>{if(document.body.textContent.includes("LATE OTHER ACCOUNT HISTORY CANARY"))window.__historyLateSeen=true;};
        new MutationObserver(check).observe(document.body,{subtree:true,childList:true,characterData:true});check();
        const key=Object.keys(localStorage).find(k=>{try{return JSON.parse(localStorage.getItem(k)||"null")?.access_token===a.access_token;}catch{return false;}});
        if(!key)throw Error("Synthetic auth key absent");
        const channel=new BroadcastChannel(key),observer=new BroadcastChannel(key);
        const observed=new Promise((resolve,reject)=>{let count=0;const t=setTimeout(()=>reject(Error("ABA barrier timeout")),3000);observer.onmessage=()=>{if(++count===2){clearTimeout(t);resolve();}};});
        localStorage.setItem(key,JSON.stringify(b));channel.postMessage({event:"SIGNED_IN",session:b});
        localStorage.setItem(key,JSON.stringify(a));channel.postMessage({event:"SIGNED_IN",session:a});
        await observed;observer.close();channel.close();
      },{a:session,b:bSession});
    }finally{holdReleaseResolve();}
    await done;
    assert.equal(await page.evaluate(()=>window.__historyLateSeen),false);
    assert.equal(await page.getByText("LATE OTHER ACCOUNT HISTORY CANARY",{exact:true}).count(),0);
    await page.goto(app+"/libro?year=2020");
    await page.getByText("HISTORIA 0",{exact:true}).waitFor();
    assert.equal(await page.getByText("LATE OTHER ACCOUNT HISTORY CANARY",{exact:true}).count(),0);
  });
  await test("Libro privado: JPEG hostil diminuto no llega a decodificador ni objeto URL",async()=>{
    records.photos=[{id:uid(1100),user_id:user.id,file_path:`photos/${user.id}/hostile.jpg`,caption:"FOTO DIMENSIONES HOSTILES",created_at:"2020-02-03T12:00:00Z",taken_at:null,is_favorite:false}];
    await page.addInitScript(()=>{
      window.__historyDecodes=0;
      if(window.createImageBitmap){const original=window.createImageBitmap.bind(window);window.createImageBitmap=(...args)=>{window.__historyDecodes++;return original(...args);};}
    });
    await page.goto(app+"/libro?year=2020");
    const photo=page.locator("figure").first();
    await photo.scrollIntoViewIfNeeded();
    await photo.getByText("Sin vista previa",{exact:true}).waitFor();
    assert.equal(await photo.locator("img").count(),0);
    assert.equal(await page.evaluate(()=>window.__historyDecodes),0);
    await page.evaluate(()=>{window.__historyPrint=0;window.print=()=>{window.__historyPrint++;window.dispatchEvent(new Event("afterprint"));};});
    await page.getByRole("button",{name:"Imprimir / PDF"}).click();
    await page.getByText(/No se pueden preparar todas las fotos de forma segura/).waitFor();
    assert.equal(await page.evaluate(()=>window.__historyPrint),0);
    await page.getByRole("button",{name:"Solo texto"}).click();
    await page.waitForFunction(()=>window.__historyPrint===1);
    assert.equal(await page.evaluate(()=>window.__historyDecodes),0);
  });
  await test("Sin solicitudes externas nuevas ni errores JavaScript (fuentes externas preexistentes bloqueadas)", async () => {
    assert(
      unexpected.every(
        (origin) =>
          origin === "https://fonts.googleapis.com" || origin === "https://fonts.gstatic.com",
      ),
      JSON.stringify(unexpected),
    );
    assert.equal(errors.length, 0, JSON.stringify(errors));
  });
  fs.writeFileSync(
    path.join(out, "results.json"),
    JSON.stringify({ results, requests, writes, errors, unexpected }, null, 2),
  );
  await browser.close();
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
